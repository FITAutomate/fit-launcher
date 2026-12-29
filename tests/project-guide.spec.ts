import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { MIN_WINDOW } from "../src/shared/board-size";

// Real Git with local test repositories. An isolated Git configuration points
// the fictional github.com owner at them, and the system configuration (with
// its sign-in helper) is switched off, so nothing can open a sign-in or reach
// the internet.
const owner = "https://github.com/fictional-owner/";
const sample = owner + "sample-project";
const exists = (p: string) =>
  fs.stat(p).then(
    () => true,
    () => false,
  );
// A stop ends when taskkill has ended Git and Windows has let go of the
// unfinished folder (killTree in src/main/git.ts, download and cancel in
// src/main/project-guide.ts). The app does not promise that in a fixed time:
// on a workstation where Windows process queries are slow, one stop took 10 to
// 14 s. The fixture's holder never lets a download end by itself during a
// test, so a stop that does nothing still fails at this limit. Two stops at
// this limit and the end of the test fit in the 60 s test timeout, so a
// failed wait is reported with its line.
const STOP_LIMIT = 20_000;
// How long the end of a test lets the app quit. Quitting waits for a running
// stop with no limit (before-quit in src/main/index.ts), so the test bounds it.
const CLOSE_LIMIT = 10_000;

async function fixture(
  name: string,
  { slow = false, checkoutFails = false } = {},
) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), `fit-guide-${name}-`));
  const remote = path.join(temp, "remote");
  const parent = path.join(temp, "Parent");
  const data = path.join(temp, "data");
  const work = path.join(temp, "work");
  await fs.mkdir(parent);
  const git = (args: string[], cwd = temp) =>
    execFileSync("git", args, { cwd, stdio: "ignore" });
  git(["init", "-q", "--bare", path.join(remote, "sample-project")]);
  git(["init", "-q", "--bare", path.join(remote, "empty-project")]);
  git(["init", "-q", work]);
  await fs.writeFile(path.join(work, "README.md"), "Fictional sample\n");
  // A required filter that always fails: the check finds the project, and the
  // download then fails while Git checks out its files.
  if (checkoutFails)
    await fs.writeFile(path.join(work, ".gitattributes"), "* filter=broken\n");
  git(["add", "."], work);
  git(
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-qm",
      "First",
    ],
    work,
  );
  git(
    ["push", "-q", path.join(remote, "sample-project"), "HEAD:refs/heads/main"],
    work,
  );
  git([
    "--git-dir",
    path.join(remote, "sample-project"),
    "symbolic-ref",
    "HEAD",
    "refs/heads/main",
  ]);
  const config = path.join(temp, "gitconfig");
  // Git's shell reads these paths inside double quotes: no backslashes.
  const sh = (p: string) => JSON.stringify(p.replaceAll("\\", "/"));
  const hold = path.join(temp, "hold.cjs");
  const holders = path.join(temp, "holders");
  if (slow)
    await fs.writeFile(
      hold,
      'require("node:fs").appendFileSync(process.argv[2], process.pid + "\\n");\n' +
        "setTimeout(() => {}, 120_000);\n",
    );
  await fs.writeFile(
    config,
    `[url "${pathToFileURL(remote).href}/"]\n\tinsteadOf = ${owner}\n` +
      // Global configuration is protected, so Git honours this hook. Its
      // holder keeps the download open for longer than a test runs, so only a
      // stop ends it, and records its process ID so the test can end it.
      (slow
        ? `[uploadpack]\n\tpackObjectsHook = ${JSON.stringify(
            `${sh(process.execPath)} ${sh(hold)} ${sh(holders)} && git`,
          )}\n`
        : "") +
      (checkoutFails
        ? '[filter "broken"]\n\tsmudge = false\n\trequired = true\n'
        : ""),
  );
  return {
    temp,
    holders,
    parent,
    data,
    env: { GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" },
  };
}
/** process.env with the given variables replaced, matched without case. */
function environment(overrides: Record<string, string>) {
  const names = new Set(Object.keys(overrides).map((x) => x.toLowerCase()));
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([k, v]) => !names.has(k.toLowerCase()) && v !== undefined,
      ),
    ),
    ...overrides,
  } as Record<string, string>;
}
async function start(
  data: string,
  env: Record<string, string>,
  workspace: object | null = {
    schemaVersion: 1,
    setupComplete: true,
    launches: [],
  },
) {
  await fs.mkdir(data, { recursive: true });
  if (workspace)
    await fs.writeFile(
      path.join(data, "workspace.json"),
      JSON.stringify(workspace),
    );
  const app = await electron.launch({
    args: [".", "--data-dir", data],
    env: environment(env),
  });
  await app.evaluate(({ shell }) => {
    Reflect.set(globalThis, "opened", []);
    shell.openExternal = async (url) => {
      Reflect.get(globalThis, "opened").push(url);
    };
    shell.openPath = async (folder) => {
      Reflect.get(globalThis, "opened").push(folder);
      return "";
    };
  });
  return { app, page: await app.firstWindow() };
}
/**
 * The end of a test that may leave a download running. It ends the holders
 * the stop did not reach, gives the app CLOSE_LIMIT to quit and then ends it,
 * and never throws, so the test's own failure is the one reported.
 */
