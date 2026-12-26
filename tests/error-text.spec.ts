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

test("a duplicate port in the Ports editor shows the launcher's message without the Error prefix", async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "fit-error-text-"));
  const data = path.join(temp, "data");
  await fs.mkdir(data);
  await fs.writeFile(
    path.join(data, "workspace.json"),
    JSON.stringify({ schemaVersion: 1, setupComplete: true }),
  );
  await fs.writeFile(
    path.join(data, "registry.yaml"),
    "schemaVersion: 1\nassignments:\n  - { repo: fixture-app, default_port: 47631 }\n",
  );
  const app = await electron.launch({ args: [".", "--data-dir", data] });
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Ports", exact: true }).click();
    await page
      .getByRole("button", { name: "Add assignment", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("App name").fill("fixture-other");
    await dialog.getByLabel("Expected port").fill("47631");
    await dialog.getByRole("button", { name: "Save assignment" }).click();
    const alert = dialog.getByRole("alert");
    await expect(alert).toHaveText(
      "That local port already has an assignment. Edit it instead.",
    );
    await expect(alert).not.toContainText("Error:");
  } finally {
    await app.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});
