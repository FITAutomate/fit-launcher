import {
  test,
  expect,
  _electron as electron,
  type Locator,
  type Page,
} from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MIN_WINDOW } from "../src/shared/board-size";
import { resize, smallestWindow } from "./smallest-window";

/**
 * A fictional profile of three groups. "Beta one" points at a folder that is
 * not there.
 */
async function start() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-narrow-"));
  await fs.writeFile(
    path.join(dir, "workspace.json"),
    JSON.stringify({
      schemaVersion: 1,
      setupComplete: true,
      launches: [
        { id: "a", label: "Alpha one", group: "Alpha", shellName: "alpha1" },
        { id: "b", label: "Alpha two", group: "Alpha" },
        { id: "c", label: "Beta one", group: "Beta", missing: true },
        { id: "d", label: "Gamma one", group: "Gamma" },
      ].map(({ missing, ...card }) => ({
        ...card,
        absolutePath: missing ? path.join(dir, "no-such-folder") : dir,
      })),
    }),
  );
  const app = await electron.launch({ args: [".", "--data-dir", dir] });
  const page = await app.firstWindow();
  await expect(page.locator(".repo-card").first()).toBeVisible();
  const size = await smallestWindow(app, page);
  return { app, page, dir, size };
}
const card = (page: Page, id: string) =>
  page.locator(`.react-flow__node-repo[data-id="${id}"] .repo-card`);
const toggle = (page: Page, title: string) =>
  page.getByRole("button", { name: `Details for ${title}`, exact: true });
const box = async (locator: Locator) => (await locator.boundingBox())!;
/**
 * The positions the app has stored. Asked of the app, not read from
 * layout.json: on Windows a save cannot replace that file while the test
 * holds it open, and such a save is not tried again.
 */
const stored = async (page: Page) =>
  (await page.evaluate(() => window.launcher.state())).layout.positions;
/** Waits until the board shows one column: four cards at one x, all short. */
const oneColumn = (page: Page) =>
  expect
    .poll(() =>
      page.locator(".react-flow__node-repo").evaluateAll((nodes) => {
        const xs = nodes.map((n) => Math.round(n.getBoundingClientRect().x));
        return (
          nodes.length === 4 &&
          xs.every((x) => x === xs[0]) &&
          nodes.every((n) => n.querySelector(".repo-card.short"))
        );
      }),
    )
    .toBe(true);
type Box = { x: number; y: number; width: number; height: number };
const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 0.5 &&
  inner.y >= outer.y - 0.5 &&
  inner.x + inner.width <= outer.x + outer.width + 0.5 &&
  inner.y + inner.height <= outer.y + outer.height + 0.5;
const meets = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

test("the smallest window shows the header, a group header and two short cards in full", async () => {
  const { app, page, dir, size } = await start();
  try {
    await oneColumn(page);
    const window = { x: 0, y: 0, ...size };
    const flow = await box(page.locator(".react-flow"));
    expect(inside(await box(page.getByRole("banner")), window)).toBe(true);
    expect(
      inside(await box(page.locator(".launch-group-header").first()), flow),
    ).toBe(true);
    const controls = await box(page.locator(".react-flow__controls"));
    const list = await box(page.locator(".accessible-list"));
    for (const id of ["a", "b"]) {
      const r = await box(card(page, id));
      expect(inside(r, flow), id).toBe(true);
      expect(meets(r, controls), id).toBe(false);
      expect(meets(r, list), id).toBe(false);
      await expect(card(page, id)).toHaveClass(/\bshort\b/);
      await expect(card(page, id).locator(".card-path")).toHaveCount(0);
      // The five buttons fit in the short card.
      const actions = await box(card(page, id).locator(".actions"));
      expect(actions.y + actions.height).toBeLessThanOrEqual(r.y + r.height);
      await expect(card(page, id).locator(".actions button")).toHaveCount(5);
    }
    await page.screenshot({
      path: `test-results/narrow-window-${MIN_WINDOW.width}.png`,
    });
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a short card opens in place to the full card from the keyboard, Edit works there, and it closes again; nothing is stored", async () => {
  const { app, page, dir } = await start();
  try {
    // The layout of the wide window is stored first; wait for the one column
    // of the smallest window, so what follows is measured against it.
    await expect
      .poll(async () => {
        const positions = Object.values(await stored(page));
        return positions.length === 4 && positions.every((p) => p.x === 0);
      })
      .toBe(true);
    const before = await stored(page);
    const details = toggle(page, "Alpha one");
    await expect(details).toHaveAttribute("aria-expanded", "false");
    await details.focus();
    await page.keyboard.press("Enter");
    await expect(details).toHaveAttribute("aria-expanded", "true");
    const opened = card(page, "a");
    await expect(opened.locator(".card-path")).toBeVisible();
    await expect(opened.locator(".jump-command")).toHaveText("alpha1");
    await expect(opened.locator(".drag-handle small")).toHaveText("Alpha");
    await expect(
      opened.getByRole("button", { name: "Edit", exact: true }),
    ).toBeVisible();
    await expect(
      opened.getByRole("button", { name: "Remove", exact: true }),
    ).toBeVisible();
    // The card below moves down; the open card covers nothing.
    await expect
      .poll(async () => {
        const a = await box(opened),
          b = await box(card(page, "b"));
        return b.y >= a.y + a.height;
      })
      .toBe(true);
    await page.screenshot({
      path: `test-results/narrow-window-${MIN_WINDOW.width}-open.png`,
    });
    // Opening a card writes no position.
    expect(await stored(page)).toEqual(before);

    await opened.getByRole("button", { name: "Edit", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Edit shortcut" }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await expect(dialog).toHaveCount(0);

    await details.focus();
    await page.keyboard.press("Space");
    await expect(details).toHaveAttribute("aria-expanded", "false");
    await expect(opened.locator(".card-path")).toHaveCount(0);
    await expect(opened).toHaveClass(/\bshort\b/);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a short card with a missing folder says so in words and repairs in one press", async () => {
  const { app, page, dir } = await start();
  try {
    await page.getByRole("textbox", { name: "Search" }).fill("Beta");
    const repair = card(page, "c").getByRole("button", {
      name: "Folder missing. Repair",
    });
    await expect(repair).toBeVisible();
    await expect(repair).toHaveText(/Repair/);
    await repair.click();
    await expect(
      page.getByRole("dialog").getByRole("heading", { name: "Edit shortcut" }),
    ).toBeVisible();
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a board with two or more columns shows the full cards", async () => {
  const { app, page, dir } = await start();
  try {
    await resize(app, 1400, 1000);
    await expect(page.locator(".card-toggle")).toHaveCount(0);
    await expect(card(page, "a").locator(".card-path")).toBeVisible();
    await expect(card(page, "a")).not.toHaveClass(/\bshort\b/);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
