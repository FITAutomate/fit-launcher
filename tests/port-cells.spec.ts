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
import { spawn, type ChildProcess } from "node:child_process";
import { MIN_WINDOW } from "../src/shared/board-size";

const base = 47210,
  far = 47530;
async function listener(port: number) {
  const child = spawn(
    process.execPath,
    [
      "-e",
      `require('net').createServer().listen(${port},'127.0.0.1',()=>process.stdout.write('ready'));setInterval(()=>{},1000);`,
    ],
    { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  await new Promise<void>((resolve, reject) => {
    child.stdout!.once("data", () => resolve());
    child.once("error", reject);
    child.once("exit", (code) => reject(Error("Listener exited " + code)));
  });
  return child;
}
async function end(child: ChildProcess) {
  if (child.exitCode === null && child.signalCode === null) {
    child.kill();
    await new Promise<void>((resolve) => child.once("exit", () => resolve()));
  }
}

/**
 * A fictional profile with a local range of ten ports (a listening app, a
 * stopped one, a reserved one, a dead path and an unassigned listener) and a
 * connected registry with a quiet range of 150 ports and one app past its
 * 120th port.
 */
async function start() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-cells-")),
    folder = path.join(dir, "fixture-app"),
    yaml = path.join(dir, "fixture-ports.yaml");
  await fs.mkdir(folder);
  await fs.mkdir(path.join(dir, "data"));
  await fs.writeFile(
    yaml,
    [
      "ranges:",
      "  quiet_tools:",
      `    start: ${far - 130}`,
      `    end: ${far + 19}`,
      "assignments:",
      "  - repo: fixture-far",
      `    default_port: ${far}`,
      "    status: active",
      '    path: ""',
      "",
    ].join("\n"),
  );
  await fs.writeFile(
    path.join(dir, "data", "workspace.json"),
    JSON.stringify({
      schemaVersion: 1,
      setupComplete: true,
      externalRegistry: yaml,
    }),
  );
  const children: ChildProcess[] = [];
  const app = await electron.launch({
    args: [".", "--data-dir", path.join(dir, "data")],
    colorScheme: null,
  });
  const close = async () => {
    for (const child of children) await end(child);
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  };
  try {
    children.push(await listener(base), await listener(base + 4));
    const page = await app.firstWindow();
    await page.evaluate(
      async ({ base, folder, missing }) => {
        const row = (
          repo: string,
          default_port: number,
          path: string,
          status = "active",
        ) => ({
          repo,
          path,
          framework: "",
          default_port,
          status,
          source: "",
          note: "",
        });
        const s = await window.launcher.state();
        await window.launcher.registry(
          {
            ...s.registry,
            ranges: {
              fixture: { start: base, end: base + 9, note: "Fixture web apps" },
            },
            assignments: [
              row("fixture-listening", base, folder),
              row("fixture-down", base + 1, folder),
              row("fixture-reserved", base + 2, "", "reserved"),
              row("fixture-dead", base + 3, missing),
              row("fixture-outside", base + 20, ""),
            ],
          },
          s.revision,
        );
      },
      { base, folder, missing: path.join(dir, "missing-app") },
    );
    await page.getByRole("button", { name: "Ports", exact: true }).click();
    return { app, page, dir, yaml, children, close };
  } catch (e) {
    await close();
    throw e;
  }
}
const resize = (app: ElectronApplication, width: number, height: number) =>
  app.evaluate(
    ({ BrowserWindow }, [w, h]) =>
      BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height],
  );
const inner = (page: Page) =>
  page.evaluate(() => [window.innerWidth, window.innerHeight]);
const region = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });
const head = (range: Locator) => range.locator(".ports-range-head button");
const group = (range: Locator, name: string) =>
  range.getByRole("group", { name, exact: true });
const port = (scope: Locator, port: number) =>
  scope.getByRole("button", { name: new RegExp(`^Port ${port} · `) });

