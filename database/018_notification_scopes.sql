CREATE TABLE IF NOT EXISTS notification_context (
    notification_id VARCHAR(36) PRIMARY KEY,
    scope VARCHAR(16) NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    order_id VARCHAR(36), priority VARCHAR(12) NOT NULL DEFAULT 'normal',
    INDEX notification_scope(scope,notification_id), INDEX notification_order(order_id));

CREATE TABLE IF NOT EXISTS push_role_preferences (
    subscription_id VARCHAR(36) PRIMARY KEY,
    chef_orders BOOLEAN NOT NULL DEFAULT TRUE,
    chef_payments BOOLEAN NOT NULL DEFAULT TRUE,
    chef_preorders BOOLEAN NOT NULL DEFAULT TRUE,
    chef_refunds BOOLEAN NOT NULL DEFAULT TRUE,
    chef_system BOOLEAN NOT NULL DEFAULT TRUE,
    chef_promotions BOOLEAN NOT NULL DEFAULT FALSE);
-- Preserve historical read flags. Resolve scopes by actual order ownership.
INSERT IGNORE INTO notification_context (notification_id,scope,event_type,order_id,priority)
SELECT n.id,CASE WHEN n.href LIKE '/admin%' THEN 'admin'
 WHEN n.category='system' AND n.title='Hồ sơ bếp cập nhật' THEN 'customer'
 WHEN o.user_id=n.user_id THEN 'customer'
 WHEN c.user_id=n.user_id OR n.href LIKE '/chef%' THEN 'chef' ELSE 'shared' END,
 CASE WHEN n.title LIKE '%hoàn tiền%' OR n.title LIKE '%bằng chứng%' OR n.title LIKE '%yêu cầu%đã xử lý%' THEN 'REFUND_UPDATE'
 WHEN n.title LIKE '%đối soát%' THEN 'PAYMENT_REVIEW' ELSE 'LEGACY' END,
 o.id,CASE WHEN n.category='order' THEN 'high' ELSE 'normal' END
FROM notifications n LEFT JOIN orders o ON o.id=CASE WHEN n.href LIKE '/orders/%' THEN SUBSTRING(n.href,9) ELSE NULL END LEFT JOIN chefs c ON c.id=o.chef_id;