async function end(
  app: ElectronApplication,
  f: { temp: string; holders: string },
) {
  const endHolders = async () => {
    const pids = await fs.readFile(f.holders, "utf8").catch(() => "");
    for (const pid of pids.split("\n").filter(Boolean))
      try {
        process.kill(Number(pid));
      } catch {
        // Already ended.
      }
  };
  await endHolders();
  const closed = await Promise.race([
    app.close().then(
      () => true,
      () => true,
    ),
    delay(CLOSE_LIMIT, false, { ref: false }),
  ]);
  if (!closed) app.process().kill();
  // A holder that started after the first look.
  await endHolders();
  // The tests check the download folder themselves; a temp folder Windows
  // still holds must not replace the test's own failure.
  await fs
    .rm(f.temp, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    })
    .catch(() => {});
}
const opened = (app: ElectronApplication) =>
  app.evaluate(() => Reflect.get(globalThis, "opened") as string[]);
async function choose(app: ElectronApplication, folder: string) {
  await app.evaluate(({ dialog }, value) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [value],
    });
  }, folder);
}
const launches = async (data: string) =>
  JSON.parse(await fs.readFile(path.join(data, "workspace.json"), "utf8"))
    .launches as { label: string; githubUrl?: string }[];
async function toPlace(page: Page, link: string) {
  const guide = page.getByRole("dialog");
  await expect(guide.getByText(/^Git .+ is installed\.$/)).toBeVisible();
  await guide.getByLabel("GitHub link").fill(link);
  await guide.getByRole("button", { name: "Check project" }).click();
  return guide;
}

test("a public project goes from the Launch empty state to a working card with no sign-in", async () => {
  const f = await fixture("public");
  const { app, page } = await start(f.data, f.env);
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    void d.dismiss();
  });
  try {
    // The smallest window Launchpad allows, so the last step's buttons must
    // be brought into view.
    await app.evaluate(
      ({ BrowserWindow }, [w, h]) =>
        BrowserWindow.getAllWindows()[0].setContentSize(w, h),
      [MIN_WINDOW.width, MIN_WINDOW.height],
    );
    await page
      .locator(".empty")
      .getByRole("button", { name: "Get a project from GitHub" })
      .click();
    const guide = page.getByRole("dialog");
    await expect(
      guide.getByRole("heading", { name: "Get a project from GitHub" }),
    ).toBeVisible();
    await expect(guide.getByRole("status")).toHaveText(
      /^Step 1 done: Git .+ is installed\.$/,
    );
    await toPlace(page, sample);
    await expect(
      guide.getByText("Not needed: Git can already reach this project."),
    ).toBeVisible();
    await expect(guide.getByRole("status")).toContainText("Step 2 done");
    const target = path.join(f.parent, "sample-project");
    await choose(app, f.parent);
    await guide.getByRole("button", { name: "Choose folder…" }).click();
    await expect(
      guide.getByText(`The project will be saved in: ${target}`),
    ).toBeVisible();
    // Back keeps the link.
    await guide.getByRole("button", { name: "Back" }).click();
    await expect(guide.getByLabel("GitHub link")).toHaveValue(sample);
    await guide.getByRole("button", { name: "Check project" }).click();
    await guide.getByRole("button", { name: "Choose folder…" }).click();
    await guide.getByRole("button", { name: "Download", exact: true }).click();
    await expect(
      guide.getByText(
        `Ready. sample-project is on this computer in ${target} and has a card on Launch.`,
      ),
    ).toBeVisible();
    await expect(guide.getByRole("status")).toContainText("Step 6 done");
    for (const name of ["Open folder", "Open in editor", "Show on Launch"])
      await expect(guide.getByRole("button", { name })).toBeInViewport();
    expect(
      execFileSync("git", ["-C", target, "remote", "get-url", "origin"], {
        encoding: "utf8",
      }).trim(),
    ).toBe(sample);
    expect(await launches(f.data)).toEqual([
      expect.objectContaining({ label: "sample-project", githubUrl: sample }),
    ]);
    await guide.getByRole("button", { name: "Open folder" }).click();
    await expect.poll(() => opened(app)).toEqual([target]);
    await guide.getByRole("button", { name: "Show on Launch" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".repo-card strong")).toHaveText(
      "sample-project",
    );
    expect(asked).toEqual([]);
  } finally {
    await app.close();
    await fs.rm(f.temp, { recursive: true, force: true });
  }
});

