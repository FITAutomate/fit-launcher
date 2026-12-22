import { describe, test, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { launchedFolders, pastedProjectLink } from "../src/main/discovery";
import {
  gitCandidates,
  findGit,
  runGit,
  classifyRemote,
  classifyClone,
  signInCancelled,
  redact,
  isSignInHelper,
  type GitRun,
} from "../src/main/git";
import { createGuide } from "../src/main/project-guide";
import { launchFor } from "../src/shared/root-cards";
import { newWorkspace, type Workspace } from "../src/shared/schema";

const failed = (stderr: string, stopped: GitRun["stopped"] = ""): GitRun => ({
  code: 128,
  stdout: "",
  stderr,
  stopped,
});

describe("pasted project link", () => {
  test("accepts only an https link to a github.com project", () => {
    for (const link of [
      "https://github.com/fictional-owner/sample-project",
      "  https://github.com/fictional-owner/sample-project.git  ",
      "HTTPS://GitHub.com/fictional-owner/sample-project/",
    ])
      expect(pastedProjectLink(link)).toBe(
        "https://github.com/fictional-owner/sample-project",
      );
    for (const link of [
      "",
      "git@github.com:fictional-owner/sample-project.git",
      "ssh://git@github.com/fictional-owner/sample-project",
      "http://github.com/fictional-owner/sample-project",
      "https://someone:secret@github.com/fictional-owner/sample-project",
      "https://token@github.com/fictional-owner/sample-project",
      "https://github.com/fictional-owner/sample-project/tree/main",
      "https://example.invalid/fictional-owner/sample-project",
      "https://github.com/fictional-owner/.git",
      "https://github.com/fictional-owner/...",
      "file:///tmp/sample-project",
      "--upload-pack=x",
    ])
      expect(pastedProjectLink(link)).toBe("");
  });
});

describe("finding Git", () => {
  test("PATH first, then the Git for Windows install folders", () => {
    const env = {
      PATH: ["one", "two"].join(path.delimiter),
      ProgramFiles: path.join("pf"),
      "ProgramFiles(x86)": path.join("pf86"),
      LOCALAPPDATA: path.join("local"),
    };
    expect(gitCandidates(env, "linux")).toEqual([
      path.join("one", "git.exe"),
      path.join("one", "git"),
      path.join("two", "git.exe"),
      path.join("two", "git"),
      path.join("pf", "Git", "cmd", "git.exe"),
      path.join("pf86", "Git", "cmd", "git.exe"),
      path.join("local", "Programs", "Git", "cmd", "git.exe"),
    ]);
    expect(gitCandidates({ Path: "one;two" }, "win32")).toEqual([
      path.join("one", "git.exe"),
      path.join("two", "git.exe"),
    ]);
  });
  test("a Git installed after a miss is found without a restart", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-find-git-"));
    try {
      const env = { PATH: "", LOCALAPPDATA: dir };
      expect(await findGit(env)).toBe("");
      const exe = path.join(dir, "Programs", "Git", "cmd", "git.exe");
      await fs.mkdir(path.dirname(exe), { recursive: true });
      await fs.writeFile(exe, "");
      expect(await findGit(env)).toBe(exe);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Git failures", () => {
  test("no internet is told apart from a refused project", () => {
    for (const stderr of [
      "fatal: unable to access 'https://github.com/x/y/': Could not resolve host: github.com",
      "fatal: unable to access 'https://github.com/x/y/': Failed to connect to github.com port 443",
      "Connection timed out",
    ])
      expect(classifyRemote(failed(stderr))).toBe("offline");
    expect(classifyRemote(failed("", "timeout"))).toBe("offline");
    for (const stderr of [
      "remote: Repository not found.\nfatal: repository 'https://github.com/x/y/' not found",
      "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
    ])
      expect(classifyRemote(failed(stderr))).toBe("refused");
  });
  test("a download tells disk full and no permission apart", () => {
    expect(
      classifyClone(failed("fatal: write error: No space left on device")),
    ).toBe("disk-full");
    expect(
      classifyClone(
        failed("fatal: could not create work tree dir: Permission denied"),
      ),
    ).toBe("no-permission");
    expect(classifyClone(failed("Could not resolve host: github.com"))).toBe(
      "offline",
    );
    expect(classifyClone(failed("remote: Repository not found."))).toBe(
      "refused",
    );
  });
  test("a cancelled sign-in is recognised", () => {
    expect(
      signInCancelled(failed("User cancelled the authentication flow.")),
    ).toBe(true);
    expect(signInCancelled(failed("remote: Repository not found."))).toBe(
      false,
    );
  });
  test("details never keep a user name, password or token", () => {
    const text = redact(
      "fatal: unable to access 'https://someone:secret@github.com/x/y/'\n" +
        "token ghp_abc123 and github_pat_abc_123 here\n",
    );
    expect(text).toBe(
      "fatal: unable to access 'https://github.com/x/y/'\ntoken [removed] and [removed] here",
    );
    expect(redact("x".repeat(5000))).toHaveLength(4096);
  });
  test("only Git Credential Manager counts as a sign-in helper", () => {
    for (const value of [
      "manager",
      "manager-core",
      '"C:/Program Files/Git/mingw64/bin/git-credential-manager.exe"',
      "/usr/local/bin/git-credential-manager",
    ])
      expect(isSignInHelper(value)).toBe(true);
    for (const value of ["", "store", "cache --timeout=900", "wincred"])
      expect(isSignInHelper(value)).toBe(false);
  });
});

describe("cards", () => {
  const roots = [
    { id: "projects", path: path.join(os.tmpdir(), "Projects"), depth: 4 },
  ];
  test("a folder inside a root is tied to it, any other is a bookmark", () => {
    const fields = { id: "c", label: "sample-project", group: "My projects" };
    expect(
      launchFor(roots, path.join(roots[0].path, "sample-project"), fields),
    ).toEqual({
      ...fields,
      rootId: "projects",
      relativePath: "sample-project",
    });
    const outside = path.join(os.tmpdir(), "Elsewhere", "sample-project");
    expect(launchFor(roots, outside, fields)).toEqual({
      ...fields,
      absolutePath: outside,
    });
  });
  test("a folder already on Launch is matched without case", () => {
    const folder = path.join(os.tmpdir(), "Projects", "Sample");
    const workspace: Workspace = {
      ...newWorkspace(),
      launches: [{ id: "a", label: "Sample", group: "", absolutePath: folder }],
    };
    expect(launchedFolders(workspace).get(folder.toLowerCase())).toBe("a");
  });
});

// Runs where Git is installed: the Windows runner and most developer hosts.
let git = true;
try {
  execFileSync("git", ["--version"], { stdio: "ignore" });
} catch {
  git = false;
}
describe.skipIf(!git)("with real Git and a local test repository", () => {
  let temp: string, remote: string, parent: string;
  const saved = { ...process.env };
  beforeAll(async () => {
    temp = await fs.mkdtemp(path.join(os.tmpdir(), "fit-guide-"));
    remote = path.join(temp, "remote");
    parent = path.join(temp, "parent");
    await fs.mkdir(parent);
    const work = path.join(temp, "work");
    const run = (args: string[], cwd = temp) =>
      execFileSync("git", args, { cwd, stdio: "ignore" });
    run(["init", "-q", "--bare", path.join(remote, "sample-project")]);
    run(["init", "-q", "--bare", path.join(remote, "empty-project")]);
    run(["init", "-q", work]);
    await fs.writeFile(path.join(work, "README.md"), "Fictional sample\n");
    run(["add", "."], work);
    run(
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
    run(
      [
        "push",
        "-q",
        path.join(remote, "sample-project"),
        "HEAD:refs/heads/main",
      ],
      work,
    );
    run([
      "--git-dir",
      path.join(remote, "sample-project"),
      "symbolic-ref",
      "HEAD",
      "refs/heads/main",
    ]);
    const config = path.join(temp, "gitconfig");
    await fs.writeFile(
      config,
      `[url "${pathToFileURL(remote).href}/"]\n\tinsteadOf = https://github.com/fictional-owner/\n`,
    );
    process.env.GIT_CONFIG_GLOBAL = config;
    process.env.GIT_CONFIG_NOSYSTEM = "1";
  });
  afterAll(async () => {
    process.env = saved;
    await fs.rm(temp, { recursive: true, force: true });
  });
  function guide() {
    const store = {
      workspace: newWorkspace(),
      refresh: async () => {},
      revision: async () => "revision",
      save: async (workspace: Workspace) => {
        store.workspace = workspace;
      },
    };
    return {
      store,
      guide: createGuide({ store, chooseFolder: async () => parent }),
    };
  }

  test("a public project goes from link to one card, and is not added twice", async () => {
    const { store, guide: g } = guide();
    expect(await g.git()).toMatchObject({ ok: true });
    expect(
      await g.check("https://github.com/fictional-owner/sample-project"),
    ).toEqual({
      ok: true,
      project: "https://github.com/fictional-owner/sample-project",
    });
    const target = path.join(parent, "sample-project");
    expect(await g.place()).toEqual({ ok: true, target });
    const ready = await g.download();
    expect(ready).toMatchObject({
      ok: true,
      path: target,
      empty: false,
      added: true,
    });
    expect(store.workspace.launches).toEqual([
      expect.objectContaining({
        label: "sample-project",
        absolutePath: target,
        githubUrl: "https://github.com/fictional-owner/sample-project",
      }),
    ]);
    expect(await fs.readFile(path.join(target, "README.md"), "utf8")).toBe(
      "Fictional sample\n",
    );
    // Choosing the same place again finds the project there and keeps one card.
    await g.check("https://github.com/fictional-owner/sample-project");
    expect(await g.place()).toEqual({
      ok: false,
      kind: "folder-exists",
      target,
      sameProject: true,
    });
    expect(await g.download()).toMatchObject({
      ok: false,
      kind: "folder-exists",
    });
    expect(await g.useExisting()).toMatchObject({ ok: true, added: false });
    expect(store.workspace.launches).toHaveLength(1);
  });
  test("an empty project is a success", async () => {
    const { guide: g } = guide();
    await g.git();
    await g.check("https://github.com/fictional-owner/empty-project");
    await g.place();
    expect(await g.download()).toMatchObject({
      ok: true,
      empty: true,
      added: true,
    });
  });
  test("a missing project may be a wrong link or private, and there is no helper to sign in", async () => {
    const { guide: g } = guide();
    await g.git();
    expect(
      await g.check("https://github.com/fictional-owner/missing"),
    ).toMatchObject({
      ok: false,
      kind: "not-found-or-private",
    });
    expect(await g.signIn()).toEqual({ ok: false, kind: "no-helper" });
    expect(await g.check("not a link")).toEqual({
      ok: false,
      kind: "bad-link",
    });
  });
  test("a folder that is taken is never written into", async () => {
    const { guide: g } = guide();
    const taken = path.join(parent, "empty-project");
    await fs.rm(taken, { recursive: true, force: true });
    await fs.mkdir(taken);
    await fs.writeFile(path.join(taken, "keep.txt"), "mine");
    await g.git();
    await g.check("https://github.com/fictional-owner/empty-project");
    expect(await g.place()).toMatchObject({
      kind: "folder-exists",
      sameProject: false,
    });
    expect(await g.download()).toMatchObject({
      ok: false,
      kind: "folder-exists",
    });
    expect(await fs.readdir(taken)).toEqual(["keep.txt"]);
  });
  test("cancel stops Git and removes only the unfinished folder", async () => {
    const slow = path.join(temp, "slow-gitconfig");
    await fs.writeFile(
      slow,
      (await fs.readFile(process.env.GIT_CONFIG_GLOBAL!, "utf8")) +
        '[uploadpack]\n\tpackObjectsHook = "sleep 60; git"\n',
    );
    const before = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = slow;
    try {
      const other = path.join(temp, "other");
      await fs.mkdir(other);
      const store = {
        workspace: newWorkspace(),
        refresh: async () => {},
        revision: async () => "revision",
        save: async () => {
          throw Error("must not save");
        },
      };
      const g = createGuide({ store, chooseFolder: async () => other });
      await g.git();
      await g.check("https://github.com/fictional-owner/sample-project");
      await g.place();
      const started = Date.now();
      const download = g.download();
      const target = path.join(other, "sample-project");
      while (
        !(await fs.stat(target).then(
          () => true,
          () => false,
        ))
      )
        await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => setTimeout(r, 500));
      await g.cancel();
      expect(await download).toMatchObject({ ok: false, kind: "cancelled" });
      expect(Date.now() - started).toBeLessThan(20000);
      expect(await fs.readdir(other)).toEqual([]);
      expect(g.cancel()).toBeUndefined();
    } finally {
      process.env.GIT_CONFIG_GLOBAL = before;
    }
  }, 30000);
  test("runGit never prompts and reports a stop", async () => {
    const exe = await findGit();
    const controller = new AbortController();
    controller.abort();
    expect(
      await runGit(exe, ["--version"], { signal: controller.signal }),
    ).toMatchObject({
      stopped: "cancelled",
    });
  });
});
