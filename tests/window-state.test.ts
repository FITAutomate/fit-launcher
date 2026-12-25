import { test, expect } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_SIZE,
  WINDOW_FILE,
  nextWindowState,
  parseWindowState,
  placeWindow,
  readWindowState,
  writeWindowState,
  type Rect,
  type Tracked,
} from "../src/main/window-state";

// Two fictional screens side by side: a primary one and a second to its right.
const primary = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const second = { workArea: { x: 1920, y: 0, width: 1280, height: 984 } };
const displays = [primary, second];
// A fictional smallest window, as an outer size.
const MIN = { width: 580, height: 640 };
const saved = (bounds: Rect, maximized = false) => ({ bounds, maximized });
const inside = (r: Rect, a: Rect) =>
  r.x >= a.x &&
  r.y >= a.y &&
  r.x + r.width <= a.x + a.width &&
  r.y + r.height <= a.y + a.height;

test("only a whole saved window is read; anything else gives nothing", () => {
  const good = saved({ x: 10, y: 20, width: 900, height: 700 }, true);
  expect(parseWindowState(JSON.stringify(good))).toEqual(good);
  expect(
    parseWindowState(JSON.stringify({ ...good, theme: "dark", extra: 1 })),
  ).toEqual(good);
  for (const text of [
    "",
    "{not json",
    "null",
    "[]",
    JSON.stringify({ bounds: good.bounds }),
    JSON.stringify({ maximized: false }),
    JSON.stringify({ ...good, maximized: "yes" }),
    JSON.stringify({ ...good, bounds: { ...good.bounds, width: "900" } }),
    JSON.stringify({ ...good, bounds: { ...good.bounds, height: 0 } }),
    JSON.stringify({ ...good, bounds: { x: 1, y: 2, width: 900 } }),
  ])
    expect(parseWindowState(text)).toBeUndefined();
});

test("with nothing saved the window opens at the default size, centred on the main screen", () => {
  expect(placeWindow(undefined, displays, primary, MIN)).toEqual({
    bounds: { x: 285, y: 55, ...DEFAULT_SIZE },
    maximized: false,
  });
});

test("a saved place on a connected screen comes back as it was", () => {
  for (const bounds of [
    { x: 100, y: 50, width: 900, height: 700 },
    { x: 2000, y: 40, width: 1000, height: 800 },
    // Across both screens.
    { x: 1500, y: 100, width: 1000, height: 700 },
    // The smallest window.
    { x: 10, y: 10, ...MIN },
  ])
    expect(placeWindow(saved(bounds), displays, primary, MIN)).toEqual(
      saved(bounds),
    );
});

test("a saved size below the smallest window comes back at the smallest window, in its place", () => {
  expect(
    placeWindow(
      saved({ x: 100, y: 50, width: 400, height: 300 }),
      displays,
      primary,
      MIN,
    ).bounds,
  ).toEqual({ x: 100, y: 50, ...MIN });
});

test("a saved size larger than its screen is fitted to that screen", () => {
  // On the second screen, 300 by 200 larger than its work area.
  const placed = placeWindow(
    saved({ x: 2000, y: 40, width: 1580, height: 1184 }),
    displays,
    primary,
    MIN,
  );
  expect(placed.bounds).toEqual(second.workArea);
  // Only the axis that is too long changes.
  expect(
    placeWindow(
      saved({ x: 100, y: 50, width: 2200, height: 700 }),
      displays,
      primary,
      MIN,
    ).bounds,
  ).toEqual({ x: 0, y: 50, width: 1920, height: 700 });
  // A screen smaller than the smallest window still gets the smallest window.
  const tiny = { workArea: { x: 0, y: 0, width: 500, height: 400 } };
  expect(
    placeWindow(
      saved({ x: 10, y: 10, width: 900, height: 700 }),
      [tiny],
      tiny,
      MIN,
    ).bounds,
  ).toEqual({ x: 0, y: 0, ...MIN });
});

test("a saved place off every screen opens on the main screen, fully visible", () => {
  for (const bounds of [
    { x: -100000, y: -100000, width: 900, height: 650 },
    // A screen that was to the left and is gone.
    { x: -1500, y: 100, width: 1200, height: 800 },
    // Title bar above the top of every screen.
    { x: 100, y: -500, width: 900, height: 650 },
    // Only a sliver of the title bar on a screen.
    { x: 1920 + 1280 - 30, y: 100, width: 900, height: 650 },
  ]) {
    const placed = placeWindow(saved(bounds), displays, primary, MIN).bounds;
    expect(placed).toMatchObject({
      width: bounds.width,
      height: bounds.height,
    });
    expect(inside(placed, primary.workArea)).toBe(true);
  }
  // Larger than the main screen: fitted to it.
  const small = { workArea: { x: 0, y: 40, width: 1024, height: 728 } };
  expect(
    placeWindow(
      saved({ x: 5000, y: 5000, width: 3000, height: 2000 }),
      [small],
      small,
      MIN,
    ).bounds,
  ).toEqual(small.workArea);
});

