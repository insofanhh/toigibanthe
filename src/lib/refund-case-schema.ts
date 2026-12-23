import { exec } from "./db";

export const REFUND_CASE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS refund_receipts (
 exception_id VARCHAR(36) PRIMARY KEY, amount_version INT NOT NULL DEFAULT 1,
 expected_amount BIGINT NOT NULL, response VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
 received_amount BIGINT,response_amount_version INT, confirmed_at DATETIME(3),confirmed_by VARCHAR(36),
 updated_at DATETIME(3) NOT NULL,version INT NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS refund_case_reviews (
 exception_id VARCHAR(36) PRIMARY KEY,disputed BOOLEAN NOT NULL DEFAULT FALSE,dispute_reason TEXT,
 after_closed BOOLEAN NOT NULL DEFAULT FALSE,next_contact_at DATETIME(3),reminded_at DATETIME(3),last_warning_at DATETIME(3),
 INDEX refund_contact_due(disputed,next_contact_at,reminded_at))`,
  `CREATE TABLE IF NOT EXISTS refund_case_events (
 id VARCHAR(36) PRIMARY KEY,exception_id VARCHAR(36) NOT NULL,actor_id VARCHAR(36) NOT NULL,actor_role VARCHAR(12) NOT NULL,
 action VARCHAR(32) NOT NULL,detail JSON NOT NULL,request_key VARCHAR(100) NOT NULL,created_at DATETIME(3) NOT NULL,
 UNIQUE KEY refund_case_retry(exception_id,actor_id,request_key),INDEX refund_case_history(exception_id,created_at,id))`,
] as const;
let ready: Promise<void> | undefined;
export function ensureRefundCaseSchema() {
  return (ready ||= (async () => {
    for (const sql of REFUND_CASE_SCHEMA) await exec(sql);
  })().catch((e) => {
    ready = undefined;
    throw e;
  }));
}
export const REFUND_CASE_JOIN = ` LEFT JOIN refund_receipts rr ON rr.exception_id=e.id LEFT JOIN refund_case_reviews cr ON cr.exception_id=e.id `;
export const REFUND_CASE_FIELDS = `COALESCE(rr.version,0) case_version,COALESCE(rr.amount_version,1) amount_version,
 CASE WHEN rr.expected_amount=e.amount THEN rr.response ELSE 'UNKNOWN' END receipt_response,
 rr.received_amount,rr.confirmed_at,rr.confirmed_by,COALESCE(cr.disputed,0) disputed,cr.dispute_reason,
 cr.after_closed,cr.next_contact_at,cr.last_warning_at,
 (e.amount>0 AND (COALESCE(f.mandatory,0)=1 OR (d.resolution_type='REFUNDED' AND d.evidence_asset_id IS NOT NULL))) receipt_eligible`;
