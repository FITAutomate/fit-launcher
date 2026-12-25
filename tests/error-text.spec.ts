// Electron test: needs Windows and runs only in the "Windows checks" workflow.
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("a failed card action shows the launcher's message without the IPC wrapper", async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "fit-error-text-"));
  const project = path.join(temp, "Projects", "Sample Project");
  await fs.mkdir(project, { recursive: true });
  const data = path.join(temp, "data");
  await fs.mkdir(data);
  await fs.writeFile(
    path.join(data, "workspace.json"),
    JSON.stringify({
      schemaVersion: 1,
      setupComplete: true,
      roots: [{ id: "projects", path: path.dirname(project), depth: 4 }],
      launches: [{ id: "sample", label: "Sample", absolutePath: project }],
      editor: "editor.cmd",
    }),
  );
  const app = await electron.launch({ args: [".", "--data-dir", data] });
  try {
    const page = await app.firstWindow();
    await page
      .locator(".repo-card")
      .getByRole("button", { name: "Editor", exact: true })
      .click();
    const toast = page.locator(".toast.error span");
    await expect(toast).toHaveText(
      "Choose an editor .exe, not a command script.",
    );
    await expect(toast).not.toContainText("Error invoking remote method");
  } finally {
    await app.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});
