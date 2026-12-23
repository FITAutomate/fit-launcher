import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Locator,
  type Page,
} from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const ICONS = [
  "Launch",
  "Discovered",
  "Ports",
  "Get a project from GitHub",
  "Keep on top",
  "Settings",
  "Send feedback",
];

/** A fictional profile with three groups, so the header holds Fold all. */
async function start() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-frame-"));
  await fs.writeFile(
    path.join(dir, "workspace.json"),
    JSON.stringify({
      schemaVersion: 1,
      setupComplete: true,
      launches: [
        ["a", "Example project", "Alpha"],
        ["b", "Alpha two", "Alpha"],
        ["c", "Beta one", "Beta"],
        ["d", "Gamma one", "Gamma"],
      ].map(([id, label, group]) => ({
        id,
        label,
        group,
        absolutePath: dir,
      })),
    }),
  );
  return open(dir);
}
async function open(dir: string) {
  const app = await electron.launch({ args: [".", "--data-dir", dir] });
  const page = await app.firstWindow();
  await expect(page.locator(".repo-card").first()).toBeVisible();
  return { app, page, dir };
}
const resize = (app: ElectronApplication, width: number, height: number) =>
  app.evaluate(
    ({ BrowserWindow }, [w, h]) =>
      BrowserWindow.getAllWindows()[0].setSize(w, h),
    [width, height],
  );
const nav = (page: Page) =>
  page.getByRole("navigation", { name: "Main navigation" });
const icon = (page: Page, name: string) =>
  nav(page).getByRole("button", { name, exact: true });
const word = (page: Page) => nav(page).locator(".icon-word").first();
const box = async (locator: Locator) => (await locator.boundingBox())!;

/** Each row's children lie inside the header, side by side, none cut off. */
async function fits(page: Page) {
  return page.evaluate(() => {
    const problems: string[] = [];
    const header = document.querySelector(".app-header")!;
    const outer = header.getBoundingClientRect();
    const name = (element: Element) =>
      element.getAttribute("aria-label") ||
      element.textContent?.trim() ||
      element.className;
    for (const row of Array.from(
      header.querySelectorAll(
        ".header-row, .icon-bar, .header-tools, .icon-group",
      ),
    )) {
      const children = Array.from(row.children).filter(
        (child) =>
          !child.matches("[popover]") && (child as HTMLElement).offsetWidth > 0,
      );
      children.forEach((child, i) => {
        const r = child.getBoundingClientRect();
        if (r.left < outer.left - 0.5 || r.right > outer.right + 0.5)
          problems.push(`${name(child)} leaves the header`);
        for (const other of children.slice(i + 1)) {
          const o = other.getBoundingClientRect();
          if (r.left < o.right - 0.5 && o.left < r.right - 0.5)
            problems.push(`${name(child)} overlaps ${name(other)}`);
        }
      });
    }
    for (const control of Array.from(
      header.querySelectorAll("button, select, input"),
    )) {
      const element = control as HTMLElement;
      if (element.closest("[popover]")) continue;
      if (element.scrollWidth > element.clientWidth)
        problems.push(`${name(element)} is cut off`);
    }
    return problems;
  });
}

