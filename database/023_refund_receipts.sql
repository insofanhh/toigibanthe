CREATE TABLE IF NOT EXISTS refund_receipts (
 exception_id VARCHAR(36) PRIMARY KEY,
 amount_version INT NOT NULL DEFAULT 1,
 expected_amount BIGINT NOT NULL,
 response VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
 received_amount BIGINT,
 response_amount_version INT,
 confirmed_at DATETIME(3), confirmed_by VARCHAR(36),
 updated_at DATETIME(3) NOT NULL,
 version INT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS refund_case_reviews (
 exception_id VARCHAR(36) PRIMARY KEY,
 disputed BOOLEAN NOT NULL DEFAULT FALSE,
 dispute_reason TEXT,
 after_closed BOOLEAN NOT NULL DEFAULT FALSE,
 next_contact_at DATETIME(3), reminded_at DATETIME(3),
 last_warning_at DATETIME(3),
 INDEX refund_contact_due(disputed,next_contact_at,reminded_at)
);
CREATE TABLE IF NOT EXISTS refund_case_events (
 id VARCHAR(36) PRIMARY KEY, exception_id VARCHAR(36) NOT NULL,
 actor_id VARCHAR(36) NOT NULL, actor_role VARCHAR(12) NOT NULL,
 action VARCHAR(32) NOT NULL, detail JSON NOT NULL,
 request_key VARCHAR(100) NOT NULL, created_at DATETIME(3) NOT NULL,
 UNIQUE KEY refund_case_retry(exception_id,actor_id,request_key),
 INDEX refund_case_history(exception_id,created_at,id)
);
