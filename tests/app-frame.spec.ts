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
import { MIN_WINDOW } from "../src/shared/board-size";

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
      BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height],
  );
const inner = (page: Page) =>
  page.evaluate(() => [window.innerWidth, window.innerHeight]);
const banner = (page: Page) => page.getByRole("banner");
const more = (page: Page) =>
  banner(page).getByRole("button", { name: "More", exact: true });
const TOOLS = ["Fold all", "Fit all", "Auto arrange", "Reset layout"];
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
          !child.matches(":popover-open") &&
          (child as HTMLElement).offsetWidth > 0,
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
      if (element.closest(":popover-open")) continue;
      if (element.scrollWidth > element.clientWidth)
        problems.push(`${name(element)} is cut off`);
    }
    return problems;
  });
}

test("the header holds every page and tool at the smallest size and wide, each one press away", async () => {
  const { app, page, dir } = await start();
  try {
    const { version } = await page.evaluate(() => window.launcher.state());
    // Asked for less, the window stops at the smallest size.
    await resize(app, 1, 1);
    await expect
      .poll(() => inner(page))
      .toEqual([MIN_WINDOW.width, MIN_WINDOW.height]);
    // The name hides, the mark stays, the tools are behind More, Add stays.
    await expect(
      page.locator(".brand-icon .brand-mark").filter({ visible: true }),
    ).toHaveCount(1);
    await expect(banner(page).locator("h1")).toHaveCSS("width", "1px");
    await expect(more(page)).toBeVisible();
    await expect(
      banner(page).getByRole("button", { name: "+ Add" }),
    ).toBeVisible();
    for (const tool of TOOLS)
      await expect(
        banner(page).getByRole("button", { name: tool }),
      ).toBeHidden();
    for (const name of ICONS) {
      await expect(icon(page, name)).toBeVisible();
      await expect(icon(page, name)).toHaveAttribute("title", name);
    }
    expect(await fits(page)).toEqual([]);
    await page.screenshot({
      path: `test-results/app-frame-${MIN_WINDOW.width}.png`,
    });
    // The icon bar still opens with its words, and they fit.
    await nav(page).hover();
    await expect(word(page)).toBeVisible();
    for (const element of await nav(page).locator(".icon-word").all())
      await expect(element).toBeVisible();
    expect(
      await nav(page).evaluate((bar) => bar.scrollWidth <= bar.clientWidth),
    ).toBe(true);
    expect(await fits(page)).toEqual([]);
    await page.screenshot({
      path: `test-results/app-frame-${MIN_WINDOW.width}-open-bar.png`,
    });
    await page.mouse.move(MIN_WINDOW.width / 2, MIN_WINDOW.height / 2);

    await resize(app, 1600, 1000);
    await expect.poll(() => inner(page)).toEqual([1600, 1000]);
    await expect(more(page)).toBeHidden();
    await expect(banner(page).locator("h1")).toHaveText("Launchpad");
    await expect(banner(page).locator("h1")).not.toHaveCSS("width", "1px");
    for (const name of ICONS) await expect(icon(page, name)).toBeVisible();
    for (const tool of [...TOOLS, "+ Add"])
      await expect(
        banner(page).getByRole("button", { name: tool }),
      ).toBeVisible();
    await expect(banner(page).getByLabel("Sort cards")).toBeVisible();
    expect(await fits(page)).toEqual([]);
    await page.screenshot({ path: "test-results/app-frame-1600.png" });
    await expect(page.locator(".app-footer")).toContainText(
      "Closing this window keeps Launchpad in the tray",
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

test("the footer stays on one line at the smallest size with the label of a packaged build", async () => {
  const { app, page, dir } = await start();
  try {
    const footer = page.locator(".app-footer");
    const { version } = await page.evaluate(() => window.launcher.state());
    // `electron .` shows the package version alone. A packaged build adds its
    // build day and commit (scripts/build-label.cjs), so that text is set here.
    const label = `Windows · ${version}+2026-12-27-3b878d3`;
    await footer
      .locator("span")
      .last()
      .evaluate((span, text) => (span.textContent = text), label);
    const lines = () =>
      footer.evaluate((bar) => ({
        fits:
          bar.scrollWidth <= bar.clientWidth &&
          bar.scrollHeight <= bar.clientHeight,
        heights: Array.from(bar.children).map(
          (x) => (x as HTMLElement).offsetHeight,
        ),
        label:
          (bar.lastElementChild as HTMLElement).scrollWidth <=
          (bar.lastElementChild as HTMLElement).clientWidth,
      }));
    const wide = await lines();
    expect(wide.fits).toBe(true);
    // A display scale other than 100% leaves the smallest window a few
    // pixels wider than MIN_WINDOW, so this does not wait for the exact size.
    await resize(app, 1, 1);
    await expect
      .poll(async () => (await inner(page))[0])
      .toBeLessThan(MIN_WINDOW.width + 8);
    const small = await lines();
    // One line each, as in the wide window, and the label is whole.
    expect(small.fits).toBe(true);
    expect(small.heights).toEqual(wide.heights);
    expect(small.label).toBe(true);
    await expect(footer).toContainText(label);
    await expect(footer).toContainText("Workspace saved locally");
    await page.screenshot({
      path: `test-results/app-frame-${MIN_WINDOW.width}-footer-label.png`,
    });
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

test("from the smallest width up, nothing in the header is cut off, and the tools are inline or behind More", async () => {
  const { app, page, dir } = await start();
  try {
    for (let width = MIN_WINDOW.width; width <= 1600; width += 40) {
      await resize(app, width, 800);
      await expect.poll(() => inner(page)).toEqual([width, 800]);
      expect(await fits(page), `at ${width}px`).toEqual([]);
      const inline = await banner(page)
        .getByRole("button", { name: "Fit all" })
        .isVisible();
      const behind = await more(page).isVisible();
      expect(inline !== behind, `at ${width}px`).toBe(true);
    }
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("More holds the board tools, and each works from there", async () => {
  const { app, page, dir } = await start();
  try {
    await resize(app, MIN_WINDOW.width, MIN_WINDOW.height);
    await expect
      .poll(() => inner(page))
      .toEqual([MIN_WINDOW.width, MIN_WINDOW.height]);
    const tools = banner(page).locator(".header-tools");
    await more(page).click();
    await expect(tools).toBeVisible();
    for (const tool of TOOLS) {
      const button = tools.getByRole("button", { name: tool });
      await expect(button).toBeVisible();
      const r = (await button.boundingBox())!;
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(MIN_WINDOW.width);
      expect(r.y + r.height).toBeLessThanOrEqual(MIN_WINDOW.height);
    }
    await expect(tools.getByLabel("Sort cards")).toBeVisible();
    await page.screenshot({
      path: `test-results/app-frame-${MIN_WINDOW.width}-more.png`,
    });

    await tools.getByRole("button", { name: "Fold all" }).click();
    await expect(tools).toBeHidden();
    const folds = page.locator(".group-fold");
    await expect(folds).toHaveCount(3);
    for (const button of await folds.all())
      await expect(button).toHaveAttribute("aria-expanded", "false");

    await more(page).click();
    await tools.getByLabel("Sort cards").selectOption("custom");
    await expect(tools).toBeHidden();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.launcher.state())).layout.sort,
      )
      .toBe("custom");

    await more(page).click();
    await tools.getByRole("button", { name: "Open all" }).click();
    await expect(tools).toBeHidden();
    for (const button of await folds.all())
      await expect(button).toHaveAttribute("aria-expanded", "true");
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("the pin keeps the smallest window on top until it is pressed again, says so, and is off after a restart", async () => {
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
    // In the smallest window, where the pin is the last room in the bar.
    await resize(app, 1, 1);
    await expect
      .poll(() => inner(page))
      .toEqual([MIN_WINDOW.width, MIN_WINDOW.height]);
    const pin = icon(page, "Keep on top");
    const r = await box(pin);
    expect(r.x + r.width).toBeLessThanOrEqual(MIN_WINDOW.width);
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
