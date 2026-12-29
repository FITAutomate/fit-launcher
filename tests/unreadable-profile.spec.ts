// Electron test: needs Windows and runs only in the "Windows checks" workflow.
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("a workspace.json that cannot be read is copied, and the banner stays true after the welcome screen saves", async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "fit-unreadable-"));
  const data = path.join(temp, "data");
  await fs.mkdir(data);
  await fs.writeFile(path.join(data, "workspace.json"), "not-json");
  const app = await electron.launch({ args: [".", "--data-dir", data] });
  try {
    const page = await app.firstWindow();
    const welcome = page.getByRole("heading", { name: "Welcome to Launchpad" });
    await expect(welcome).toBeVisible();
    const kept = await fs.readdir(path.join(data, "backups"));
    expect(kept).toHaveLength(1);
    const copy = path.join(data, "backups", kept[0]);
    expect(await fs.readFile(copy, "utf8")).toBe("not-json");
    const banner = page.locator(".warning.banner");
    const message =
      "Launchpad could not read workspace.json, so it started with a new one. " +
      `A copy of the file it could not read is kept at ${copy}.`;
    await expect(banner).toHaveText(message);
    await page.getByRole("button", { name: "Open my workspace" }).click();
    await expect(welcome).toBeHidden();
    await expect
      .poll(async () =>
        page.evaluate(
          async () => (await window.launcher.state()).workspace.setupComplete,
        ),
      )
      .toBe(true);
    await expect(banner).toHaveText(message);
    expect(await fs.readFile(copy, "utf8")).toBe("not-json");
    const saved = JSON.parse(
      await fs.readFile(path.join(data, "workspace.json"), "utf8"),
    );
    expect(saved.setupComplete).toBe(true);
  } finally {
    await app.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});