test("an empty project is a success and the guide says it is empty", async () => {
  const f = await fixture("empty");
  const { app, page } = await start(f.data, f.env);
  try {
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("button", { name: "Get a project from GitHub" })
      .click();
    const guide = await toPlace(page, owner + "empty-project");
    await choose(app, f.parent);
    await guide.getByRole("button", { name: "Choose folder…" }).click();
    await guide.getByRole("button", { name: "Download", exact: true }).click();
    await expect(
      guide.getByText(/The project is empty: it has no files yet/),
    ).toBeVisible();
    expect(await launches(f.data)).toHaveLength(1);
  } finally {
    await app.close();
    await fs.rm(f.temp, { recursive: true, force: true });
  }
});

test("without Git the guide explains Git and links its download, and the rest of Launchpad works", async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "fit-guide-nogit-"));
  const empty = path.join(temp, "empty");
  await fs.mkdir(empty);
  const { app, page } = await start(path.join(temp, "data"), {
    PATH: path.join(process.env.SystemRoot || "", "System32"),
    ProgramFiles: empty,
    // Windows sets ProgramFiles from ProgramW6432 in a 64-bit process.
    ProgramW6432: empty,
    "ProgramFiles(x86)": empty,
    LOCALAPPDATA: empty,
  });
  try {
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("button", { name: "Get a project from GitHub" })
      .click();
    const guide = page.getByRole("dialog");
    await expect(guide.getByRole("listitem").first()).toContainText(
      "Git was not found.",
    );
    await expect(guide.getByRole("alert")).toContainText(
      "Git is the free tool that copies projects from GitHub to your computer.",
    );
    await guide.getByRole("button", { name: "Download Git" }).click();
    await expect
      .poll(() => opened(app))
      .toEqual(["https://git-scm.com/downloads/win"]);
    await guide.getByRole("button", { name: "Check again" }).click();
    await expect(guide.getByRole("alert")).toContainText("Git is not on");
    await guide.getByRole("button", { name: "Close dialog" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Discovered", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Find your next shortcut" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Ports", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Ports", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  } finally {
    await app.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test("from the welcome screen, a missing project may be a wrong link or private, and no sign-in opens", async () => {
  const f = await fixture("missing");
  const { app, page } = await start(f.data, f.env, null);
  try {
    await expect(
      page.getByRole("heading", { name: "Welcome to Launchpad" }),
    ).toBeVisible();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Get a project from GitHub" })
      .click();
    const guide = await toPlace(page, owner + "missing");
    await expect(guide.getByRole("alert")).toContainText(
      "GitHub did not find this project. The link may be wrong, or the project is private and needs you to sign in.",
    );
    // Choosing the project is not a failure while a sign-in may be all that
    // is missing; step 3 is the person's turn.
    const status = (i: number) =>
      guide.getByRole("listitem").nth(i).locator(".guide-status");
    await expect(status(1)).toHaveText("Not found yet");
    await expect(status(2)).toHaveText("Your turn");
    await guide.getByRole("button", { name: "Sign in to GitHub" }).click();
    await expect(guide.getByRole("alert")).toContainText("no sign-in helper");
    await expect(status(2)).toHaveText("Problem");
    await expect(status(1)).toHaveText("Not found yet");
    await expect(
      guide.getByRole("button", { name: "Sign in again" }),
    ).toBeVisible();
    await expect(
      guide.getByRole("button", { name: "Open Git for Windows page" }),
    ).toBeVisible();
    expect(await opened(app)).toEqual([]);
    await guide.getByRole("button", { name: "Change link" }).click();
    await guide.getByLabel("GitHub link").fill("https://example.invalid/x/y");
    await guide.getByRole("button", { name: "Check project" }).click();
    await expect(guide.getByRole("alert")).toContainText(
      "This is not a link to a GitHub project.",
    );
  } finally {
    await app.close();
    await fs.rm(f.temp, { recursive: true, force: true });
  }
});

test("a folder that is taken is not written into, and closing the guide then changes nothing", async () => {
  const f = await fixture("exists");
  const taken = path.join(f.parent, "sample-project");
  await fs.mkdir(taken);
  await fs.writeFile(path.join(taken, "notes.txt"), "Fictional notes\n");
  const { app, page } = await start(f.data, f.env);
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    void d.dismiss();
  });
  try {
    await page
      .locator(".empty")
      .getByRole("button", { name: "Get a project from GitHub" })
      .click();
    const guide = await toPlace(page, sample);
    await choose(app, f.parent);
    await guide.getByRole("button", { name: "Choose folder…" }).click();
    await expect(guide.getByRole("alert")).toContainText(
      "A folder with this name is already in that place",
    );
    await expect(
      guide.getByRole("button", { name: "Choose another folder" }),
    ).toBeVisible();
    await expect(
      guide.getByRole("button", { name: "Download", exact: true }),
    ).toHaveCount(0);
    await expect(
      guide.getByRole("button", { name: "Use this folder" }),
    ).toHaveCount(0);
    await guide.getByRole("button", { name: "Close dialog" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(asked).toEqual([]);
    expect(await fs.readdir(taken)).toEqual(["notes.txt"]);
    expect(await launches(f.data)).toEqual([]);
  } finally {
    await app.close();
    await fs.rm(f.temp, { recursive: true, force: true });
  }
});

test("a download that fails after GitHub found the project says something went wrong, with Git's message in Details", async () => {
  const f = await fixture("checkout", { checkoutFails: true });
  const { app, page } = await start(f.data, f.env);
  try {
    await page
      .locator(".empty")
      .getByRole("button", { name: "Get a project from GitHub" })
      .click();
    const guide = await toPlace(page, sample);
    await choose(app, f.parent);
    await guide.getByRole("button", { name: "Choose folder…" }).click();
    await guide.getByRole("button", { name: "Download", exact: true }).click();
    const status = (i: number) =>
      guide.getByRole("listitem").nth(i).locator(".guide-status");
    const alert = guide.getByRole("alert");
    await expect(status(4)).toHaveText("Problem");
    await expect(alert).toContainText(
      "Something went wrong. Try again; Details shows what Git said.",
    );
    await expect(alert).not.toContainText(/sign in|did not find/i);
    await alert.getByText("Details", { exact: true }).click();
    await expect(alert.locator("pre")).toContainText("smudge filter");
    for (const name of ["Download again", "Choose another folder"])
      await expect(guide.getByRole("button", { name })).toBeVisible();
    await expect(status(1)).toHaveText("Done");
    expect(await exists(path.join(f.parent, "sample-project"))).toBe(false);
    expect(await launches(f.data)).toEqual([]);
  } finally {
    await app.close();
    await fs.rm(f.temp, { recursive: true, force: true });
  }
});

test("a project that GitHub refuses at the download goes back to step 3, where the sign-in is", async () => {
  const f = await fixture("gone");
  const { app, page } = await start(f.data, f.env);
  try {
    await page
      .locator(".empty")
      .getByRole("button", { name: "Get a project from GitHub" })
      .click();
    const guide = await toPlace(page, sample);
    await choose(app, f.parent);
    await guide.getByRole("button", { name: "Choose folder…" }).click();
    // The project disappears between the check and the download.
    await fs.rm(path.join(f.temp, "remote", "sample-project"), {
      recursive: true,
      force: true,
    });
    await guide.getByRole("button", { name: "Download", exact: true }).click();
    const status = (i: number) =>
      guide.getByRole("listitem").nth(i).locator(".guide-status");
    await expect(guide.getByRole("alert")).toContainText(
      "GitHub did not find this project",
    );
    await expect(status(2)).toHaveText("Your turn");
    await expect(
      guide.getByRole("button", { name: "Sign in to GitHub" }),
    ).toBeVisible();
    await expect(
      guide.getByRole("button", { name: "Download again" }),
    ).toHaveCount(0);
    expect(await exists(path.join(f.parent, "sample-project"))).toBe(false);
  } finally {
    await app.close();
    await fs.rm(f.temp, { recursive: true, force: true });
  }
});

test("cancel stops the download and removes only its unfinished folder; closing during a download asks first", async () => {
  const f = await fixture("cancel", { slow: true });
  const target = path.join(f.parent, "sample-project");
  const { app, page } = await start(f.data, f.env);
  let answer = false;
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    void (answer ? d.accept() : d.dismiss());
  });
  try {
    await page
      .locator(".empty")
      .getByRole("button", { name: "Get a project from GitHub" })
      .click();
    const guide = await toPlace(page, sample);
    await choose(app, f.parent);
    await guide.getByRole("button", { name: "Choose folder…" }).click();
    await guide.getByRole("button", { name: "Download", exact: true }).click();
    await expect(guide.getByRole("progressbar")).toBeVisible();
    await expect.poll(() => exists(target)).toBe(true);
    // Dismissing the question keeps the download going.
    await guide.getByRole("button", { name: "Close dialog" }).click();
    await expect.poll(() => asked.length).toBe(1);
    await expect(guide.getByRole("progressbar")).toBeVisible();
    answer = true;
    await guide.getByRole("button", { name: "Cancel" }).click();
    await expect(guide.getByRole("alert")).toContainText(
      "The download was cancelled",
      { timeout: STOP_LIMIT },
    );
    // A screen reader heard that the download was stopping.
    await expect(guide.getByRole("status")).toHaveText(
      "Stopping the download. The unfinished folder is being removed.",
    );
    expect(await exists(target)).toBe(false);
    expect(await fs.readdir(f.parent)).toEqual([]);
    // Accepting the question on close cancels the download.
    await guide.getByRole("button", { name: "Download again" }).click();
    await expect.poll(() => exists(target)).toBe(true);
    await guide.getByRole("button", { name: "Close dialog" }).click();
    // The guide closes only once the unfinished folder is removed.
    await expect(page.getByRole("dialog")).toHaveCount(0, {
      timeout: STOP_LIMIT,
    });
    expect(await exists(target)).toBe(false);
    expect(asked).toHaveLength(3);
    expect(await launches(f.data)).toEqual([]);
  } finally {
    await end(app, f);
  }
});

test("a second Esc while the download is stopping leaves the guide open, and it closes once Git has stopped", async () => {
  const f = await fixture("escape", { slow: true });
  const target = path.join(f.parent, "sample-project");
  const { app, page } = await start(f.data, f.env);
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    void d.accept();
  });
  try {
    await page
      .locator(".empty")
      .getByRole("button", { name: "Get a project from GitHub" })
      .click();
    const guide = await toPlace(page, sample);
    await choose(app, f.parent);
    await guide.getByRole("button", { name: "Choose folder…" }).click();
    await guide.getByRole("button", { name: "Download", exact: true }).click();
    await expect.poll(() => exists(target)).toBe(true);
    await page.keyboard.press("Escape");
    await expect.poll(() => asked.length).toBe(1);
    await page.keyboard.press("Escape");
    // Chromium may close a dialog natively on a repeated Esc; the guide's
    // dialog is never left closed while it is still on the page.
    await expect(page.locator("dialog:not([open])")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0, {
      timeout: STOP_LIMIT,
    });
    expect(await exists(target)).toBe(false);
    expect(asked).toHaveLength(1);
    expect(await launches(f.data)).toEqual([]);
    // The guide opens again.
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("button", { name: "Get a project from GitHub" })
      .click();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("heading", { name: "Get a project from GitHub" }),
    ).toBeVisible();
  } finally {
    await end(app, f);
  }
});
