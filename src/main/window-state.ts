import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";

/**
 * The size and place of the window, kept in one file in the data folder. It
 * belongs to this computer: it is not part of the profile Store, so a profile
 * export leaves it out and an import leaves it alone. No electron import, so
 * the screens and the smallest window are passed in, and this runs under
 * vitest on any system. All sizes here are outer sizes, as the file holds
 * them.
 */
export const DEFAULT_SIZE = { width: 1350, height: 930 };
export const WINDOW_FILE = "window.json";

export type Size = { width: number; height: number };
export type Rect = Size & { x: number; y: number };
export type Saved = { bounds: Rect; maximized: boolean };
export type Display = { workArea: Rect };

const length = z.number().positive();
const SavedSchema = z.object({
  bounds: z.object({
    x: z.number(),
    y: z.number(),
    width: length,
    height: length,
  }),
  maximized: z.boolean(),
});

/** Anything that is not a saved window gives undefined. */
export function parseWindowState(text: string): Saved | undefined {
  try {
    const parsed = SavedSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

type Span = { start: number; length: number };

/** The title strip a person grabs to move the window. */
const TITLE = { height: 32, reach: 64 };

/**
 * The screen a place is on: the first whose work area holds the title strip
 * by at least 64 px across and its full height down. A window that spans two
 * screens stays; one whose title bar cannot be reached is on none.
 */
export function screenOf(rect: Rect, displays: Display[]) {
  return displays.find(({ workArea: a }) => {
    const across =
      Math.min(rect.x + rect.width, a.x + a.width) - Math.max(rect.x, a.x);
    return (
      across >= TITLE.reach &&
      rect.y >= a.y &&
      rect.y + TITLE.height <= a.y + a.height
    );
  });
}

/**
 * One axis of a window that keeps its place: a length the screen holds stays
 * where it is; a longer one fills the screen from its start. Never below `min`.
 */
function keep(
  start: number,
  length: number,
  areaStart: number,
  areaLength: number,
  min: number,
): Span {
  const fits = Math.round(length) <= areaLength;
  return {
    start: fits ? start : areaStart,
    length: Math.max(fits ? Math.round(length) : areaLength, min),
  };
}

/** One axis of a window centred on a screen, fitted to it, never below `min`. */
function centre(
  length: number,
  areaStart: number,
  areaLength: number,
  min: number,
): Span {
  const fitted = Math.max(Math.min(Math.round(length), areaLength), min);
  return {
    start: areaStart + Math.round((areaLength - fitted) / 2),
    length: fitted,
  };
}

/**
 * Where the window opens. A saved place on a connected screen stays, at a
 * size that screen holds. With nothing saved, or a place off every screen,
 * the window is centred on the primary screen at the saved or default size,
 * fitted to it. The size never goes below `min`, the smallest window.
 */
export function placeWindow(
  saved: Saved | undefined,
  displays: Display[],
  primary: Display,
  min: Size,
): Saved {
  const bounds = (x: Span, y: Span) => ({
    x: x.start,
    y: y.start,
    width: x.length,
    height: y.length,
  });
  const on = saved && screenOf(saved.bounds, displays);
  if (saved && on) {
    const { workArea: a } = on,
      { bounds: b } = saved;
    return {
      bounds: bounds(
        keep(b.x, b.width, a.x, a.width, min.width),
        keep(b.y, b.height, a.y, a.height, min.height),
      ),
      maximized: saved.maximized,
    };
  }
  const { workArea: a } = primary,
    size = saved?.bounds ?? DEFAULT_SIZE;
  return {
    bounds: bounds(
      centre(size.width, a.x, a.width, min.width),
      centre(size.height, a.y, a.height, min.height),
    ),
    maximized: saved?.maximized ?? false,
  };
}

/** A missing or unreadable file means the default size, with no error. */
export function readWindowState(dir: string): Saved | undefined {
  try {
    return parseWindowState(
      fs.readFileSync(path.join(dir, WINDOW_FILE), "utf8"),
    );
  } catch {
    return undefined;
  }
}

/** Failing to save the place must never stop the window from closing. */
export function writeWindowState(dir: string, saved: Saved) {
  const file = path.join(dir, WINDOW_FILE);
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(saved), "utf8");
    fs.renameSync(temp, file);
  } catch {
    try {
      fs.rmSync(temp, { force: true });
    } catch {
      // Nothing more to do: the old file, if any, is still whole.
    }
  }
}