test("a range folds to its live ports, opens to every port, and names itself for a person", async () => {
  const { app, page, dir, yaml, children, close } = await start();
  try {
    await resize(app, 1400, 900);
    await expect(page.locator(".ports-summary")).toHaveText(
      "1 live · 2 to look at",
      { timeout: 30000 },
    );

    // The legend is closed at the start and the button shows and hides it.
    const legendButton = page.getByRole("button", { name: "Legend" }),
      legend = page.getByRole("list", { name: "Port states" });
    await expect(legendButton).toHaveAttribute("aria-expanded", "false");
    await expect(legend).toHaveCount(0);
    await legendButton.click();
    for (const label of [
      "Dead path",
      "Wrong process",
      "Listening",
      "Reserved, down",
      "Assigned, down",
      "In use, unregistered",
      "Windows service",
      "Free",
    ])
      await expect(legend.getByText(label, { exact: true })).toBeVisible();
    await legendButton.click();
    await expect(legend).toHaveCount(0);

    // A folded range: named by its note, its registry, its span and counts,
    // and only its live and notable ports.
    const local = region(page, "Fixture web apps");
    await expect(head(local)).toHaveAttribute("aria-expanded", "false");
    await expect(local.locator(".ports-range-counts")).toHaveText(
      "4 known · 1 live · 5 free",
    );
    await expect(local.locator(".ports-range-registry")).toHaveText(
      "Local registry",
    );
    await expect(local.locator(".ports-range-span")).toHaveText(
      `${base}–${base + 9}`,
    );
    const folded = group(local, "Live and notable ports");
    await expect(folded.getByRole("button")).toHaveCount(3);
    await expect(folded.getByRole("button").nth(0)).toHaveAccessibleName(
      new RegExp(
        `^Port ${base} · fixture-listening · Listening · .* PID ${children[0].pid}$`,
      ),
    );
    await expect(folded.getByRole("button").nth(0)).toHaveClass(/listening/);
    await expect(folded.getByRole("button").nth(0)).toContainText(
      "fixture-listening",
    );
    await expect(folded.getByRole("button").nth(1)).toHaveAccessibleName(
      `Port ${base + 3} · fixture-dead · Dead path`,
    );
    await expect(folded.getByRole("button").nth(2)).toHaveAccessibleName(
      `Port ${base + 4} · Unassigned · In use, unregistered`,
    );
    await expect(folded.getByRole("button").nth(2)).toContainText(
      "In use, unregistered",
    );
    await expect(group(local, "All ports")).toHaveCount(0);

    // Open: every port in use as a chip (range size minus free), then the tray.
    await head(local).click();
    await expect(head(local)).toHaveAttribute("aria-expanded", "true");
    const inUse = group(local, "Ports in use").getByRole("button");
    await expect(inUse).toHaveCount(10 - 5);
    for (const [i, p] of [
      base,
      base + 3,
      base + 4,
      base + 1,
      base + 2,
    ].entries())
      await expect(inUse.nth(i)).toHaveAccessibleName(
        new RegExp(`^Port ${p} · `),
      );
    await expect(inUse.nth(3)).toHaveClass(/assigned-down/);
    await expect(inUse.nth(4)).toHaveClass(/reserved-down/);
    const localTray = group(local, "All ports");
    await expect(localTray.getByRole("button")).toHaveCount(10);
    for (let p = base + 5; p <= base + 9; p++)
      await expect(port(localTray, p)).toHaveClass(/free/);

    // A connected range: named by its key, shown by file name, never its path.
    const quiet = region(page, "Quiet tools");
    const registry = quiet.locator(".ports-range-registry");
    await expect(registry).toHaveText("fixture-ports.yaml");
    await expect(registry).toHaveAttribute("title", yaml);
    expect(await head(quiet).textContent()).not.toContain(dir);
    await expect(quiet.locator(".ports-range-counts")).toHaveText(
      "1 known · 0 live · 149 free",
    );
    await expect(quiet.locator(".ports-quiet")).toHaveText(
      "No port is live. Open the range to see all 150 ports.",
    );

    // The keyboard opens it; the port past the 120th is in the tray and as a chip.
    await head(quiet).focus();
    await page.keyboard.press("Enter");
    await expect(head(quiet)).toHaveAttribute("aria-expanded", "true");
    const quietTray = group(quiet, "All ports"),
      quietChip = port(group(quiet, "Ports in use"), far);
    await expect(quietTray.getByRole("button")).toHaveCount(150);
    await expect(quietChip).toBeVisible();
    await port(quietTray, far).click();
    await expect(
      page.getByRole("heading", { name: `Port ${far}`, exact: true }),
    ).toBeVisible();
    await expect(port(quietTray, far)).toHaveAttribute("aria-pressed", "true");
    await expect(quietChip).toHaveAttribute("aria-pressed", "true");
    await head(quiet).focus();
    await page.keyboard.press(" ");
    await expect(head(quiet)).toHaveAttribute("aria-expanded", "false");

    // A chip selects its port too.
    await port(group(local, "Ports in use"), base).click();
    await expect(
      page.getByRole("heading", { name: `Port ${base}`, exact: true }),
    ).toBeVisible();
    await expect(port(group(local, "Ports in use"), base)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(port(localTray, base)).toHaveAttribute("aria-pressed", "true");

    const outside = region(page, "Outside declared ranges");
    await expect(outside.getByRole("button")).toHaveCount(1);
    await expect(port(outside, base + 20)).toHaveClass(/assigned-down/);
    await expect(port(outside, base + 20)).toContainText("fixture-outside");
    await page.screenshot({ path: "test-results/port-ranges.png" });
  } finally {
    await close();
  }
});

/** Each visible child of each range header lies inside it, and none overlap. */
function headerProblems(page: Page) {
  return page.evaluate(() => {
    const problems: string[] = [];
    for (const button of Array.from(
      document.querySelectorAll<HTMLElement>(".ports-range-head button"),
    )) {
      const outer = button.getBoundingClientRect();
      const boxes = Array.from(button.children)
        .map((x) => [x.className, x.getBoundingClientRect()] as const)
        .filter(([, r]) => r.width > 0 && r.height > 0);
      for (const [name, r] of boxes)
        if (
          r.left < outer.left - 0.5 ||
          r.right > outer.right + 0.5 ||
          r.top < outer.top - 0.5 ||
          r.bottom > outer.bottom + 0.5
        )
          problems.push(`${name} leaves its header`);
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const [a, ra] = boxes[i],
            [b, rb] = boxes[j];
          if (
            ra.left < rb.right - 0.5 &&
            rb.left < ra.right - 0.5 &&
            ra.top < rb.bottom - 0.5 &&
            rb.top < ra.bottom - 0.5
          )
            problems.push(`${a} overlaps ${b}`);
        }
    }
    for (const section of Array.from(
      document.querySelectorAll<HTMLElement>(".ports-range"),
    )) {
      const outer = section.getBoundingClientRect();
      for (const x of Array.from(
        section.querySelectorAll(".ports-chip, .ports-cell"),
      )) {
        const r = x.getBoundingClientRect();
        if (r.left < outer.left - 0.5 || r.right > outer.right + 0.5)
          problems.push(`${x.getAttribute("aria-label")} leaves its range`);
      }
    }
    for (const x of [
      document.querySelector(".content")!,
      document.documentElement,
    ])
      if (x.scrollWidth > x.clientWidth)
        problems.push(`${x.className || x.tagName} scrolls sideways`);
    return problems;
  });
}

