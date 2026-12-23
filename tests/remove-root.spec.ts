import {
  test,
  expect,
  _electron as electron,
  type Page,
} from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const jump = "Removing the cards also removes their PowerShell jump commands.";

test("removing a scan directory with cards asks to keep, remove or cancel, and each saved choice survives a restart", async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "fit-remove-root-"));
  const alpha = path.join(temp, "Alpha");
  const beta = path.join(temp, "Beta");
  const empty = path.join(temp, "Empty");
  const inner = path.join(alpha, "Inner");
  for (const folder of [
    path.join(alpha, "one"),
    path.join(alpha, "two"),
    path.join(inner, "x"),
    path.join(beta, "one"),
    empty,
    path.join(temp, "Outside"),
  ])
    await fs.mkdir(folder, { recursive: true });
  const data = path.join(temp, "data");
  await fs.mkdir(data);
  const file = path.join(data, "workspace.json");
  await fs.writeFile(
    file,
    JSON.stringify({
      schemaVersion: 1,
      setupComplete: true,
      shellIntegration: true,
      roots: [
        { id: "alpha", path: alpha, depth: 2 },
        { id: "beta", path: beta, depth: 2 },
        { id: "empty", path: empty, depth: 2 },
        { id: "inner", path: inner, depth: 2 },
      ],
      launches: [
        {
          id: "a1",
          label: "Alpha One",
          shellName: "alpha-one",
          rootId: "alpha",
          relativePath: "one",
        },
        // Upper case on purpose: Windows folders match without case.
        {
          id: "a2",
          label: "Alpha Two",
          absolutePath: path.join(temp, "ALPHA", "two"),
        },
        { id: "i1", label: "Inner X", absolutePath: path.join(inner, "x") },
        {
          id: "b1",
          label: "Beta One",
          shellName: "beta-one",
          rootId: "beta",
          relativePath: "one",
        },
        {
          id: "o1",
          label: "Outside",
          absolutePath: path.join(temp, "Outside"),
        },
      ],
    }),
  );
  const all = ["Alpha One", "Alpha Two", "Inner X", "Beta One", "Outside"];
  const launch = () => electron.launch({ args: [".", "--data-dir", data] });
  const settings = async (page: Page) => {
    await page.getByRole("button", { name: "Settings", exact: false }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  };
  const row = (page: Page, i: number) => page.locator(".root-row").nth(i);
  const remove = (page: Page, i: number) =>
    row(page, i).getByRole("button", { name: "Remove", exact: true });
  // The question opens over Settings, as a dialog nested in its dialog.
  const question = (page: Page) => page.locator("dialog dialog");
  const answer = (page: Page, name: string) =>
    question(page).getByRole("button", { name, exact: true });
  const cards = (page: Page) => page.locator(".repo-card strong");

  let app = await launch();
  try {
    let page = await app.firstWindow();
    await expect(cards(page)).toHaveText(all);
    const before = await fs.readFile(file);
    await settings(page);
    const roots = page.locator(".root-row");
    await expect(roots).toHaveCount(4);

    // A directory with no cards goes with no question.
    await remove(page, 2).click();
    await expect(roots).toHaveCount(3);
    await expect(question(page)).toHaveCount(0);

    // Cancel, by Esc and by the button, changes nothing and keeps Settings open.
    for (const how of ["Escape", "Cancel"]) {
      await remove(page, 0).click();
      await expect(question(page)).toBeVisible();
      await expect(question(page)).toContainText("Remove this directory?");
      await expect(question(page)).toContainText(alpha);
      await expect(question(page)).toContainText("has 2 cards on Launch.");
      await expect(question(page)).toContainText(
        "Folders and files on disk are not touched.",
      );
      await expect(question(page)).toContainText(jump);
      if (how === "Escape") await page.keyboard.press("Escape");
      else await answer(page, "Cancel").click();
      await expect(question(page)).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: "Settings" }),
      ).toBeVisible();
      await expect(roots).toHaveCount(3);
      await expect(row(page, 0).getByLabel("Scan root")).toHaveValue(alpha);
    }

    // Answered with the keyboard: the question takes focus, Tab reaches Keep cards.
    await remove(page, 0).focus();
    await page.keyboard.press("Enter");
    await expect(answer(page, "Close dialog")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(answer(page, "Cancel")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(answer(page, "Keep cards")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(question(page)).toHaveCount(0);
    await expect(roots).toHaveCount(2);

    // Closing Settings without saving stores nothing.
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.locator("dialog")).toHaveCount(0);
    expect((await fs.readFile(file)).equals(before)).toBe(true);
    await expect(cards(page)).toHaveText(all);

    // Keep, then save: the same cards open the same folders.
    await settings(page);
    await remove(page, 0).click();
    await answer(page, "Keep cards").click();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.locator("dialog")).toHaveCount(0);
    await expect(cards(page)).toHaveText(all);
    const kept = JSON.parse(await fs.readFile(file, "utf8"));
    expect(kept.roots.map((r: { id: string }) => r.id)).toEqual([
      "beta",
      "empty",
      "inner",
    ]);
    expect(kept.launches[0]).toMatchObject({
      id: "a1",
      absolutePath: path.join(alpha, "one"),
    });
    expect(kept.launches[0].rootId).toBeUndefined();
    expect(
      (await fs.readdir(path.join(data, "backups"))).some((name) =>
        /^workspace\.json\..*\.bak$/.test(name),
      ),
    ).toBe(true);
    await app.close();

    app = await launch();
    page = await app.firstWindow();
    await expect(cards(page)).toHaveText(all);

    // Remove cards too, then save: only that directory's card goes.
    await settings(page);
    await expect(row(page, 0).getByLabel("Scan root")).toHaveValue(beta);
    await remove(page, 0).click();
    await expect(question(page)).toContainText(beta);
    await expect(question(page)).toContainText("has 1 card on Launch.");
    await expect(question(page)).toContainText(jump);
    await answer(page, "Remove cards too").click();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.locator("dialog")).toHaveCount(0);
    const rest = all.filter((label) => label !== "Beta One");
    await expect(cards(page)).toHaveText(rest);
    const shell = await fs.readFile(
      path.join(data, "integrations", "shortcuts.ps1"),
      "utf8",
    );
    expect(shell).toContain("alpha-one");
    expect(shell).not.toContain("beta-one");
    await app.close();

    app = await launch();
    page = await app.firstWindow();
    await expect(cards(page)).toHaveText(rest);

    // A directory whose card has no jump command says nothing of one.
    await settings(page);
    await expect(row(page, 1).getByLabel("Scan root")).toHaveValue(inner);
    await remove(page, 1).click();
    await expect(question(page)).toContainText("has 1 card on Launch.");
    await expect(question(page)).not.toContainText("jump commands");
    await answer(page, "Cancel").click();
    await expect(page.locator(".root-row")).toHaveCount(2);
  } finally {
    await app.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test("a card or a new directory that reaches a scan directory by another path counts as the same folder", async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "fit-remove-link-"));
  const real = path.join(temp, "Real");
  const alias = path.join(temp, "Alias");
  await fs.mkdir(path.join(real, "projects", "invoices"), { recursive: true });
  await fs.mkdir(path.join(temp, "Outside"));
  // A junction on Windows, a symbolic link elsewhere.
  await fs.symlink(real, alias, "junction");
  const data = path.join(temp, "data");
  await fs.mkdir(data);
  const file = path.join(data, "workspace.json");
  const workspace = JSON.stringify({
    schemaVersion: 1,
    setupComplete: true,
    roots: [{ id: "p", path: path.join(alias, "projects"), depth: 2 }],
    launches: [
      {
        id: "inv",
        label: "Invoices",
        absolutePath: path.join(real, "projects", "invoices"),
      },
      { id: "out", label: "Outside", absolutePath: path.join(temp, "Outside") },
    ],
  });
  await fs.writeFile(file, workspace);
  const launch = () => electron.launch({ args: [".", "--data-dir", data] });
  const settings = async (page: Page) => {
    await page.getByRole("button", { name: "Settings", exact: false }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  };
  const question = (page: Page) => page.locator("dialog dialog");
  const cards = (page: Page) => page.locator(".repo-card strong");

  let app = await launch();
  try {
    let page = await app.firstWindow();
    await expect(cards(page)).toHaveText(["Invoices", "Outside"]);

    // The same folder under its other name is refused, and the person is told.
    await app.evaluate(
      ({ dialog }, value) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [value],
        });
      },
      path.join(real, "projects"),
    );
    await settings(page);
    // Launch has its own Add directory and alerts: use the Settings dialog's.
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Add directory" }).click();
    const alert = dialog.getByRole("alert");
    await expect(alert).toContainText("is already a directory to scan, as");
    await expect(alert).toContainText(path.join(alias, "projects"));
    await expect(page.locator(".root-row")).toHaveCount(1);

    // The card under the real path is the directory's card, and goes with it.
    await page
      .locator(".root-row")
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    await expect(question(page)).toContainText("has 1 card on Launch.");
    await question(page)
      .getByRole("button", { name: "Remove cards too", exact: true })
      .click();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.locator("dialog")).toHaveCount(0);
    await expect(cards(page)).toHaveText(["Outside"]);
    const saved = JSON.parse(await fs.readFile(file, "utf8"));
    expect(saved.roots).toEqual([]);
    expect(saved.launches.map((l: { id: string }) => l.id)).toEqual(["out"]);
    await app.close();

    // Restarted, the removal holds.
    app = await launch();
    page = await app.firstWindow();
    await expect(cards(page)).toHaveText(["Outside"]);
  } finally {
    await app.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});
