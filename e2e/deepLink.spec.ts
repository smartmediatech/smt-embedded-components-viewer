import fs from "node:fs";
import path from "node:path";
import type { Frame, Page } from "@playwright/test";
import { test, expect, componentFrame } from "./fixtures";
import { MODAL } from "./a11y";

/**
 * Deep links (README, "Deep links: one offer, or the map at a position"): the
 * viewer's side only. The modal's components (card, reward, wearable) are
 * replaced by a stub that speaks the bridge, so the test drives the card's
 * requests itself and the real card's lookup needs no mock. The legacy map is
 * a blank stub: the tests only read the URL the viewer gives it.
 */

const BRIDGE = fs.readFileSync(path.join(__dirname, "..", "public", "smt-base-bridge.min.js"), "utf8");

async function stubModalComponents(page: Page, viewerOrigin: string) {
  const html = `<!doctype html><html lang="en"><head><title>Stub</title></head><body><p>Stub</p>
<script>${BRIDGE}</script>
<script>window.bridge = new SMTBaseBridge.ChildBridge({ origin: ${JSON.stringify(viewerOrigin)}, meta: {} });</script>
</body></html>`;
  await page.route(/\/components\/(card|reward|wearable)\//, (route) =>
    route.fulfill({ body: html, contentType: "text/html" }),
  );
}

/** The card sends navigation.go, as the real card does. */
function go(frame: Frame, feature: string, focus?: string) {
  void frame
    .evaluate(
      ([f, x]) =>
        (window as unknown as { bridge: { sendRequest: (n: string, p: object) => Promise<unknown> } }).bridge.sendRequest(
          "navigation.go",
          { feature: f, focus: x },
        ),
      [feature, focus] as const,
    )
    // The frame goes away when the modal closes or swaps.
    .catch(() => undefined);
}

const modalSrc = (page: Page) => page.locator(`${MODAL} iframe`).getAttribute("src");

test.beforeEach(async ({ page, baseURL }) => {
  await stubModalComponents(page, new URL(baseURL!).origin);
  await page.route(/\/components\/map\//, (route) =>
    route.fulfill({ body: '<!doctype html><html lang="en"><title>Map stub</title></html>', contentType: "text/html" }),
  );
});

const legacyMapSrc = (page: Page) => page.locator('iframe[src*="/components/map/"]').getAttribute("src");

