// Preload exclusively on an isolated local server for the order rollover test.
const fs = require("node:fs");
const database = new URL(process.env.DATABASE_URL);
const site = new URL(process.env.SITE_URL);
const file = process.env.TEST_CLOCK_OFFSET_FILE;
if (!file || database.hostname !== "127.0.0.1" || database.port !== "3328" ||
    !database.pathname.startsWith("/qa_") || site.hostname !== "127.0.0.1") {
  throw new Error("The test clock needs a local QA database and TEST_CLOCK_OFFSET_FILE.");
}
const OriginalDate = Date;
let offset = 0;
function sync() {
  const value = Number(fs.readFileSync(file, "utf8").trim());
  if (Number.isFinite(value)) offset = value;
}
sync();
setInterval(sync, 150).unref();
globalThis.Date = class extends OriginalDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(OriginalDate.now() + offset);
  }
  // Next copies own static Date properties into its server wrapper.
  static parse = OriginalDate.parse;
  static UTC = OriginalDate.UTC;
  static now() { return OriginalDate.now() + offset; }
};
