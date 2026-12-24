import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * A fictional profile connected to a registry with two ranges, two good
 * assignments and one entry with no default_port (it names its port under
 * another key) for a repo that also has an entry that shows. The helper
 * folder, when given, replaces the scan.
 */
async function start(scan?: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-registry-")),
    data = path.join(dir, "data"),
    yaml = path.join(dir, "fixture-ports.yaml");
  await fs.mkdir(data);
  await fs.writeFile(
    yaml,
    [
      "ranges:",
      "  fixture_web: { start: 47600, end: 47609 }",
      "  fixture_tools: { start: 47610, end: 47629 }",
      "assignments:",
      "  - { repo: fixture-web, surface: app, default_port: 47601, path: '' }",
      "  - { repo: fixture-web, surface: docs, preview_port: 47712 }",
      "  - { repo: fixture-tools, default_port: 47611, path: '' }",
      "",
    ].join("\n"),
  );
  await fs.writeFile(
    path.join(data, "workspace.json"),
    JSON.stringify({
      schemaVersion: 1,
      setupComplete: true,
      externalRegistry: yaml,
    }),
  );
  let cwd = process.cwd();
  if (scan) {
    // In development the app reads its Windows helpers from <cwd>/resources.
    cwd = path.join(dir, "helpers");
    await fs.mkdir(path.join(cwd, "resources", "windows"), { recursive: true });
    await fs.writeFile(
      path.join(cwd, "resources", "windows", "snapshot.ps1"),
      scan,
    );
  }
  const app = await electron.launch({
    args: [path.resolve("."), "--data-dir", data],
    cwd,
  });
  const close = async () => {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  };
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Ports", exact: true }).click();
    return { page, close };
  } catch (e) {
    await close();
    throw e;
  }
}
const raw = /Invalid input|expected number|"path"/;

test("one connected entry that cannot be read is named and every other range and assignment shows", async () => {
  const { page, close } = await start();
  try {
    await expect(page.locator(".ports-summary")).toHaveText(
      /^\d+ live · \d+ to look at$/,
      { timeout: 30000 },
    );
    for (const name of ["Fixture web", "Fixture tools"])
      await expect(
        page.getByRole("region", { name, exact: true }),
      ).toBeVisible();
    for (const repo of ["fixture-web", "fixture-tools"])
      await expect(
        page.locator(".assignment strong", { hasText: repo }),
      ).toBeVisible();
    // fixture-web shows once (its app surface); the warning names its docs surface.
    await expect(
      page.locator(".assignment strong", { hasText: "fixture-web" }),
    ).toHaveCount(1);
    await expect(page.locator(".warning")).toHaveText(
      '"fixture-web" (docs surface) in fixture-ports.yaml is not shown: it has no default_port.',
    );
    await expect(page.getByText(raw)).toHaveCount(0);
  } finally {
    await close();
  }
});

test("while Windows is read and after the read fails, the page says so and shows the registry with no state", async () => {
  const { page, close } = await start(
    "Start-Sleep -Seconds 12; throw 'fixture scan failure'",
  );
  try {
    const summary = page.locator(".ports-summary"),
      web = page.getByRole("region", { name: "Fixture web", exact: true }),
      tools = page.getByRole("region", { name: "Fixture tools", exact: true });
    const registryOnly = async () => {
      await expect(web.locator(".ports-range-counts")).toHaveText("1 known");
      await expect(tools.locator(".ports-range-counts")).toHaveText("1 known");
      await expect(
        web.getByRole("button", { name: "Port 47601 · fixture-web" }),
      ).toHaveClass(/registry-only/);
      for (const repo of ["fixture-web", "fixture-tools"])
        await expect(
          page.locator(".assignment strong", { hasText: repo }),
        ).toBeVisible();
      await expect(page.locator(".assignment .badge")).toHaveCount(0);
      await expect(page.locator(".port-state")).toHaveCount(0);
      await expect(page.locator(".listener-section")).toHaveCount(0);
      await expect(page.locator(".ports-page")).not.toContainText(
        /\d live|free|to look at|No listener|Updated /,
      );
      await expect(page.getByText(raw)).toHaveCount(0);
    };
    await expect(summary).toHaveText("Reading Windows…");
    await registryOnly();

    await expect(summary).toHaveText(
      "Launchpad could not read the ports in use from Windows. The registry shows without live state. Details are in the app log.",
      { timeout: 40000 },
    );
    await expect(summary).toHaveAttribute("role", "status");
    await expect(page.getByText("fixture scan failure")).toHaveCount(0);
    await registryOnly();
  } finally {
    await close();
  }
});
