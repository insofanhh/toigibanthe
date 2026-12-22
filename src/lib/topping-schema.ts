import { exec } from "./db";
let ready: Promise<void> | undefined;
export function ensureToppingSchema() {
  return (ready ??= (async () => {
    for (const statement of `CREATE TABLE IF NOT EXISTS product_toppings (
  id VARCHAR(36) PRIMARY KEY, product_id VARCHAR(36) NOT NULL,
  name VARCHAR(60) NOT NULL, price INT NOT NULL, ingredients VARCHAR(250) NOT NULL DEFAULT '',
  sort_order INT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at DATETIME(3) NOT NULL, deleted_at DATETIME(3) NULL,
  INDEX toppings_product (product_id,deleted_at,sort_order)
);
CREATE TABLE IF NOT EXISTS menu_topping_unavailable (
  menu_id VARCHAR(36) NOT NULL, topping_id VARCHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL, PRIMARY KEY(menu_id,topping_id)
);
CREATE TABLE IF NOT EXISTS order_item_toppings (
  order_item_id VARCHAR(36) NOT NULL, topping_id VARCHAR(36) NOT NULL,
  name VARCHAR(60) NOT NULL, unit_price INT NOT NULL, ingredients VARCHAR(250) NOT NULL DEFAULT '',
  sort_order INT NOT NULL, PRIMARY KEY(order_item_id,topping_id)
);`.split(";"))
      if (statement.trim()) await exec(statement);
  })().catch((error) => {
    ready = undefined;
    throw error;
  }));
}
