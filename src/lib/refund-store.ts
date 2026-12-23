import { exec, rows, type DB } from "./db";
import { AppError } from "./http";

let ready: Promise<void> | undefined;
export function ensureRefundSchema() {
  return (ready ||= exec(`CREATE TABLE IF NOT EXISTS refund_followups (
  exception_id VARCHAR(36) PRIMARY KEY,
  chef_id VARCHAR(36) NOT NULL,
  mandatory BOOLEAN NOT NULL,
  hours_limit INT NOT NULL,
  due_at DATETIME(3),
  block_at DATETIME(3),
  remind_at DATETIME(3),
  escalated_at DATETIME(3),
  help_at DATETIME(3),
  INDEX refund_chef_block (chef_id,block_at),
  INDEX refund_reminder (remind_at),
  INDEX refund_escalation (escalated_at,due_at)
)`)
    .then(() => {})
    .catch((error) => {
      ready = undefined;
      throw error;
    }));
}

export async function refundHold(chefId: string, db?: DB) {
  const [row] = await rows<{ exception_id: string }>(
    `SELECT exception_id FROM refund_followups
    WHERE chef_id=? AND block_at<=UTC_TIMESTAMP(3) LIMIT 1`,
    [chefId],
    db,
  );
  return Boolean(row);
}
export async function assertTakingOrders(chefId: string, db?: DB) {
  if (await refundHold(chefId, db))
    throw new AppError(
      "Bếp đang tạm ngừng nhận đơn mới. Vui lòng chọn bếp khác.",
      409,
    );
}

// Freeze the configured SLA per request. Only verified cancellation refunds can block a kitchen.
export async function startFollowup(
  db: DB,
  id: string,
  chefId: string,
  mandatory: boolean,
) {
  await exec(
    `INSERT INTO refund_followups (exception_id,chef_id,mandatory,hours_limit,due_at,block_at,remind_at)
    SELECT ?,?,?,h,TIMESTAMPADD(HOUR,h,started),IF(?,TIMESTAMPADD(HOUR,h,started),NULL),TIMESTAMPADD(MINUTE,30*h,started)
    FROM (SELECT COALESCE((SELECT CAST(JSON_UNQUOTE(JSON_EXTRACT(value,'$.refundHours')) AS UNSIGNED) FROM platform_settings WHERE id='analytics_sla'),24) h, UTC_TIMESTAMP(3) started) config
    ON DUPLICATE KEY UPDATE mandatory=VALUES(mandatory),hours_limit=VALUES(hours_limit),due_at=VALUES(due_at),
      block_at=VALUES(block_at),remind_at=VALUES(remind_at),escalated_at=NULL,help_at=NULL`,
    [id, chefId, mandatory, mandatory],
    db,
  );
}

export type Followup = {
  mandatory: number;
  held: number;
  overdue: number;
  due_at: string | null;
  help_at: string | null;
};
export const FOLLOWUP_FIELDS = `f.mandatory,f.block_at<=UTC_TIMESTAMP(3) held,f.due_at<=UTC_TIMESTAMP(3) overdue,
 f.due_at,f.help_at,f.escalated_at,f.remind_at`;
export async function followupForUpdate(db: DB, id: string) {
  const [row] = await rows<Followup>(
    `SELECT ${FOLLOWUP_FIELDS} FROM refund_followups f WHERE f.exception_id=? FOR UPDATE`,
    [id],
    db,
  );
  return row;
}

export async function changeFollowup(db: DB, id: string, status: string) {
  // On-time submission pauses enforcement during review. Late proof cannot lift an existing hold.
  const next = status === "REVIEW" || status === "OPEN";
  await exec(
    `UPDATE refund_followups SET
    block_at=CASE WHEN ?=FALSE THEN NULL WHEN block_at<=UTC_TIMESTAMP(3) THEN block_at
      WHEN mandatory AND ?='OPEN' THEN TIMESTAMPADD(HOUR,hours_limit,UTC_TIMESTAMP(3)) ELSE NULL END,
    due_at=IF(?,TIMESTAMPADD(HOUR,hours_limit,UTC_TIMESTAMP(3)),NULL),
    remind_at=IF(?='OPEN',TIMESTAMPADD(MINUTE,hours_limit*30,UTC_TIMESTAMP(3)),NULL),escalated_at=NULL
    WHERE exception_id=?`,
    [next, status, next, status, id],
    db,
  );
}
