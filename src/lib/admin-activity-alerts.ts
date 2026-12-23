import { randomUUID } from "node:crypto";
import { z } from "zod";
import { exec, rows, transaction, sqlDate, type DB } from "./db";
import { AppError } from "./http";
import type { Actor } from "./domain";
import {
  emptyActivity,
  type ActivityAlerts,
  type ActivityItem,
  type ActivityKind,
} from "./admin-activity-domain";

const schema = [
  `CREATE TABLE IF NOT EXISTS admin_activity_events (
    sequence BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    kind VARCHAR(16) NOT NULL, entity_id VARCHAR(36) NOT NULL,
    source_key VARCHAR(160) NOT NULL, created_at DATETIME(3) NOT NULL,
    UNIQUE KEY activity_source(kind,entity_id,source_key))`,
  `CREATE TABLE IF NOT EXISTS admin_activity_alerts (
    id VARCHAR(36) PRIMARY KEY, admin_id VARCHAR(36) NOT NULL,
    kind VARCHAR(16) NOT NULL, entity_id VARCHAR(36) NOT NULL,
    revision BIGINT UNSIGNED NOT NULL, seen_at DATETIME(3), updated_at DATETIME(3) NOT NULL,
    UNIQUE KEY activity_owner(admin_id,kind,entity_id),
    INDEX activity_unseen(admin_id,kind,seen_at,revision), INDEX activity_entity(kind,entity_id))`,
];
let ready: Promise<void> | null = null;
// Call before entering a business transaction. DDL must never commit its work.
export function ensureActivitySchema() {
  return (ready ||= (async () => {
    for (const sql of schema) await exec(sql);
  })().catch((error) => {
    ready = null;
    throw error;
  }));
}
export const activityEnabled = () =>
  process.env.ADMIN_ACTIVITY_ALERTS_ENABLED !== "false";