test("the ranges fit the smallest and a wide window, in light and in dark", async () => {
  const { app, page, close } = await start();
  try {
    const local = region(page, "Fixture web apps"),
      quiet = region(page, "Quiet tools");
    await expect(local.locator(".ports-range-counts")).toHaveText(
      "4 known · 1 live · 5 free",
      { timeout: 30000 },
    );
    await head(local).click();
    await head(quiet).click();
    await expect(group(quiet, "All ports").getByRole("button")).toHaveCount(
      150,
    );
    for (const theme of ["light", "dark"] as const) {
      await app.evaluate(({ nativeTheme }, theme) => {
        nativeTheme.themeSource = theme;
      }, theme);
      await expect
        .poll(() =>
          page.evaluate(
            () => matchMedia("(prefers-color-scheme: dark)").matches,
          ),
        )
        .toBe(theme === "dark");
      for (const [width, height] of [
        [MIN_WINDOW.width, MIN_WINDOW.height],
        [1400, 900],
      ]) {
        const narrow = width === MIN_WINDOW.width;
        await resize(app, narrow ? 1 : width, narrow ? 1 : height);
        await expect.poll(() => inner(page)).toEqual([width, height]);
        await expect.poll(() => headerProblems(page)).toEqual([]);
        for (const name of ["Legend", "Refresh"]) {
          const button = page.getByRole("button", { name, exact: true });
          await button.scrollIntoViewIfNeeded();
          await expect(button).toBeInViewport();
          const box = (await button.boundingBox())!;
          expect(box.x + box.width).toBeLessThanOrEqual(width);
        }
        if (narrow)
          await expect(local.locator(".ports-range-registry")).toBeHidden();
        else await expect(local.locator(".ports-range-registry")).toBeVisible();
        await page.screenshot({
          path: `test-results/port-ranges-${width}-${theme}.png`,
        });
      }
    }
  } finally {
    await close();
  }
});
