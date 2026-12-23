import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";

/**
 * The size and place of the window, kept in one file in the data folder. It
 * belongs to this computer: it is not part of the profile Store, so a profile
 * export leaves it out and an import leaves it alone. No electron import, so
 * the screens are passed in and this runs under vitest on any system.
 */
export const DEFAULT_SIZE = { width: 1350, height: 930 };
export const MIN_SIZE = { width: 850, height: 600 };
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

export const clampSize = (size: Size, min: Size = MIN_SIZE): Size => ({
  width: Math.max(Math.round(size.width), min.width),
  height: Math.max(Math.round(size.height), min.height),
});

/** The title strip a person grabs to move the window. */
const TITLE = { height: 32, reach: 64 };

/**
 * A place is on a connected screen when the title strip lies on one screen's
 * work area by at least 64 px across and its full height down. A window that
 * spans two screens stays; one whose title bar cannot be reached does not.
 */
export function onScreen(rect: Rect, displays: Display[]) {
  return displays.some(({ workArea: a }) => {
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
 * Where the window opens. With nothing saved, at the default size where the
 * system puts it. A saved place off every screen is centred on the primary
 * screen at a size that fits it, never below the minimum.
 */
export function placeWindow(
  saved: Saved | undefined,
  displays: Display[],
  primary: Display,
  min: Size = MIN_SIZE,
  fallback: Size = DEFAULT_SIZE,
): { bounds?: Rect; size: Size; maximized: boolean } {
  if (!saved) return { size: fallback, maximized: false };
  const size = clampSize(saved.bounds, min);
  if (onScreen({ ...saved.bounds, ...size }, displays))
    return {
      bounds: { x: saved.bounds.x, y: saved.bounds.y, ...size },
      size,
      maximized: saved.maximized,
    };
  const area = primary.workArea;
  const fit = clampSize(
    {
      width: Math.min(size.width, area.width),
      height: Math.min(size.height, area.height),
    },
    min,
  );
  return {
    bounds: {
      x: area.x + Math.round((area.width - fit.width) / 2),
      y: area.y + Math.round((area.height - fit.height) / 2),
      ...fit,
    },
    size: fit,
    maximized: saved.maximized,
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