async function activeAdmin(user: Actor, db: DB) {
  const [actual] = await rows<{ role: string; active: number }>(
    "SELECT role,active FROM users WHERE id=?",
    [user.id],
    db,
  );
  if (user.role !== "admin" || actual?.role !== "admin" || !actual.active)
    throw new AppError("Bạn không có quyền quản trị.", 403);
}
async function emit(
  db: DB,
  adminId: string,
  kind: ActivityKind,
  changed: boolean,
) {
  await exec(
    "INSERT INTO realtime_outbox VALUES (?,?,?,?,NULL)",
    [
      randomUUID(),
      adminId,
      JSON.stringify({ type: "admin-activity", kind, changed }),
      sqlDate(),
    ],
    db,
  );
}
// The caller holds the order/request lock. Source keys are stable across retries.
export async function activityChanged(
  db: DB,
  kind: ActivityKind,
  entityId: string,
  sourceKey: string,
) {
  if (!activityEnabled()) return;
  const inserted = await exec(
    "INSERT IGNORE INTO admin_activity_events (kind,entity_id,source_key,created_at) VALUES (?,?,?,?)",
    [kind, entityId, sourceKey, sqlDate()],
    db,
  );
  if (!inserted.affectedRows) return;
  const [{ sequence }] = await rows<{ sequence: number }>(
    "SELECT sequence FROM admin_activity_events WHERE kind=? AND entity_id=? AND source_key=?",
    [kind, entityId, sourceKey],
    db,
  );
  if (kind === "payments") {
    const [eligible] = await rows(
      `SELECT e.id FROM payment_exceptions e JOIN orders o ON o.id=e.order_id
       LEFT JOIN payment_request_details d ON d.exception_id=e.id
       LEFT JOIN refund_case_reviews cr ON cr.exception_id=e.id
       WHERE e.id=? AND (e.actor_id<>o.user_id OR d.exception_id IS NOT NULL)
       AND (e.status IN ('OPEN','REVIEW') OR cr.disputed=TRUE)`,
      [entityId],
      db,
    );
    if (!eligible) {
      await closeActivity(db, entityId);
      return;
    }
  }
  for (const admin of await rows<{ id: string }>(
    "SELECT id FROM users WHERE role='admin' AND active=TRUE ORDER BY id",
    [],
    db,
  )) {
    await exec(
      `INSERT INTO admin_activity_alerts (id,admin_id,kind,entity_id,revision,updated_at)
       VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE revision=VALUES(revision),seen_at=NULL,updated_at=VALUES(updated_at)`,
      [randomUUID(), admin.id, kind, entityId, sequence, sqlDate()],
      db,
    );
    await emit(db, admin.id, kind, true);
  }
}
// Caller still holds the case/order lock, so reopening cannot race this update.
export async function closeActivity(db: DB, entityId: string) {
  if (!activityEnabled()) return;
  const admins = await rows<{ admin_id: string }>(
    "SELECT admin_id FROM admin_activity_alerts WHERE kind='payments' AND entity_id=? AND seen_at IS NULL FOR UPDATE",
    [entityId],
    db,
  );
  await exec(
    "UPDATE admin_activity_alerts SET seen_at=? WHERE kind='payments' AND entity_id=? AND seen_at IS NULL",
    [sqlDate(), entityId],
    db,
  );
  for (const admin of admins) await emit(db, admin.admin_id, "payments", false);
}
const pageSchema = z.object({
  kind: z.enum(["orders", "payments"]).optional(),
  cursor: z.string().uuid().optional(),
  through: z.coerce
    .number()
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER)
    .optional(),
});
type ItemRow = { id: string; entity_id: string; revision: number };
const item = (r: ItemRow): ActivityItem => ({
  id: r.id,
  entityId: r.entity_id,
  revision: Number(r.revision),
});
export async function activityAlerts(
  user: Actor,
  params = new URLSearchParams(),
): Promise<ActivityAlerts & { through: number }> {
  await ensureActivitySchema();
  const p = pageSchema.parse(Object.fromEntries(params));
  return transaction(async (db) => {
    await activeAdmin(user, db);
    const result = emptyActivity();
    if (!activityEnabled()) return { ...result, through: 0 };
    const [{ latest }] = await rows<{ latest: number }>(
      "SELECT COALESCE(MAX(sequence),0) latest FROM admin_activity_events",
      [],
      db,
    );
    const through = Math.min(p.through ?? Number(latest), Number(latest));
    for (const kind of ["orders", "payments"] as const) {
      const [{ count, version }] = await rows<{
        count: number;
        version: number;
      }>(
        "SELECT COUNT(*) count,COALESCE(MAX(revision),0) version FROM admin_activity_alerts WHERE admin_id=? AND kind=? AND seen_at IS NULL",
        [user.id, kind],
        db,
      );
      const list = await rows<ItemRow>(
        `SELECT id,entity_id,revision FROM admin_activity_alerts WHERE admin_id=? AND kind=? AND seen_at IS NULL AND revision<=?${p.kind === kind && p.cursor ? " AND id>?" : ""} ORDER BY id LIMIT 501`,
        [
          user.id,
          kind,
          through,
          ...(p.kind === kind && p.cursor ? [p.cursor] : []),
        ],
        db,
      );
      const hasMore = list.length > 500;
      result[kind] = {
        count: Number(count),
        version: Number(version),
        items: list.slice(0, 500).map(item),
        nextCursor: hasMore ? list[499].id : null,
      };
    }
    return { ...result, through };
  });
}
const seenSchema = z.object({
  kind: z.enum(["orders", "payments"]),
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
      }),
    )
    .max(500),
});
export async function seeActivity(user: Actor, input: unknown) {
  const b = seenSchema.parse(input);
  await ensureActivitySchema();
  await transaction(async (db) => {
    await activeAdmin(user, db);
    let changes = 0;
    for (const v of [...new Map(b.items.map((v) => [v.id, v])).values()].sort(
      (a, b) => a.id.localeCompare(b.id),
    )) {
      const result = await exec(
        "UPDATE admin_activity_alerts SET seen_at=? WHERE admin_id=? AND kind=? AND id=? AND revision=? AND seen_at IS NULL",
        [sqlDate(), user.id, b.kind, v.id, v.revision],
        db,
      );
      changes += result.affectedRows;
    }
    if (changes) await emit(db, user.id, b.kind, false);
  });
  return activityAlerts(user);
}
// Capture before loading the content. Later revisions cannot be acknowledged by that response.
export async function withActivitySnapshot<T>(
  user: Actor,
  kind: ActivityKind,
  load: () => Promise<T>,
  entities: (value: T) => string[],
) {
  await ensureActivitySchema();
  const captured = activityEnabled()
    ? await rows<ItemRow>(
        "SELECT id,entity_id,revision FROM admin_activity_alerts WHERE admin_id=? AND kind=? AND seen_at IS NULL ORDER BY id",
        [user.id, kind],
      )
    : [];
  const value = await load();
  const ids = new Set(entities(value));
  const items = captured.filter((r) => ids.has(r.entity_id)).map(item);
  return { ...value, adminActivity: { kind, items } };
}
