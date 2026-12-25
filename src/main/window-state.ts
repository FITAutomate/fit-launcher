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

/**
 * What a window did that can change what is saved. "resized" is the end of
 * a resize by the person; "moved" the end of a move by the person; "close"
 * the window being closed, which also follows a snap or a move from the
 * keyboard, as those end no drag, and a quit while the window is minimized.
 */
export type WindowEvent =
  "resized" | "moved" | "maximize" | "unmaximize" | "close";

/**
 * What is saved, and the size the window reported for the saved size. At
 * display scales that are not whole numbers Windows gives a window a few
 * pixels more than the size asked for, so the reported size is not the
 * saved size, and saving it would grow the window a little with each write.
 */
export type Tracked = { saved: Saved; reported: Size };

/** More than rounding: a snap or a resize by the person. */
const SLACK = 8;

/**
 * The next saved state. Only a resize by the person changes the width and
 * the height; a move changes the place only; maximize and restore change
 * the flag only. On close the place is taken, and the size only when it
 * differs from the reported size by more than rounding.
 *
 * `now` is the last size and place the window had while it was not
 * minimized, so a close while minimized keeps a snap made before the
 * minimize. While minimized only a close counts: a minimized window reports
 * itself as not maximized, so the other events would clear the flag of a
 * maximized window, and a close never touches the flag.
 */
export function nextWindowState(
  tracked: Tracked,
  event: WindowEvent,
  now: Rect,
  minimized: boolean,
): Tracked {
  if (minimized && event !== "close") return tracked;
  const { saved } = tracked;
  const resized = (): Tracked => ({
    saved: { ...saved, bounds: now },
    reported: { width: now.width, height: now.height },
  });
  const moved = (): Tracked => ({
    ...tracked,
    saved: { ...saved, bounds: { ...saved.bounds, x: now.x, y: now.y } },
  });
  switch (event) {
    case "resized":
      return resized();
    case "moved":
      return moved();
    case "maximize":
    case "unmaximize":
      return {
        ...tracked,
        saved: { ...saved, maximized: event === "maximize" },
      };
    case "close":
      return Math.abs(now.width - tracked.reported.width) > SLACK ||
        Math.abs(now.height - tracked.reported.height) > SLACK
        ? resized()
        : moved();
  }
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
