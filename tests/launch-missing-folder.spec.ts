// Electron test: needs Windows and runs only in the "Windows checks" workflow.
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("a card action on a missing folder asks to repair the shortcut", async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "fit-missing-folder-"));
  const projects = path.join(temp, "Projects");
  await fs.mkdir(projects);
  const data = path.join(temp, "data");
  await fs.mkdir(data);
  await fs.writeFile(
    path.join(data, "workspace.json"),
    JSON.stringify({
      schemaVersion: 1,
      setupComplete: true,
      roots: [{ id: "projects", path: projects, depth: 4 }],
      launches: [
        {
          id: "gone",
          label: "Gone",
          absolutePath: path.join(projects, "Gone Project"),
        },
      ],
    }),
  );
  const app = await electron.launch({ args: [".", "--data-dir", data] });
  try {
    const page = await app.firstWindow();
    await page
      .locator(".repo-card")
      .getByRole("button", { name: "Explorer", exact: true })
      .click();
    const toast = page.locator(".toast.error span");
    await expect(toast).toHaveText(
      "Repair this shortcut: its folder is missing.",
    );
    await expect(toast).not.toContainText("ENOENT");
  } finally {
    await app.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});
