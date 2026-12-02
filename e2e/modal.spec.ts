import { test, expect, openComponent, readySelector } from "./fixtures";
import { MODAL } from "./a11y";

/**
 * The backdrop closes the modal only on a click that both starts and ends on
 * it. A press that starts inside the dialog (selecting text, dragging a
 * slider, or backing off a button) and is released over the backdrop must not
 * close it.
 */
test.describe("modal backdrop", () => {
  test.beforeEach(async ({ page }) => {
    const list = await openComponent(page, "discover");
    await list.locator(readySelector("discover")).first().focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(MODAL)).toBeVisible({ timeout: 20_000 });
  });

  /** A point on the backdrop: the top-left corner, outside the dialog box. */
  const backdropPoint = { x: 10, y: 10 };

  test("a press inside the dialog released over the backdrop keeps it open", async ({ page }) => {
    const modal = page.locator(MODAL);
    // The close button is part of the dialog and in the host document (the
    // rest of the box is the component's iframe, which keeps the pointer).
    const close = await modal.getByRole("button", { name: "Close", exact: true }).boundingBox();
    await page.mouse.move(close!.x + close!.width / 2, close!.y + close!.height / 2);
    await page.mouse.down();
    await page.mouse.move(backdropPoint.x, backdropPoint.y, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    await expect(modal).toBeVisible();
  });

  test("a press on the backdrop released over the dialog keeps it open", async ({ page }) => {
    const modal = page.locator(MODAL);
    const close = await modal.getByRole("button", { name: "Close", exact: true }).boundingBox();
    await page.mouse.move(backdropPoint.x, backdropPoint.y);
    await page.mouse.down();
    await page.mouse.move(close!.x + close!.width / 2, close!.y + close!.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    await expect(modal).toBeVisible();
  });

  test("a click on the backdrop closes it", async ({ page }) => {
    await page.mouse.click(backdropPoint.x, backdropPoint.y);
    await expect(page.locator(MODAL)).toBeHidden();
  });
});
