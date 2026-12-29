import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
} from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { atSmallest } from "./smallest-window";

type Rect = { x: number; y: number; width: number; height: number };

/** A fictional profile with one card in a data folder of its own. */
async function profile(window?: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-window-"));
  await fs.writeFile(
    path.join(dir, "workspace.json"),
    JSON.stringify({
      schemaVersion: 1,
      setupComplete: true,
      launches: [{ id: "a", label: "Example project", absolutePath: dir }],
    }),
  );
  if (window !== undefined)
    await fs.writeFile(path.join(dir, "window.json"), window);
  return dir;
}
async function open(dir: string) {
  const app = await electron.launch({ args: [".", "--data-dir", dir] });
  const page = await app.firstWindow();
  await expect(page.locator(".repo-card").first()).toBeVisible();
  return { app, page };
}
const workArea = (app: ElectronApplication) =>
  app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
const normalBounds = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getNormalBounds(),
  );
const maximized = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].isMaximized(),
  );
/**
 * Sets the bounds with no end-of-drag event, as a snap or a move from the
 * keyboard leaves the window.
 */
const leave = (app: ElectronApplication, bounds: Rect) =>
  app.evaluate(
    ({ BrowserWindow }, bounds) =>
      BrowserWindow.getAllWindows()[0].setBounds(bounds),
    bounds,
  );
const sizes = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    return {
      outer: win.getSize(),
      content: win.getContentSize(),
      min: win.getMinimumSize(),
    };
  });
const inside = (r: Rect, a: Rect) =>
  r.x >= a.x &&
  r.y >= a.y &&
  r.x + r.width <= a.x + a.width &&
  r.y + r.height <= a.y + a.height;

test("the window opens again at the size and place it was left, also when no drag ended there", async () => {
  const dir = await profile();
  let { app } = await open(dir);
  try {
    const area = await workArea(app);
    // Inside the primary screen, which is small on the CI desktop.
    const left = { x: area.x + 40, y: area.y + 30, width: 900, height: 650 };
    await leave(app, left);
    await expect.poll(() => normalBounds(app)).toEqual(left);
    await app.close();
    ({ app } = await open(dir));
    expect(await normalBounds(app)).toEqual(left);
    expect(await maximized(app)).toBe(false);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a start and a quit with no move and no resize leave the window file as it was", async () => {
  // Written in a form the app never writes (maximized first, indented, a
  // final newline), so any write would change the bytes.
  for (const maximized of [false, true]) {
    const text =
      JSON.stringify(
        { maximized, bounds: { x: 60, y: 20, width: 700, height: 680 } },
        null,
        2,
      ) + "\n";
    const dir = await profile(text);
    try {
      for (let i = 0; i < 3; i++) {
        const { app } = await open(dir);
        await app.close();
        expect(
          await fs.readFile(path.join(dir, "window.json"), "utf8"),
          `maximized: ${maximized}, start ${i + 1}`,
        ).toBe(text);
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

/** The outer size and minimum as they are; whether the inner size is the smallest. */
const reopened = async (app: ElectronApplication) => {
  const { outer, content, min } = await sizes(app);
  return { outer, content: atSmallest(content), min };
};

test("a window left at the smallest size opens at it again, and a smaller saved size opens at it too", async () => {
  const dir = await profile();
  let { app } = await open(dir);
  try {
    const area = await workArea(app);
    const { min } = await sizes(app);
    await leave(app, {
      x: area.x + 20,
      y: area.y + 20,
      width: min[0],
      height: min[1],
    });
    await app.close();
    ({ app } = await open(dir));
    await expect
      .poll(() => reopened(app))
      .toEqual({ outer: min, content: true, min });
    await app.close();
    await fs.writeFile(
      path.join(dir, "window.json"),
      JSON.stringify({
        bounds: { x: area.x + 20, y: area.y + 20, width: 100, height: 100 },
        maximized: false,
      }),
    );
    ({ app } = await open(dir));
    await expect
      .poll(() => reopened(app))
      .toEqual({ outer: min, content: true, min });
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a window left maximized opens maximized, also when it was minimized last", async () => {
  const dir = await profile();
  let { app } = await open(dir);
  try {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].maximize(),
    );
    await expect.poll(() => maximized(app)).toBe(true);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].minimize(),
    );
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].isMinimized(),
        ),
      )
      .toBe(true);
    await app.close();
    ({ app } = await open(dir));
    expect(await maximized(app)).toBe(true);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a window left with no drag and then minimized opens again at that size and place", async () => {
  const dir = await profile();
  let { app } = await open(dir);
  try {
    const area = await workArea(app);
    const left = { x: area.x + 40, y: area.y + 30, width: 900, height: 650 };
    await leave(app, left);
    await expect.poll(() => normalBounds(app)).toEqual(left);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].minimize(),
    );
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].isMinimized(),
        ),
      )
      .toBe(true);
    await app.close();
    ({ app } = await open(dir));
    expect(await normalBounds(app)).toEqual(left);
    expect(await maximized(app)).toBe(false);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a saved place off every screen opens on the main screen, fully visible", async () => {
  const dir = await profile(
    JSON.stringify({
      bounds: { x: -100000, y: -100000, width: 900, height: 650 },
      maximized: false,
    }),
  );
  const { app } = await open(dir);
  try {
    const bounds = await normalBounds(app);
    expect(bounds).toMatchObject({ width: 900, height: 650 });
    expect(inside(bounds, await workArea(app))).toBe(true);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a broken window file opens at the default size, with no error", async () => {
  // The default size as this machine allows it: a small screen clamps it.
  const fresh = await profile();
  const dir = await profile("{not json");
  const size = (app: ElectronApplication) =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getSize(),
    );
  let app: ElectronApplication | undefined;
  try {
    ({ app } = await open(fresh));
    const expected = await size(app);
    await app.close();
    app = undefined;
    const opened = await open(dir);
    app = opened.app;
    expect(await size(app)).toEqual(expected);
    expect(await maximized(app)).toBe(false);
    const { warnings } = await opened.page.evaluate(() =>
      window.launcher.state(),
    );
    expect(warnings).toEqual([]);
    await expect(opened.page.getByRole("alert")).toHaveCount(0);
  } finally {
    await app?.close();
    await fs.rm(fresh, { recursive: true, force: true });
    await fs.rm(dir, { recursive: true, force: true });
  }
});
