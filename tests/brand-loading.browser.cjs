const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const gate = () => {
  let release;
  const promise = new Promise((resolve) => (release = resolve));
  return { promise, release };
};

(async () => {
  const output = ".local/brand-loading-check";
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const errors = [];
  async function setup({ role = null, held = true, reducedMotion = "no-preference" } = {}) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (error) => errors.push(error.message));
    const state = {
      auth: gate(),
      chef: gate(),
      admin: gate(),
      fail: false,
      authRequests: 0,
      chefRequests: 0,
    };
    if (!held) state.auth.release();
    await context.addInitScript(() => {
      localStorage.setItem("tgbd-location", JSON.stringify({
        address: "Địa chỉ kiểm thử", lat: 21.03, lng: 105.85,
      }));
      window.loadingArtMounts = 0;
      new MutationObserver((records) => {
        for (const record of records) for (const node of record.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (node.matches(".brand-loading-art")) window.loadingArtMounts++;
          window.loadingArtMounts += node.querySelectorAll(".brand-loading-art").length;
        }
      }).observe(document, { subtree: true, childList: true });
    });
    await context.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      let data = {}, status = 200;
      if (path === "/api/auth/me") {
        state.authRequests++;
        await state.auth.promise;
        status = state.fail ? 503 : 200;
        data = state.fail ? { error: "Mạng kiểm thử gián đoạn" } : {
          user: role ? {
            id: "loading-user", name: "Người kiểm thử",
            email: "loading@example.invalid", role, active: 1,
          } : null,
          chef: role === "chef" ? {
            id: "loading-chef", name: "Bếp kiểm thử", status: "approved",
          } : null,
        };
      } else if (path === "/api/clock") {
        data = { serverNow: new Date().toISOString() };
      } else if (path === "/api/chef") {
        state.chefRequests++;
        await state.chef.promise;
        data = {
          chef: { id: "loading-chef", name: "Bếp kiểm thử", status: "approved" },
          products: [], menu: [], meals: [], assets: [], stats: {},
          session: null, date: new Date().toISOString().slice(0, 10),
        };
      } else if (path === "/api/admin") {
        await state.admin.promise;
        status = 503;
        data = { error: "Kết thúc tình huống kiểm thử" };
      } else if (path === "/api/notifications/counts") {
        data = { scopedCounts: {
          customer: { total: 0 }, chef: { total: 0 }, admin: { total: 0 },
        }};
      } else if (path === "/api/admin/users/registrations" ||
                 path === "/api/admin/chefs/applications") {
        data = { count: 0, ids: [] };
      } else if (path === "/api/auth/google/config") {
        data = { configured: false };
      } else if (path === "/api/realtime/ticket") {
        status = 503;
        data = { error: "Realtime fixture disabled" };
      } else if (path === "/api/catalog") {
        data = {
          dishes: [], chefs: [], meals: [], campaign: null, banners: [],
          hasMore: false, serverNow: new Date().toISOString(),
        };
      } else if (path === "/api/home-popups") {
        data = { settings: {
          version: "loading-fixture", frequency: "session",
          priority: "install", delaySeconds: 0,
          install: { enabled: false }, promotion: { enabled: false },
        }, serverNow: new Date().toISOString() };
      }
      await route.fulfill({ status, json: data }).catch(() => {});
    });
    return { context, page, state };
  }
  const overlay = (page) => page.locator('[data-brand-loading="screen"]');
  const art = (page) => overlay(page).locator(".brand-loading-art");
  async function centered(page, width, height, size) {
    await page.setViewportSize({ width, height });
    const box = await art(page).locator("svg").boundingBox();
    assert.equal(box.width, size);
    assert.ok(Math.abs(box.x + box.width / 2 - width / 2) < 1);
    assert.ok(Math.abs(box.y + box.height / 2 - height / 2) < 1);
    assert.equal(await page.evaluate(() =>
      document.documentElement.scrollWidth > innerWidth), false);
  }
  try {
    // Warm the local route compilation before testing fast responses.
    const warm = await setup({ held: false });
    await warm.page.goto(base + "/login");
    await warm.page.locator('input[type="email"]').waitFor();
    await warm.context.close();

    const fast = await setup({ held: false });
    await fast.page.goto(base + "/login");
    await fast.page.locator('input[type="email"]').waitFor();
    await sleep(250);
    assert.equal(await fast.page.evaluate(() => window.loadingArtMounts), 0);
    assert.equal(await overlay(fast.page).count(), 0);
    await fast.context.close();
    console.log("PASS fast auth does not flash the logo");

    const slow = await setup();
    await slow.page.goto(base + "/login");
    await art(slow.page).waitFor();
    assert.equal(await overlay(slow.page).count(), 1);
    assert.equal(await overlay(slow.page).getAttribute("role"), "status");
    assert.equal(await overlay(slow.page).locator(".brand-loading-sr").innerText(), "Đang tải tài khoản…");
    await sleep(1200);
    const offsets = await art(slow.page).locator("path").evaluateAll(
      (paths) => paths.map((path) => getComputedStyle(path).strokeDashoffset),
    );
    assert.ok(offsets.every((value) => parseFloat(value) === 0));
    await centered(slow.page, 320, 700, 88);
    await centered(slow.page, 390, 844, 88);
    await slow.page.screenshot({ path: output + "/mobile.png" });
    await centered(slow.page, 768, 1024, 104);
    await centered(slow.page, 1280, 800, 104);
    await slow.page.screenshot({ path: output + "/desktop.png" });
    await overlay(slow.page).locator(".brand-loading-label").waitFor();
    const animations = await art(slow.page).evaluate((el) => el.getAnimations({ subtree: true })
      .filter((a) => a.effect.getTiming().iterations === Infinity).length);
    assert.equal(animations, 3);
    slow.state.auth.release();
    await slow.page.locator('input[type="email"]').waitFor();
    assert.equal(await overlay(slow.page).count(), 0);
    await sleep(250);
    assert.equal(await overlay(slow.page).count(), 0);
    assert.equal(await slow.page.evaluate(() =>
      document.body.style.overflow === "hidden" || document.documentElement.style.overflow === "hidden"), false);
    await slow.context.close();
    console.log("PASS viewport center, stroke completion, slow label and cleanup");

    const failed = await setup({ reducedMotion: "reduce" });
    await failed.page.goto(base + "/login");
    await art(failed.page).waitFor();
    assert.equal(await art(failed.page).evaluate((el) =>
      el.getAnimations({ subtree: true }).length), 0);
    assert.ok((await art(failed.page).locator("path").evaluateAll((paths) =>
      paths.map((p) => getComputedStyle(p).strokeDashoffset))).every((x) => parseFloat(x) === 0));
    failed.state.fail = true;
    failed.state.auth.release();
    await failed.page.getByRole("button", { name: "Thử lại", exact: true }).waitFor();
    assert.equal(await overlay(failed.page).count(), 0);
    failed.state.fail = false;
    await failed.page.getByRole("button", { name: "Thử lại", exact: true }).click();
    await failed.page.locator('input[type="email"]').waitFor();
    await failed.context.close();
    console.log("PASS reduced motion, request error and retry");

    const chef = await setup({ role: "chef" });
    await chef.page.goto(base + "/chef?tab=products");
    await art(chef.page).waitFor();
    await chef.page.evaluate(() => {
      window.firstLoadingArt = document.querySelector(".brand-loading-art");
    });
    chef.state.auth.release();
    await chef.page.waitForFunction(() =>
      document.querySelector(".brand-loading-sr")?.textContent === "Đang tải bếp…");
    assert.equal(await chef.page.evaluate(() =>
      document.querySelector(".brand-loading-art") === window.firstLoadingArt), true);
    assert.equal(await chef.page.evaluate(() => window.loadingArtMounts), 1);
    chef.state.chef.release();
    await chef.page.getByRole("heading", { name: "Kho món", exact: true }).waitFor();
    await overlay(chef.page).waitFor({ state: "detached" });
    // Refresh an existing page without replacing its content with screen loading.
    chef.state.chef = gate();
    const refreshing = chef.page.waitForRequest((request) =>
      new URL(request.url()).pathname === "/api/chef");
    await chef.page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await refreshing;
    await sleep(350);
    assert.equal(await chef.page.getByRole("heading", { name: "Kho món", exact: true }).isVisible(), true);
    assert.equal(await chef.page.evaluate(() => window.loadingArtMounts), 1);
    assert.equal(await overlay(chef.page).count(), 0);
    chef.state.chef.release();
    await chef.context.close();
    console.log("PASS auth-to-chef handoff keeps one animation and background refresh stays in place");

    const nav = await setup();
    await nav.page.goto(base + "/favorites");
    await art(nav.page).waitFor();
    await sleep(1100);
    await nav.page.screenshot({ path: output + "/with-nav.png" });
    const navHome = nav.page.locator('.bottom-nav:not([aria-hidden="true"]) a[href="/"]');
    await navHome.click();
    await nav.page.waitForURL(base + "/");
    await overlay(nav.page).waitFor({ state: "detached" });
    nav.state.auth.release();
    await sleep(300);
    assert.equal(await overlay(nav.page).count(), 0);
    await nav.context.close();
    console.log("PASS navigation during loading removes the previous overlay");

    const admin = await setup({ role: "admin", held: false });
    await admin.page.goto(base + "/admin?tab=settings");
    await admin.page.setViewportSize({ width: 1280, height: 800 });
    await admin.page.locator('[data-brand-loading="section"] .brand-loading-art').waitFor();
    await overlay(admin.page).waitFor({ state: "detached" });
    assert.equal(await admin.page.locator(".admin-sidebar").isVisible(), true);
    admin.state.admin.release();
    await admin.page.getByText("Kết thúc tình huống kiểm thử", { exact: true }).waitFor();
    assert.equal(await admin.page.locator('[data-brand-loading="section"]').count(), 0);
    await admin.context.close();
    console.log("PASS admin section loading preserves the sidebar and clears on errors");

    assert.deepEqual(errors, []);
    console.log("PASS no browser JavaScript errors");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