test("the header holds every page and tool at 850 by 600 and wide, each one press away", async () => {
  const { app, page, dir } = await start();
  try {
    const { version } = await page.evaluate(() => window.launcher.state());
    for (const [width, height] of [
      [850, 600],
      [1600, 1000],
    ]) {
      await resize(app, width, height);
      await expect
        .poll(() => page.evaluate(() => window.innerWidth))
        .toBeGreaterThan(width - 40);
      expect(await page.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(
        width,
      );
      await expect(page.locator(".sidebar")).toHaveCount(0);
      for (const name of ICONS) {
        await expect(icon(page, name)).toBeVisible();
        await expect(icon(page, name)).toHaveAttribute("title", name);
      }
      for (const tool of ["Fold all", "Fit all", "Auto arrange", "+ Add"])
        await expect(
          page.getByRole("banner").getByRole("button", { name: tool }),
        ).toBeVisible();
      await expect(
        page.getByRole("banner").getByLabel("Sort cards"),
      ).toBeVisible();
      expect(await fits(page)).toEqual([]);
      await page.screenshot({ path: `test-results/app-frame-${width}.png` });
    }
    await expect(page.locator(".app-footer")).toContainText(
      "Closing this window keeps Launcher in the tray",
    );
    await expect(page.locator(".app-footer")).toContainText(
      `Windows · ${version}`,
    );

    await expect(icon(page, "Launch")).toHaveAttribute("aria-current", "page");
    await icon(page, "Discovered").click();
    await expect(icon(page, "Discovered")).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(icon(page, "Launch")).not.toHaveAttribute("aria-current");

    // One press from Launch and from Discovered.
    const dialog = page.getByRole("dialog");
    const opens: [string, Locator][] = [
      ["Launch", page.locator(".react-flow")],
      [
        "Discovered",
        page.getByRole("heading", { name: "Find your next shortcut" }),
      ],
      ["Ports", page.getByRole("heading", { name: "Ports", exact: true })],
      [
        "Get a project from GitHub",
        dialog.getByRole("heading", { name: "Get a project from GitHub" }),
      ],
      ["Settings", dialog.getByRole("heading", { name: "Settings" })],
      ["Send feedback", dialog.getByRole("heading", { name: "Send feedback" })],
    ];
    for (const from of ["Launch", "Discovered"])
      for (const [name, shown] of opens) {
        await icon(page, from).click();
        await icon(page, name).click();
        await expect(shown).toBeVisible();
        if (await dialog.count())
          await dialog.getByRole("button", { name: "Close dialog" }).click();
        await expect(dialog).toHaveCount(0);
      }
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("the icon bar shows its words while the pointer is over it, and the board keeps its place", async () => {
  const { app, page, dir } = await start();
  try {
    const board = await box(page.locator(".react-flow"));
    const card = await box(page.locator(".repo-card").first());
    await expect(word(page)).toBeHidden();
    await nav(page).hover();
    await expect(word(page)).toBeVisible();
    await expect(word(page).locator(".icon-count")).toHaveText("4");
    expect(await box(page.locator(".react-flow"))).toEqual(board);
    expect(await box(page.locator(".repo-card").first())).toEqual(card);
    await page.mouse.move(
      board.x + board.width / 2,
      board.y + board.height / 2,
    );
    await expect(word(page)).toBeHidden();
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("the icon bar shows its words while the keyboard focus is in it, and the board keeps its place", async () => {
  const { app, page, dir } = await start();
  try {
    const board = await box(page.locator(".react-flow"));
    const card = await box(page.locator(".repo-card").first());
    await page.getByRole("textbox", { name: "Search" }).click();
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press("Tab");
      if (
        await page.evaluate(
          () => !!document.activeElement?.closest(".icon-bar"),
        )
      )
        break;
    }
    await expect(nav(page).locator(":focus")).toHaveCount(1);
    await expect(word(page)).toBeVisible();
    expect(await box(page.locator(".react-flow"))).toEqual(board);
    expect(await box(page.locator(".repo-card").first())).toEqual(card);
    // Away from the bar: pointer at the bottom of the board, focus there too.
    await page.mouse.click(
      board.x + board.width / 2,
      board.y + board.height - 30,
    );
    await expect(word(page)).toBeHidden();
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("the pin keeps the window on top until it is pressed again, says so, and is off after a restart", async () => {
  const started = await start();
  let { app, page } = started;
  const { dir } = started;
  const onTop = (app: ElectronApplication) =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isAlwaysOnTop(),
    );
  const shape = (page: Page) =>
    icon(page, "Keep on top").locator("svg").innerHTML();
  try {
    const pin = icon(page, "Keep on top");
    await expect(pin).toHaveAttribute("aria-pressed", "false");
    const off = await shape(page);
    expect(await onTop(app)).toBe(false);

    await pin.click();
    await expect(pin).toHaveAttribute("aria-pressed", "true");
    expect(await onTop(app)).toBe(true);
    expect(await shape(page)).not.toBe(off);

    // Settings opens above the pinned window and closes again.
    const dialog = page.getByRole("dialog");
    await icon(page, "Settings").click();
    await expect(
      dialog.getByRole("heading", { name: "Settings" }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await expect(dialog).toHaveCount(0);
    expect(await onTop(app)).toBe(true);

    await pin.click();
    await expect(pin).toHaveAttribute("aria-pressed", "false");
    expect(await onTop(app)).toBe(false);
    expect(await shape(page)).toBe(off);

    await pin.click();
    await expect(pin).toHaveAttribute("aria-pressed", "true");
    await app.close();
    ({ app, page } = await open(dir));
    await expect(icon(page, "Keep on top")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(await onTop(app)).toBe(false);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
