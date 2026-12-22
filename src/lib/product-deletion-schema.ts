import { exec } from "./db";

let ready: Promise<void> | null = null;
export function ensureProductDeletionSchema() {
  return (ready ||= exec(`CREATE TABLE IF NOT EXISTS product_deletions (
    product_id VARCHAR(36) PRIMARY KEY, deleted_by VARCHAR(36) NOT NULL,
    deleted_at DATETIME(3) NOT NULL)`)
    .then(() => {})
    .catch((error) => {
      ready = null;
      throw error;
    }));
}
