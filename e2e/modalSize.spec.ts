import { test, expect } from "@playwright/test";
import { fitDimensions, MIN_BOX_WIDTH } from "../src/components/fitDimensions";

/**
 * The modal box size (QA #7, WCAG 1.4.10 Reflow). Pure function, no browser:
 * portrait phones, tablets and desktops keep their 10:16 box, short landscape
 * windows get the full width instead of a ~150 px sliver.
 */
const round = (d: { width: number; height: number }) => ({ width: Math.round(d.width), height: Math.round(d.height) });

test.describe("fitDimensions", () => {
  test("keeps the 10:16 box on portrait phones, laptops and desktops", () => {
    expect(round(fitDimensions(390, 844))).toEqual({ width: 370, height: 592 });
    expect(round(fitDimensions(1280, 800))).toEqual({ width: 400, height: 640 });
    expect(round(fitDimensions(1920, 1080))).toEqual({ width: 575, height: 920 });
  });

  test("keeps the ratio box on narrow portrait phones, even under the reflow width", () => {
    expect(round(fitDimensions(320, 640))).toEqual({ width: 300, height: 480 });
    expect(round(fitDimensions(375, 600))).toEqual({ width: 315, height: 504 });
  });

  test("uses the full width in short landscape windows", () => {
    expect(fitDimensions(844, 390)).toEqual({ width: 824, height: 294 });
    expect(fitDimensions(667, 375)).toEqual({ width: 647, height: 279 });
  });

  test("never narrower than the reflow width, close button room kept", () => {
    for (const [w, h] of [[844, 390], [667, 375], [932, 430], [1024, 500]]) {
      const box = fitDimensions(w, h);
      expect(box.width).toBeGreaterThanOrEqual(MIN_BOX_WIDTH);
      expect(box.height).toBeLessThanOrEqual(h - 96);
    }
  });
});