test("a maximized window stays maximized, on its screen or on the main one", () => {
  const on = { x: 100, y: 50, width: 900, height: 700 };
  const off = { x: -100000, y: -100000, width: 900, height: 700 };
  expect(placeWindow(saved(on, true), displays, primary, MIN).maximized).toBe(
    true,
  );
  expect(placeWindow(saved(off, true), displays, primary, MIN).maximized).toBe(
    true,
  );
});

test("the file is written and read back; a missing or broken one gives nothing, with no error", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-window-"));
  try {
    expect(readWindowState(dir)).toBeUndefined();
    const state = saved({ x: -1200, y: 30, width: 900, height: 650 }, true);
    writeWindowState(dir, state);
    expect(readWindowState(dir)).toEqual(state);
    expect(await fs.readdir(dir)).toEqual([WINDOW_FILE]);
    await fs.writeFile(path.join(dir, WINDOW_FILE), "{not json");
    expect(readWindowState(dir)).toBeUndefined();
    // A folder in the file's place cannot be read or replaced; neither throws.
    await fs.rm(path.join(dir, WINDOW_FILE));
    await fs.mkdir(path.join(dir, WINDOW_FILE));
    expect(readWindowState(dir)).toBeUndefined();
    expect(() => writeWindowState(dir, state)).not.toThrow();
    expect(await fs.readdir(dir)).toEqual([WINDOW_FILE]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

// Saved 1000 by 700; the window reported 1003 by 702 for it, as Windows does
// at a display scale that is not a whole number.
const opened: Tracked = {
  saved: saved({ x: 100, y: 50, width: 1000, height: 700 }),
  reported: { width: 1003, height: 702 },
};

test("a move changes the place only, so repeated moves never grow the saved size", () => {
  let tracked = opened;
  for (let i = 1; i <= 4; i++) {
    // Each move, the window reports a little more than it was given.
    tracked = nextWindowState(
      tracked,
      "moved",
      {
        x: 100 + 10 * i,
        y: 50,
        width: 1003 + i,
        height: 702 + i,
      },
      false,
    );
    expect(tracked.saved.bounds).toEqual({
      x: 100 + 10 * i,
      y: 50,
      width: 1000,
      height: 700,
    });
  }
});

test("a close with no resize keeps the size and takes the place, as after a keyboard move", () => {
  expect(
    nextWindowState(
      opened,
      "close",
      {
        x: 1940,
        y: 60,
        width: 1005,
        height: 706,
      },
      false,
    ).saved,
  ).toEqual(saved({ x: 1940, y: 60, width: 1000, height: 700 }));
  // Untouched: nothing changes.
  expect(
    nextWindowState(
      opened,
      "close",
      {
        x: 100,
        y: 50,
        width: 1003,
        height: 702,
      },
      false,
    ),
  ).toEqual(opened);
});

test("a resize by the person, by drag or by a snap seen at close, takes the new size", () => {
  const dragged = { x: 80, y: 50, width: 820, height: 690 };
  expect(nextWindowState(opened, "resized", dragged, false)).toEqual({
    saved: saved(dragged),
    reported: { width: 820, height: 690 },
  });
  const snapped = { x: 0, y: 0, width: 960, height: 1040 };
  expect(nextWindowState(opened, "close", snapped, false).saved).toEqual(
    saved(snapped),
  );
});

test("maximize and restore change the flag only", () => {
  const maximized = nextWindowState(
    opened,
    "maximize",
    {
      x: 100,
      y: 50,
      width: 1003,
      height: 702,
    },
    false,
  );
  expect(maximized.saved).toEqual({ ...opened.saved, maximized: true });
  const restored = nextWindowState(
    maximized,
    "unmaximize",
    {
      x: 100,
      y: 50,
      width: 1005,
      height: 704,
    },
    false,
  );
  expect(restored).toEqual(opened);
});

test("while minimized only a close counts: a snap before the minimize is kept and maximized is not cleared", () => {
  const maximized: Tracked = {
    ...opened,
    saved: { ...opened.saved, maximized: true },
  };
  const snapped = { x: 0, y: 0, width: 960, height: 1040 };
  expect(nextWindowState(maximized, "close", snapped, true).saved).toEqual({
    bounds: snapped,
    maximized: true,
  });
  // A move from the keyboard: the place is taken, the size is kept.
  expect(
    nextWindowState(
      maximized,
      "close",
      { x: 1940, y: 60, width: 1005, height: 706 },
      true,
    ).saved,
  ).toEqual({
    bounds: { x: 1940, y: 60, width: 1000, height: 700 },
    maximized: true,
  });
  // Untouched: nothing changes.
  expect(
    nextWindowState(
      maximized,
      "close",
      { x: 100, y: 50, width: 1003, height: 702 },
      true,
    ),
  ).toEqual(maximized);
  for (const event of ["unmaximize", "maximize", "resized", "moved"] as const)
    expect(nextWindowState(maximized, event, snapped, true)).toEqual(maximized);
});
