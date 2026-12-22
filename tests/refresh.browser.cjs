const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const active = {},
      peaks = {},
      started = {},
      aborted = [],
      errors = [];
    let version = 1,
      failWorkspace = false,
      hold = false;
    const user = {
      id: "refresh-owner",
      name: "Chef kiểm thử",
      email: "refresh@example.invalid",
      role: "chef",
      active: 1,
    };
    const chef = {
      id: "refresh-kitchen",
      name: "Bếp kiểm thử",
      status: "approved",
    };
    await context.addInitScript(() => {
      localStorage.setItem(
        "tgbd-location",
        JSON.stringify({
          address: "Địa chỉ kiểm thử",
          lat: 10.78,
          lng: 106.68,
        }),
      );
      const NativeWebSocket = window.WebSocket;
      class TestWebSocket {
        static CONNECTING = 0;
        static OPEN = 1;
        static CLOSING = 2;
        static CLOSED = 3;
        readyState = 0;
        constructor(url, protocols) {
          if (
            !["/socket", "/realtime/socket"].includes(
              new URL(url, location.href).pathname,
            )
          )
            return protocols === undefined
              ? new NativeWebSocket(url)
              : new NativeWebSocket(url, protocols);
          window.testSockets ||= new Set();
          window.testSockets.add(this);
          setTimeout(() => {
            if (this.readyState === 3) return;
            this.readyState = 1;
            this.onopen?.({});
          }, 5);
        }
        close() {
          this.readyState = 3;
          window.testSockets.delete(this);
          this.onclose?.({ code: 1000 });
        }
      }
      window.WebSocket = TestWebSocket;
      window.emitTestRealtime = (payload) => {
        for (const socket of window.testSockets || [])
          socket.onmessage?.({ data: JSON.stringify(payload) });
      };
    });
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("requestfailed", (request) => {
      const path = new URL(request.url()).pathname;
      if (
        [
          "/api/chef/workspace",
          "/api/notifications/counts",
          "/api/auth/me",
        ].includes(path)
      )
        aborted.push({ path, error: request.failure()?.errorText });
    });
    await context.route("**/api/**", async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      let data = {},
        status = 200,
        delay = 0;
      active[path] = (active[path] || 0) + 1;
      peaks[path] = Math.max(peaks[path] || 0, active[path]);
      started[path] = (started[path] || 0) + 1;
      if (path === "/api/auth/me") {
        data = { user, chef };
        delay = 120;
      } else if (path === "/api/clock")
        data = { serverNow: new Date().toISOString() };
      else if (path === "/api/chef")
        data = {
          chef,
          products: [],
          menu: [],
          meals: [],
          assets: [],
          stats: {},
          session: null,
          date: new Date().toISOString().slice(0, 10),
        };
      else if (path === "/api/chef/workspace") {
        delay = hold ? 650 : 120;
        if (failWorkspace) {
          failWorkspace = false;
          status = 500;
          data = { error: "Lỗi tạm thời kiểm thử" };
        } else
          data = {
            orders: [],
            refunds: [],
            counts: { needs: version },
            total: 0,
            page: 1,
            pageSize: 20,
          };
      } else if (path === "/api/notifications/counts") {
        delay = hold ? 650 : 120;
        data = {
          scopedCounts: {
            customer: { total: 0 },
            chef: { total: version },
            admin: { total: 0 },
          },
        };
      } else if (path === "/api/realtime/ticket")
        data = { ticket: "local-fixture" };
      try {
        if (delay) await sleep(delay);
        await route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify(data),
        });
      } finally {
        active[path]--;
      }
    });
    await page.goto(base + "/chef?tab=orders&filter=needs");
    try {
      await page.getByRole("navigation", { name: "Nhóm đơn" }).waitFor();
    } catch (error) {
      console.log(
        JSON.stringify({
          errors,
          started,
          body: (await page.locator("body").innerText()).slice(-1600),
        }),
      );
      throw error;
    }
    await sleep(800);
    const badge = page.locator(
      '.bottom-nav:not([aria-hidden="true"]) a[href="/chef/notifications"] .badge',
    );
    await page.waitForFunction(
      () =>
        document
          .querySelector(
            '.bottom-nav:not([aria-hidden="true"]) a[href="/chef/notifications"] .badge',
          )
          ?.textContent.trim() === "1",
    );
    const before = { ...started };
    hold = true;
    await page.evaluate(() => {
      for (let i = 0; i < 15; i++) {
        window.dispatchEvent(new Event("focus"));
        document.dispatchEvent(new Event("visibilitychange"));
      }
    });
    await sleep(1550);
    for (const path of [
      "/api/chef/workspace",
      "/api/notifications/counts",
      "/api/auth/me",
    ]) {
      assert.equal(peaks[path], 1, path + " must never overlap");
      assert.ok(
        (started[path] || 0) - (before[path] || 0) <= 2,
        path + " must coalesce a focus burst",
      );
    }
    assert.equal(aborted.length, 0, JSON.stringify(aborted));
    assert.equal(await page.locator(".chef-orders .loading").count(), 0);
    console.log(
      "PASS 15 focus/visibility events share pending requests with no abort or overlap",
    );

    const pendingCount = page.waitForRequest(
      (r) => new URL(r.url()).pathname === "/api/notifications/counts",
    );
    const pendingWorkspace = page.waitForRequest(
      (r) => new URL(r.url()).pathname === "/api/chef/workspace",
    );
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await Promise.all([pendingCount, pendingWorkspace]);
    version = 4;
    await page.evaluate(() => {
      for (let i = 0; i < 8; i++)
        window.emitTestRealtime({
          type: "notification",
          id: "changed-order-" + i,
          title: "Đơn đã cập nhật",
          scope: "chef",
          category: "order",
          priority: "high",
        });
    });
    await page.waitForFunction(
      () =>
        document
          .querySelector(
            '.bottom-nav:not([aria-hidden="true"]) a[href="/chef/notifications"] .badge',
          )
          ?.textContent.trim() === "4",
    );
    await page.waitForFunction(() =>
      document.querySelector(".chef-primary-tabs a")?.textContent.includes("4"),
    );
    await sleep(750);
    assert.equal(await badge.innerText(), "4");
    assert.equal(aborted.length, 0);
    assert.equal(peaks["/api/chef/workspace"], 1);
    assert.equal(peaks["/api/notifications/counts"], 1);
    console.log(
      "PASS realtime updates arriving during a slow read remain visible after the queued refresh",
    );

    hold = false;
    failWorkspace = true;
    await page.evaluate(() =>
      window.emitTestRealtime({ type: "notification-read" }),
    );
    await page
      .getByText("Chưa đồng bộ được dữ liệu.", { exact: false })
      .waitFor();
    assert.ok(
      (await page.locator(".chef-primary-tabs a").first().innerText()).includes(
        "4",
      ),
      "Last known data stays visible during a refresh error",
    );
    version = 5;
    await page.getByRole("button", { name: "Thử lại", exact: true }).click();
    await page.waitForFunction(() =>
      document.querySelector(".chef-primary-tabs a")?.textContent.includes("5"),
    );
    assert.equal(
      await page
        .getByText("Chưa đồng bộ được dữ liệu.", { exact: false })
        .count(),
      0,
    );
    assert.equal(aborted.length, 0);
    assert.deepEqual(errors, []);
    await mkdir(".local/refresh-check", { recursive: true });
    await page.screenshot({
      path: ".local/refresh-check/chef-refresh.png",
      fullPage: true,
    });
    console.log(
      "PASS failed background refresh retains loaded data and manual retry recovers",
    );
    console.log(
      JSON.stringify({
        peaks,
        requests: started,
        abortedRequests: aborted.length,
        pageErrors: errors.length,
      }),
    );
    await context.close();
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
