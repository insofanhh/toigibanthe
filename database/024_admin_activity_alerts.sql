CREATE TABLE IF NOT EXISTS admin_activity_events (
 sequence BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 kind VARCHAR(16) NOT NULL, entity_id VARCHAR(36) NOT NULL,
 source_key VARCHAR(160) NOT NULL, created_at DATETIME(3) NOT NULL,
 UNIQUE KEY activity_source(kind,entity_id,source_key)
);
CREATE TABLE IF NOT EXISTS admin_activity_alerts (
 id VARCHAR(36) PRIMARY KEY, admin_id VARCHAR(36) NOT NULL,
 kind VARCHAR(16) NOT NULL, entity_id VARCHAR(36) NOT NULL,
 revision BIGINT UNSIGNED NOT NULL, seen_at DATETIME(3), updated_at DATETIME(3) NOT NULL,
 UNIQUE KEY activity_owner(admin_id,kind,entity_id),
 INDEX activity_unseen(admin_id,kind,seen_at,revision),
 INDEX activity_entity(kind,entity_id)
);
