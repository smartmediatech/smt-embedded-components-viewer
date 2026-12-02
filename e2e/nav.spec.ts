import { test, expect } from "./fixtures";

/**
 * The component nav: its order and labels. "Earn" is the product's name for
 * challenges; the route and the component keep "challenges".
 */
test("nav lists Discover, Earn, Rewards, Giveaways, Map, Map (new)", async ({ page }) => {
  await page.goto("#/discover");
  const nav = page.getByRole("navigation", { name: "Components" });
  await expect(nav.getByRole("link")).toHaveText(["Discover", "Earn", "Rewards", "Giveaways", "Map", "Map (new)"]);
});

test("Earn opens the challenges component and shows as the current page", async ({ page }) => {
  await page.goto("#/discover");
  await page.getByRole("link", { name: "Earn" }).click();
  await expect(page).toHaveURL(/#\/challenges$/);
  await expect(page.getByRole("link", { name: "Earn" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "Earn settings" })).toBeVisible();
});

/**
 * Page navigation is links, not tabs (Voice Control: "click Rewards"), and
 * aria-current="page" marks exactly the page that is showing.
 */
test("aria-current follows the active page as links switch pages", async ({ page }) => {
  await page.goto("#/discover");
  const nav = page.getByRole("navigation", { name: "Components" });
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Rewards" })).toHaveAttribute("href", "#/rewards");

  const current = nav.locator('[aria-current="page"]');
  await expect(current).toHaveText(["Discover"]);

  await nav.getByRole("link", { name: "Rewards" }).click();
  await expect(page).toHaveURL(/#\/rewards$/);
  await expect(current).toHaveText(["Rewards"]);
  await expect(nav.getByRole("link", { name: "Discover" })).not.toHaveAttribute("aria-current");

  await nav.getByRole("link", { name: "Giveaways" }).click();
  await expect(page).toHaveURL(/#\/giveaways$/);
  await expect(current).toHaveText(["Giveaways"]);
  await expect(page.getByRole("button", { name: "Giveaways settings" })).toBeVisible();
});
