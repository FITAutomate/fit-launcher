import { expect, type ElectronApplication, type Page } from "@playwright/test";
import { MIN_WINDOW } from "../src/shared/board-size";

/**
 * At display scales that are not whole numbers, Windows gives the smallest
 * window a few pixels more than MIN_WINDOW inside (measured: 563 by 582 at
 * 125%). The app sets the minimum on the outer size, and the conversion
 * between outer and inner size rounds. This is the allowance SLACK in
 * src/main/window-state.ts makes for the same rounding; it covers rounding
 * only, so a window MIN_WINDOW + ROUNDING or more on either axis is wrong.
 */
export const ROUNDING = 8;

/** The inner size is MIN_WINDOW, give or take the rounding above. */
export const atSmallest = ([width, height]: number[]) =>
  width >= MIN_WINDOW.width &&
  width < MIN_WINDOW.width + ROUNDING &&
  height >= MIN_WINDOW.height &&
  height < MIN_WINDOW.height + ROUNDING;

export const inner = (page: Page) =>
  page.evaluate(() => [window.innerWidth, window.innerHeight]);

export const resize = (
  app: ElectronApplication,
  width: number,
  height: number,
) =>
  app.evaluate(
    ({ BrowserWindow }, [w, h]) =>
      BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height],
  );

/**
 * Asks for less than the smallest size, waits until the window stops at it,
 * and returns the inner size the window really has, for box checks.
 */
export async function smallestWindow(app: ElectronApplication, page: Page) {
  await resize(app, 1, 1);
  let [width, height] = [0, 0];
  await expect(async () => {
    [width, height] = await inner(page);
    expect(
      atSmallest([width, height]),
      `the smallest window measured ${width} by ${height} inside`,
    ).toBe(true);
  }).toPass({ timeout: 5000 });
  return { width, height };
}
