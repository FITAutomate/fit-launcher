// Electron test: needs Windows and runs only in the "Windows checks" workflow.
// It makes docs/launchpad.png, the picture in README.md. The workflow keeps
// test-results/launchpad.png as the "launchpad-picture" artifact; copy it to
// docs/launchpad.png when the app changes how it looks.
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// Fictional projects in fictional folders. The folders are not in a temp
// folder or below an account folder, because a full card shows its path.
const ROOT = path.join(process.env.SystemDrive ?? "C:", "\\", "Launchpad demo");
const CARDS = [
  { label: "Garden planner", group: "Home" },
  { label: "Recipe box", group: "Home" },
  { label: "Family photos", group: "Home" },
  { label: "Club website", group: "Volunteering" },
  { label: "Newsletter", group: "Volunteering" },
  { label: "Course notes", group: "Learning" },
  { label: "Reading list", group: "Learning" },
  { label: "Old budget", group: "Archive" },
  { label: "Tax 2025", group: "Archive" },
];

test("the README picture shows fictional cards at fictional paths", async () => {
  const taken = await fs.stat(ROOT).then(
    () => true,
    () => false,
  );
  // It may be someone's real folder on a workstation: never touch it.
  expect(taken, `${ROOT} exists already; this test needs it absent`).toBe(
    false,
  );
  const data = await fs.mkdtemp(path.join(os.tmpdir(), "fit-docs-picture-"));
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined;
  try {
    const launches = [];
    for (const [i, card] of CARDS.entries()) {
      const folder = path.join(ROOT, card.group, card.label);
      await fs.mkdir(folder, { recursive: true });
      launches.push({ id: `demo-${i}`, ...card, absolutePath: folder });
    }
    await fs.writeFile(
      path.join(data, "workspace.json"),
      JSON.stringify({
        schemaVersion: 1,
        setupComplete: true,
        theme: "light",
        shellIntegration: false,
        launches,
      }),
    );
    await fs.writeFile(
      path.join(data, "layout.json"),
      JSON.stringify({
        schemaVersion: 1,
        foldedGroups: ["Archive"],
        groupColors: {
          Home: "blue",
          Volunteering: "green",
          Learning: "amber",
          Archive: "purple",
        },
      }),
    );
    app = await electron.launch({
      args: [".", "--data-dir", data],
      colorScheme: null,
    });
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(1280, 800),
    );
    await expect(page.locator(".repo-card").first()).toBeVisible();
    await expect(page.locator(".repo-card")).toHaveCount(7);

    await expect(page.getByText("Folder missing")).toHaveCount(0);
    await expect(page.locator(".missing-repair")).toHaveCount(0);
    await expect(page.locator(".warning.banner")).toHaveCount(0);
    const paths = await page.locator(".card-path").allTextContents();
    expect(paths).toHaveLength(7);
    for (const shown of paths) expect(shown.startsWith(ROOT)).toBe(true);
    const text = await page.evaluate(() => document.body.innerText);
    const user = os.userInfo().username;
    if (user.length > 2) expect(text).not.toContain(user);
    expect(text).not.toContain(os.tmpdir());
    expect(text).not.toContain(data);

    // The footer names the version; the picture names none, like the README.
    const footer = await page.locator("footer.app-footer").boundingBox();
    const width = await page.evaluate(() => window.innerWidth);
    await page.screenshot({
      path: "test-results/launchpad.png",
      clip: { x: 0, y: 0, width, height: footer!.y },
    });
  } finally {
    await app?.close();
    await fs.rm(data, { recursive: true, force: true });
    await fs.rm(ROOT, { recursive: true, force: true });
  }
});
