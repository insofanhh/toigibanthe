import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addCalendarDays,
  calendarDays,
  datePart,
  dateTimeWithinBounds,
  dateWithinBounds,
  displayDateValue,
  moveCalendarMonth,
  parseDateText,
} from "../src/lib/date-input";

test("date text uses dd/mm/yyyy and rejects impossible calendar dates", () => {
  assert.equal(parseDateText("29/02/2028"), "2028-02-29");
  assert.equal(parseDateText("29/02/2027"), "");
  assert.equal(parseDateText("31/04/2026"), "");
  assert.equal(parseDateText("1/2/2026"), "2026-02-01");
  assert.equal(datePart("0000-01-01"), "");
  assert.equal(datePart("2026-13-01"), "");
  assert.equal(displayDateValue("2026-12-31T23:59"), "31/12/2026 · 23:59");
});
test("calendar weeks start Monday and retain leap days and year boundaries", () => {
  const days = calendarDays("2028-02");
  assert.equal(days.length, 42);
  assert.equal(new Date(days[0] + "T12:00:00Z").getUTCDay(), 1);
  assert.ok(days.includes("2028-02-29"));
  assert.ok(!calendarDays("2027-02").includes("2027-02-29"));
  assert.equal(moveCalendarMonth("2026-12", 1), "2027-01");
  assert.equal(moveCalendarMonth("2027-01", -1), "2026-12");
  assert.equal(addCalendarDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addCalendarDays("2026-12-31", 1), "2027-01-01");
});
test("date and datetime bounds are inclusive without converting the local date", () => {
  assert.equal(
    dateWithinBounds("2026-12-20", "2026-12-20", "2026-12-20"),
    true,
  );
  assert.equal(dateWithinBounds("2026-12-21", "", "2026-12-20"), false);
  assert.equal(dateWithinBounds("2026-12-19", "2026-12-20T09:30"), false);
  assert.equal(dateWithinBounds("2026-12-20", "2026-12-20T09:30"), true);
  assert.equal(
    dateTimeWithinBounds("2026-12-20T09:29", "2026-12-20T09:30"),
    false,
  );
  assert.equal(
    dateTimeWithinBounds(
      "2026-12-20T09:30",
      "2026-12-20T09:30",
      "2026-12-20T09:30",
    ),
    true,
  );
  assert.equal(dateTimeWithinBounds("2026-12-20T24:00"), false);
  assert.equal(dateTimeWithinBounds("2026-12-20T09:60"), false);
});
