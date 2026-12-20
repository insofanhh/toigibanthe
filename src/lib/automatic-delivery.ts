import { randomUUID } from "node:crypto";
import { rows, exec, transaction, sqlDate, type DB } from "./db";
import { ensurePreorderSchema } from "./preorder-schema";
import {
  AUTOMATIC_SLOT_CAPACITY,
  hourlyDeliveryWindows,
} from "./preorder-domain";
import { parseUTC } from "./domain";
import { AppError } from "./http";

/** Caller holds the schedule lock. Existing order snapshots/slot times are never edited. */
export async function synchronizeAutomaticSlots(
  schedule: { id: string; opens_at: string; cutoff_at: string },
  db: DB,
) {
  const windows = hourlyDeliveryWindows(schedule.opens_at, schedule.cutoff_at);
  if (!windows.length)
    throw new AppError(
      "Giờ mở bán phải trước giờ hết nhận để tạo khung giao tự động.",
    );
  const previous = await rows<{
    id: string;
    starts_at: string;
    ends_at: string;
    capacity: number;
  }>(
    "SELECT * FROM delivery_slots WHERE schedule_id=? ORDER BY id FOR UPDATE",
    [schedule.id],
    db,
  );
  const activeIds: string[] = [];
  for (const window of windows) {
    const existing = previous.find(
      (s) =>
        parseUTC(s.starts_at).getTime() === Date.parse(window.startsAt) &&
        parseUTC(s.ends_at).getTime() === Date.parse(window.endsAt),
    );
    const id = existing?.id || randomUUID();
    activeIds.push(id);
    if (existing)
      await exec(
        "UPDATE delivery_slots SET enabled=TRUE,capacity=? WHERE id=?",
        [AUTOMATIC_SLOT_CAPACITY, id],
        db,
      );
    else
      await exec(
        "INSERT INTO delivery_slots VALUES (?,?,?,?,?,TRUE)",
        [
          id,
          schedule.id,
          sqlDate(new Date(window.startsAt)),
          sqlDate(new Date(window.endsAt)),
          AUTOMATIC_SLOT_CAPACITY,
        ],
        db,
      );
  }
  for (const old of previous.filter((s) => !activeIds.includes(s.id)))
    await exec(
      "UPDATE delivery_slots SET enabled=FALSE WHERE id=?",
      [old.id],
      db,
    );
}

let synchronizing: Promise<void> | null = null;
/** Upgrade published schedules created by older versions, without altering paid orders. */
export function ensureAutomaticDeliverySlots() {
  if (!synchronizing)
    synchronizing = (async () => {
      await ensurePreorderSchema();
      const pending = await rows<{ id: string }>(
        `SELECT sm.id FROM preorder_meals sm WHERE sm.state='published' AND sm.cutoff_at>?
      AND (NOT EXISTS(SELECT 1 FROM delivery_slots s WHERE s.schedule_id=sm.id AND s.capacity=?)
      OR EXISTS(SELECT 1 FROM delivery_slots s WHERE s.schedule_id=sm.id AND s.enabled=TRUE AND s.capacity<>?))`,
        [sqlDate(), AUTOMATIC_SLOT_CAPACITY, AUTOMATIC_SLOT_CAPACITY],
      );
      for (const row of pending)
        await transaction(async (db) => {
          const [schedule] = await rows<{
            id: string;
            opens_at: string;
            cutoff_at: string;
          }>(
            "SELECT * FROM preorder_meals WHERE id=? FOR UPDATE",
            [row.id],
            db,
          );
          if (schedule) await synchronizeAutomaticSlots(schedule, db);
        });
    })().finally(() => {
      synchronizing = null;
    });
  return synchronizing;
}