test("an offer in the route's query opens the card once", async ({ page }) => {
  await page.goto("#/challenges?offer=6029");
  await expect(page.locator(MODAL)).toBeVisible();
  expect(await modalSrc(page)).toMatch(/\/card\/\?.*offer=6029&origin=challenges/);
  await expect(page).toHaveURL(/\/#\/challenges$/);

  await page.reload();
  await componentFrame(page, "/components/challenges/");
  await expect(page.locator(MODAL)).toBeHidden();
});

test("an offer in the page's query opens the card, URL-encoded", async ({ page }) => {
  await page.goto("?x=1&offer=60%2629#/rewards");
  await expect(page.locator(MODAL)).toBeVisible();
  expect(await modalSrc(page)).toMatch(/\/card\/\?.*offer=60%2629&origin=rewards/);
  await expect(page).toHaveURL(/\/\?x=1#\/rewards$/);
});

test("the card swaps to a reward, ignores face actions, and closes on its origin", async ({ page }) => {
  await page.goto("#/discover?offer=5578");
  await expect(page.locator(MODAL)).toBeVisible();
  const card = await componentFrame(page, "/components/card/");

  go(card, "action", "share");
  go(card, "scanner");
  await page.waitForTimeout(500);
  await expect(page.locator(MODAL)).toBeVisible();
  expect(await modalSrc(page)).toContain("/card/");

  go(card, "reward", "r1");
  await expect.poll(() => modalSrc(page)).toMatch(/\/reward\/\?id=r1&origin=discover/);

  const reward = await componentFrame(page, "/components/reward/");
  go(reward, "discover");
  await expect(page.locator(MODAL)).toBeHidden();
});

test("every list page closes the modal when the card asks for its origin", async ({ page }) => {
  for (const name of ["challenges", "rewards", "giveaways"]) {
    await page.goto(`#/${name}?offer=6029`);
    await expect(page.locator(MODAL)).toBeVisible();
    const card = await componentFrame(page, `/components/card/?`);
    go(card, name);
    await expect(page.locator(MODAL)).toBeHidden();
  }
});

test("an offer on a page without a card modal opens nothing later", async ({ page }) => {
  await page.goto("?offer=6029#/map-new");
  await expect(page).toHaveURL(/\/#\/map-new\?offer=6029$/);
  // Eagles nav: Discover is the sidebar section with a card modal.
  await page.getByRole("navigation").getByRole("button", { name: "Discover" }).click();
  await componentFrame(page, "/components/discover/");
  await page.waitForTimeout(1000);
  await expect(page.locator(MODAL)).toBeHidden();
});

test("a logged-out visit opens the offer after login", async ({ page }) => {
  // The login page's fonts: not backend data.
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ body: "", contentType: "text/css" }));
  await page.goto("#/discover");
  await expect(page).toHaveURL(/#\/discover/);
  const session = await page.evaluate(() => {
    const saved = JSON.stringify(localStorage);
    localStorage.clear();
    return saved;
  });

  await page.goto("about:blank");
  await page.goto("/?offer=6029#/giveaways");
  await expect(page).toHaveURL(/#\/login$/);

  // Signing in ends on "/" (index.tsx after Google or SMT; AuthPage otherwise).
  await page.evaluate((saved) => {
    for (const [key, value] of Object.entries(JSON.parse(saved) as Record<string, string>)) localStorage.setItem(key, value);
  }, session);
  await page.goto("about:blank");
  await page.goto("/#/");
  await expect(page.locator(MODAL)).toBeVisible();
  expect(await modalSrc(page)).toMatch(/offer=6029&origin=giveaways/);
  await expect(page).toHaveURL(/\/#\/giveaways$/);
});

/** Signs out, visits `deepLink`, which lands on #/login, then signs back in and ends on "/". */
async function throughLogin(page: Page, deepLink: string) {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ body: "", contentType: "text/css" }));
  await page.goto("#/discover");
  await expect(page).toHaveURL(/#\/discover/);
  const session = await page.evaluate(() => {
    const saved = JSON.stringify(localStorage);
    localStorage.clear();
    return saved;
  });
  await page.goto("about:blank");
  await page.goto(deepLink);
  await expect(page).toHaveURL(/#\/login$/);
  await page.evaluate((saved) => {
    for (const [key, value] of Object.entries(JSON.parse(saved) as Record<string, string>)) localStorage.setItem(key, value);
  }, session);
  await page.goto("about:blank");
  await page.goto("/#/");
}

test("deep links with a trailing slash survive login", async ({ page }) => {
  await throughLogin(page, "/#/challenges/?offer=6029");
  await expect(page.locator(MODAL)).toBeVisible();
  expect(await modalSrc(page)).toMatch(/offer=6029&origin=challenges/);
  await expect(page).toHaveURL(/\/#\/challenges$/);

  await throughLogin(page, "/#/map/?lat=38.1&lon=13.3");
  await expect(page).toHaveURL(/\/#\/map\?lat=38\.1&lon=13\.3$/);
  await expect.poll(() => legacyMapSrc(page)).toMatch(/#\/\?lat=38\.1&lon=13\.3$/);
});

test.describe("the legacy map at a position", () => {
  test("another position while the map is open, and Back, move the map", async ({ page }) => {
    await page.goto("#/map?lat=38.1&lon=13.3&zoom=12");
    await expect.poll(() => legacyMapSrc(page)).toMatch(/#\/\?lat=38\.1&lon=13\.3&zoom=12$/);
    await page.evaluate(() => {
      window.location.hash = "#/map?lat=-33.9&lon=151.2&zoom=15";
    });
    await expect.poll(() => legacyMapSrc(page)).toMatch(/#\/\?lat=-33\.9&lon=151\.2&zoom=15$/);
    // history.back(), not page.goBack(): a hash change fires no "load" for it to wait on.
    await page.evaluate(() => window.history.back());
    await expect(page).toHaveURL(/#\/map\?lat=38\.1&lon=13\.3&zoom=12$/);
    await expect.poll(() => legacyMapSrc(page)).toMatch(/#\/\?lat=38\.1&lon=13\.3&zoom=12$/);
  });

  // The Eagles layout shows settings only for its sidebar sections, and the map
  // is not one, so the map's settings panel cannot be opened here.
  test.skip("the open settings panel shows a position the route changes to", async ({ page }) => {
    await page.goto("#/map?lat=38.1&lon=13.3&zoom=12");
    await page.getByRole("button", { name: "Map settings" }).click();
    const lat = page.getByRole("textbox", { name: "lat", exact: true });
    await expect(lat).toHaveValue("38.1");
    await page.evaluate(() => {
      window.location.hash = "#/map?lat=-33.9&lon=151.2&zoom=15";
    });
    await expect(lat).toHaveValue("-33.9");
    await expect(page.getByRole("textbox", { name: "zoom", exact: true })).toHaveValue("15");
  });

  test("a position in the route's query goes into the map's hash query", async ({ page }) => {
    await page.goto("#/map?lat=38.1157&lon=13.3614&zoom=15");
    await expect.poll(() => legacyMapSrc(page)).toMatch(
      /\/components\/map\/\?(.*&)?config_url=map-config\.[^#]+\.json#\/\?lat=38\.1157&lon=13\.3614&zoom=15$/,
    );
  });

  test("a position in the page's query works too", async ({ page }) => {
    await page.goto("?lat=-33.9&lon=151.2#/map");
    await expect(page).toHaveURL(/\/#\/map\?lat=-33\.9&lon=151\.2$/);
    await expect.poll(() => legacyMapSrc(page)).toMatch(/#\/\?lat=-33\.9&lon=151\.2$/);
  });

  test("out-of-range values, and lat without lon, are ignored", async ({ page }) => {
    await page.goto("#/map?lat=95&lon=13.36&zoom=30");
    await expect.poll(() => legacyMapSrc(page)).toMatch(/config_url=[^#]+$/);
    await page.goto("about:blank");
    await page.goto("/#/map?lat=38.1&zoom=12");
    await expect.poll(() => legacyMapSrc(page)).toMatch(/#\/\?zoom=12$/);
  });

  test("the new map is not affected", async ({ page }) => {
    await page.goto("#/map-new?lat=38.1157&lon=13.3614");
    const src = page.locator('iframe[src*="/components/map-v2/"]');
    await expect(src).toHaveCount(1);
    expect(await src.getAttribute("src")).not.toContain("lat=");
  });

  test("a logged-out visit opens the map there after login", async ({ page }) => {
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ body: "", contentType: "text/css" }));
    await page.goto("#/discover");
    await expect(page).toHaveURL(/#\/discover/);
    const session = await page.evaluate(() => {
      const saved = JSON.stringify(localStorage);
      localStorage.clear();
      return saved;
    });

    await page.goto("about:blank");
    await page.goto("/#/map?lat=38.1157&lon=13.3614&zoom=15");
    await expect(page).toHaveURL(/#\/login$/);

    await page.evaluate((saved) => {
      for (const [key, value] of Object.entries(JSON.parse(saved) as Record<string, string>)) localStorage.setItem(key, value);
    }, session);
    await page.goto("about:blank");
    await page.goto("/#/");
    await expect(page).toHaveURL(/\/#\/map\?lat=38\.1157&lon=13\.3614&zoom=15$/);
    await expect.poll(() => legacyMapSrc(page)).toMatch(/#\/\?lat=38\.1157&lon=13\.3614&zoom=15$/);
  });
});
