import { exec } from "./db";

export const preorderStatements = [
  `CREATE TABLE IF NOT EXISTS meal_opening_settings (
    meal_id VARCHAR(20) PRIMARY KEY, opens_time VARCHAR(5) NOT NULL,
    opens_day_offset INT NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS preorder_meals (
    id VARCHAR(36) PRIMARY KEY, session_id VARCHAR(36) NOT NULL,
    meal_id VARCHAR(20) NOT NULL, state VARCHAR(20) NOT NULL DEFAULT 'draft',
    preorder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    opens_at DATETIME(3) NOT NULL, cutoff_at DATETIME(3) NOT NULL,
    cancel_before DATETIME(3) NOT NULL, reminded_at DATETIME(3),
    UNIQUE KEY schedule_meal(session_id,meal_id), INDEX schedule_due(state,opens_at))`,
  `CREATE TABLE IF NOT EXISTS delivery_slots (
    id VARCHAR(36) PRIMARY KEY, schedule_id VARCHAR(36) NOT NULL,
    starts_at DATETIME(3) NOT NULL, ends_at DATETIME(3) NOT NULL,
    capacity INT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT TRUE,
    INDEX slots_schedule(schedule_id,starts_at))`,
  `CREATE TABLE IF NOT EXISTS order_delivery (
    order_id VARCHAR(36) PRIMARY KEY, schedule_id VARCHAR(36) NOT NULL,
    slot_id VARCHAR(36) NOT NULL, service_date DATE NOT NULL,
    was_preorder BOOLEAN NOT NULL, opens_at DATETIME(3) NOT NULL,
    starts_at DATETIME(3) NOT NULL, ends_at DATETIME(3) NOT NULL,
    cancel_before DATETIME(3) NOT NULL,
    INDEX delivery_capacity(slot_id), INDEX delivery_date(service_date,schedule_id))`,
];
let ready: Promise<void> | null = null;
export function ensurePreorderSchema() {
  if (!ready)
    ready = (async () => {
      for (const statement of preorderStatements) await exec(statement);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}
