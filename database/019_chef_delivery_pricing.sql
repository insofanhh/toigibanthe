-- Additive MySQL / TiDB migration. Existing orders retain their stored fee.
CREATE TABLE IF NOT EXISTS chef_delivery_pricing (
  chef_id VARCHAR(36) PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  bands JSON NOT NULL,
  version INT NOT NULL,
  updated_at DATETIME(3) NOT NULL
);
CREATE TABLE IF NOT EXISTS order_delivery_pricing (
  order_id VARCHAR(36) PRIMARY KEY,
  source VARCHAR(16) NOT NULL,
  pricing_version INT,
  route_meters INT,
  breakdown JSON NOT NULL
);
