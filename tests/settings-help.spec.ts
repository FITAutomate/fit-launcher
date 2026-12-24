import {
  test,
  expect,
  _electron as electron,
  type Page,
} from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MIN_WINDOW } from "../src/shared/board-size";

const help = (page: Page, topic: string) =>
  page.getByRole("button", { name: `Help: ${topic}`, exact: true });
const section = (page: Page, title: string) =>
  page.getByRole("button", { name: title, exact: true });
test("Help opens in place beside each setting, even on a closed section, and changes nothing", async ({}, info) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "fit-settings-help-"));
  const alpha = path.join(temp, "Alpha");
  const beta = path.join(temp, "Beta");
  for (const folder of [path.join(alpha, "one"), beta])
    await fs.mkdir(folder, { recursive: true });
  const data = path.join(temp, "data");
  await fs.mkdir(data);
  const file = path.join(data, "workspace.json");
  await fs.writeFile(
    file,
    JSON.stringify({
      schemaVersion: 1,
      setupComplete: true,
      theme: "light",
      roots: [
        { id: "alpha", path: alpha, depth: 2 },
        { id: "beta", path: beta, depth: 2 },
      ],
      launches: [
        { id: "a1", label: "Alpha One", rootId: "alpha", relativePath: "one" },
      ],
    }),
  );

  const app = await electron.launch({ args: [".", "--data-dir", data] });
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Settings", exact: false }).click();
    const dialog = page.locator("dialog");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.locator(".root-row")).toHaveCount(2);
    for (const topic of [
      "Directories to scan",
      "Depth",
      "Tools and registry connection",
      "Local registry",
      "Import PowerShell folder shortcuts",
      "Portable profile import / export",
      "PowerShell integration",
      "Startup and storage",
    ])
      await expect(help(page, topic)).toBeVisible();
    const before = await fs.readFile(file);

    // An unsaved edit that reading Help must not lose.
    const edited = path.join(temp, "Moved");
    const scanRoot = page.locator(".root-row").nth(0).getByLabel("Scan root");
    await scanRoot.fill(edited);

    // The Depth note opens under the whole first row: its Remove stays beside its path.
    const first = page.locator(".root-row").nth(0);
    await help(page, "Depth").click();
    const depthNote = first.locator(".help-note");
    await expect(depthNote).toBeVisible();
    const pathBox = (await scanRoot.boundingBox())!;
    const removeBox = (await first
      .getByRole("button", { name: "Remove", exact: true })
      .boundingBox())!;
    const noteBox = (await depthNote.boundingBox())!;
    expect(removeBox.y).toBeLessThan(pathBox.y + pathBox.height);
    expect(removeBox.y + removeBox.height).toBeGreaterThan(pathBox.y);
    expect(noteBox.y).toBeGreaterThanOrEqual(pathBox.y + pathBox.height);
    await help(page, "Depth").click();
    await expect(depthNote).toBeHidden();

    // Closed section, by mouse: the note shows and the section stays closed.
    const local = section(page, "Local registry");
    await expect(local).toHaveAttribute("aria-expanded", "false");
    const localNote = page.getByText(
      "Your own list of which app should use which port.",
    );
    await expect(localNote).toBeHidden();
    await help(page, "Local registry").click();
    await expect(localNote).toBeVisible();
    await expect(help(page, "Local registry")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(local).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByLabel("Local registry YAML")).toBeHidden();
    await help(page, "Local registry").click();
    await expect(localNote).toBeHidden();
    await expect(local).toHaveAttribute("aria-expanded", "false");

    // Closed section, by keyboard: Enter opens, Space closes, nothing submits.
    const startup = section(page, "Startup and storage");
    const startupNote = page.getByText(
      "Start with Windows opens Launchpad when you sign in.",
    );
    await help(page, "Startup and storage").focus();
    await page.keyboard.press("Enter");
    await expect(startupNote).toBeVisible();
    await expect(help(page, "Startup and storage")).toBeFocused();
    await page.keyboard.press("Space");
    await expect(startupNote).toBeHidden();
    await expect(startup).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("data-dir")).toBeHidden();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    // A field's Help sits outside its label, so it does not focus the input.
    await section(page, "Tools and registry connection").click();
    await help(page, "Connected registry").click();
    await expect(
      page.getByText("Launchpad reads it and never changes it."),
    ).toBeVisible();
    await expect(
      page.getByLabel("Connected registry", { exact: true }),
    ).not.toBeFocused();
    await expect(
      page.getByLabel("Connected registry", { exact: true }),
    ).toHaveValue("");

    await expect(scanRoot).toHaveValue(edited);
    expect((await fs.readFile(file)).equals(before)).toBe(true);

    // The smallest window: the note wraps inside the dialog.
    await app.evaluate(
      ({ BrowserWindow }, [w, h]) =>
        BrowserWindow.getAllWindows()[0].setContentSize(w, h),
      [MIN_WINDOW.width, MIN_WINDOW.height],
    );
    await expect
      .poll(() => page.evaluate(() => window.innerWidth))
      .toBeLessThanOrEqual(MIN_WINDOW.width);
    await help(page, "Portable profile import / export").click();
    const portableNote = page.getByText(
      "Export saves your directories, cards, layout and port list in one file.",
    );
    await expect(portableNote).toBeVisible();
    const box = (await portableNote.boundingBox())!;
    const frame = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(frame.x);
    expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(
      true,
    );
    await portableNote.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("settings-help-light.png") });
  } finally {
    await app.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});
