import assert from "node:assert/strict";
import { test } from "node:test";
import { lockPageScroll } from "../src/lib/page-scroll-lock";

function fixture(
  scrollY: number,
  initial = { position: "", top: "", width: "" },
) {
  const style = { ...initial };
  const scrollCalls: ScrollToOptions[] = [];
  const doc = {
    body: { style },
    defaultView: {
      scrollX: 0,
      scrollY,
      scrollTo: (options: ScrollToOptions) => scrollCalls.push(options),
    },
  } as unknown as Document;
  return { doc, style, scrollCalls };
}
test("zero scroll is restored after close, including CSSOM's 0px normalization", () => {
  const { doc, style, scrollCalls } = fixture(0);
  const release = lockPageScroll(doc);
  assert.equal(style.top, "0px");
  release();
  assert.deepEqual(style, { position: "", top: "", width: "" });
  assert.equal(scrollCalls[0].top, 0);
  release();
  assert.equal(scrollCalls.length, 1, "cleanup is idempotent");
});
test("nested calendar and dropdown share a lock, even if the parent unmounts first", () => {
  const { doc, style, scrollCalls } = fixture(480);
  const calendar = lockPageScroll(doc);
  const dropdown = lockPageScroll(doc);
  assert.equal(style.top, "-480px");
  calendar();
  assert.equal(style.position, "fixed");
  assert.equal(scrollCalls.length, 0);
  dropdown();
  assert.equal(style.position, "");
  assert.equal(scrollCalls[0].top, 480);
  const next = lockPageScroll(doc);
  next();
  assert.equal(style.position, "");
});
test("an existing parent modal stays locked until it restores its own styles", () => {
  const initial = { position: "fixed", top: "-620px", width: "100%" };
  const { doc, style } = fixture(0, initial);
  const release = lockPageScroll(doc);
  release();
  assert.deepEqual(style, initial);
});
test("cleanup does not reinstate stale fixed styles after a parent restores the page", () => {
  const { doc, style, scrollCalls } = fixture(0, {
    position: "fixed",
    top: "-620px",
    width: "100%",
  });
  const release = lockPageScroll(doc);
  Object.assign(style, { position: "", top: "", width: "" });
  release();
  assert.equal(style.position, "");
  assert.equal(scrollCalls.length, 0);
});
