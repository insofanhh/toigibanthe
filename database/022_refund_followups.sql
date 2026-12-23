CREATE TABLE IF NOT EXISTS refund_followups (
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
);

-- Keep existing deadlines, including when the migration is rerun.
INSERT IGNORE INTO refund_followups
  (exception_id,chef_id,mandatory,hours_limit,due_at,block_at,remind_at)
SELECT q.id,q.chef_id,q.must_refund,q.hours_limit,
  TIMESTAMPADD(HOUR,q.hours_limit,q.started),
  IF(q.must_refund AND q.status='OPEN',TIMESTAMPADD(HOUR,q.hours_limit,q.started),NULL),
  IF(q.status='OPEN',TIMESTAMPADD(MINUTE,30*q.hours_limit,q.started),NULL)
FROM (
  SELECT e.id,o.chef_id,e.status,COALESCE((SELECT CAST(JSON_UNQUOTE(JSON_EXTRACT(value,'$.refundHours')) AS UNSIGNED) FROM platform_settings WHERE id='analytics_sla'),24) hours_limit,
    CASE WHEN e.status='REVIEW' THEN COALESCE(d.submitted_at,e.created_at) ELSE COALESCE(d.reviewed_at,e.created_at) END started,
    (o.status IN ('CANCELLED','REJECTED') AND o.payment_status='REFUND_PENDING' AND e.kind='REFUND'
      AND (o.payment_confirmed_at IS NOT NULL OR EXISTS (
        SELECT 1 FROM sepay_transactions t WHERE t.order_id=o.id AND t.amount>0 AND t.result IN ('PARTIAL','PAID','OVERPAID','LATE')
      ))) must_refund
  FROM payment_request_details d JOIN payment_exceptions e ON e.id=d.exception_id
  JOIN orders o ON o.id=d.order_id WHERE e.status IN ('OPEN','REVIEW')
) q;
