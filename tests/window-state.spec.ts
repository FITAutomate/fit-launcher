import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
} from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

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
const inside = (r: Rect, a: Rect) =>
  r.x >= a.x &&
  r.y >= a.y &&
  r.x + r.width <= a.x + a.width &&
  r.y + r.height <= a.y + a.height;

test("the window opens again at the size and place it was left", async () => {
  const dir = await profile();
  let { app } = await open(dir);
  try {
    const area = await workArea(app);
    // Inside the primary screen, which is small on the CI desktop.
    const left = { x: area.x + 40, y: area.y + 30, width: 900, height: 650 };
    await app.evaluate(
      ({ BrowserWindow }, bounds) =>
        BrowserWindow.getAllWindows()[0].setBounds(bounds),
      left,
    );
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
