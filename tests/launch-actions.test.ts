import { test, expect, vi, afterEach } from "vitest";
import * as childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  spawn: vi.fn(),
}));
vi.mock("electron", () => ({
  clipboard: { writeText: vi.fn() },
  shell: {
    openPath: vi.fn(async () => ""),
    openExternal: vi.fn(async () => {}),
  },
}));
vi.mock("../src/main/windows", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/main/windows")>()),
  windowsHelper: vi.fn(),
}));
import { clipboard, shell } from "electron";
import { launchAction } from "../src/main/launch-actions";
import { newWorkspace } from "../src/shared/schema";
import { windowsHelper } from "../src/main/windows";
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(windowsHelper).mockReset();
});
test("all actions resolve the saved ID and keep literal folder data out of command text", async () => {
  const dir = await fs.mkdtemp(
    path.join(os.tmpdir(), "fit O'Brien é [x] & $(never)-"),
  );
  try {
    vi.mocked(windowsHelper).mockResolvedValue({ pid: 123 });
    const w = newWorkspace();
    w.editor = "C:\\Tools\\Editor.exe";
    w.launches = [
      {
        id: "one",
        label: "one",
        group: "demo",
        absolutePath: dir,
        githubUrl: "git@github.com:example/demo.git",
      },
    ];
    const spawn = vi.mocked(childProcess.spawn).mockImplementation(() => {
      const child = new childProcess.ChildProcess();
      queueMicrotask(() => child.emit("spawn"));
      return child;
    });
    await launchAction(w, "one", "explorer");
    expect(shell.openPath).toHaveBeenCalledWith(dir);
    await launchAction(w, "one", "github");
    expect(shell.openExternal).toHaveBeenCalledWith(
      "https://github.com/example/demo",
    );
    await launchAction(w, "one", "editor");
    expect(spawn).toHaveBeenCalledWith(
      w.editor,
      [dir],
      expect.objectContaining({ cwd: dir, shell: false }),
    );
    await launchAction(w, "one", "terminal");
    expect(windowsHelper).toHaveBeenCalledWith(
      path.resolve("resources"),
      "open-terminal.ps1",
      [
        "-Folder",
        dir,
        "-Bootstrap",
        path.resolve("resources/windows/terminal.ps1"),
      ],
    );
    await expect(launchAction(w, "unknown", "editor")).rejects.toThrow(
      "not found",
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("Terminal requests a new interactive console with paths passed as data", async () => {
  const w = newWorkspace();
  w.launches = [
    { id: "one", label: "one", group: "demo", absolutePath: os.tmpdir() },
  ];
  const spawn = vi.mocked(childProcess.spawn).mockImplementation(() => {
    const child = new childProcess.ChildProcess();
    queueMicrotask(() => child.emit("spawn"));
    return child;
  });
  vi.mocked(windowsHelper).mockResolvedValue({ pid: 123 });
  await launchAction(w, "one", "terminal");
  expect(spawn).not.toHaveBeenCalled();
  expect(windowsHelper).toHaveBeenCalledExactlyOnceWith(
    path.resolve("resources"),
    "open-terminal.ps1",
    [
      "-Folder",
      os.tmpdir(),
      "-Bootstrap",
      path.resolve("resources/windows/terminal.ps1"),
    ],
  );
});
test("a shell launch error reaches the caller", async () => {
  const w = newWorkspace();
  w.launches = [
    { id: "one", label: "one", group: "demo", absolutePath: os.tmpdir() },
  ];
  vi.mocked(windowsHelper).mockRejectedValue(new Error("Shell unavailable"));
  await expect(launchAction(w, "one", "terminal")).rejects.toThrow(
    "Shell unavailable",
  );
});

test("Copy path resolves root-relative and missing absolute folders without opening tools", async () => {
  const w = newWorkspace();
  w.roots = [{ id: "root", path: os.tmpdir(), depth: 2 }];
  const folder = "Fictional O'Brien é [x] & $(never)";
  w.launches = [
    {
      id: "relative",
      label: "relative",
      group: "demo",
      rootId: "root",
      relativePath: folder,
    },
    {
      id: "absolute",
      label: "absolute",
      group: "demo",
      absolutePath: path.join(os.tmpdir(), folder),
    },
  ];
  for (const id of ["relative", "absolute"]) {
    vi.clearAllMocks();
    await launchAction(w, id, "copy-path");
    expect(clipboard.writeText).toHaveBeenCalledExactlyOnceWith(
      path.join(os.tmpdir(), folder),
    );
    expect(shell.openPath).not.toHaveBeenCalled();
    expect(shell.openExternal).not.toHaveBeenCalled();
    expect(childProcess.spawn).not.toHaveBeenCalled();
    expect(windowsHelper).not.toHaveBeenCalled();
  }
  vi.clearAllMocks();
  await expect(launchAction(w, "unknown", "copy-path")).rejects.toThrow(
    "not found",
  );
  expect(clipboard.writeText).not.toHaveBeenCalled();
});

const missing = "Repair this shortcut: its folder is missing.";

test("every folder action on a missing folder gives the repair sentence, and Copy path still copies", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-missing-"));
  try {
    const gone = path.join(dir, "Gone Project");
    const w = newWorkspace();
    w.launches = [
      {
        id: "gone",
        label: "Gone",
        group: "demo",
        absolutePath: gone,
        githubUrl: "https://github.com/example/demo",
      },
    ];
    vi.clearAllMocks();
    for (const action of ["explorer", "editor", "terminal", "github"] as const)
      await expect(launchAction(w, "gone", action)).rejects.toThrow(
        new Error(missing),
      );
    expect(shell.openPath).not.toHaveBeenCalled();
    expect(shell.openExternal).not.toHaveBeenCalled();
    expect(childProcess.spawn).not.toHaveBeenCalled();
    expect(windowsHelper).not.toHaveBeenCalled();
    await launchAction(w, "gone", "copy-path");
    expect(clipboard.writeText).toHaveBeenCalledExactlyOnceWith(gone);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a shortcut that points at a file, or through one, gives the repair sentence", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-not-folder-"));
  try {
    const file = path.join(dir, "note.txt");
    await fs.writeFile(file, "fictional");
    const w = newWorkspace();
    w.launches = [
      { id: "file", label: "file", group: "demo", absolutePath: file },
      {
        id: "through",
        label: "through",
        group: "demo",
        absolutePath: path.join(file, "child"),
      },
    ];
    for (const id of ["file", "through"])
      await expect(launchAction(w, id, "explorer")).rejects.toThrow(
        new Error(missing),
      );
    expect(shell.openPath).not.toHaveBeenCalled();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a folder that cannot be read reports its own error, not the missing sentence", async () => {
  vi.spyOn(fs, "stat").mockRejectedValue(
    Object.assign(new Error("EACCES: permission denied, stat 'x'"), {
      code: "EACCES",
    }),
  );
  const w = newWorkspace();
  w.launches = [
    { id: "locked", label: "locked", group: "demo", absolutePath: os.tmpdir() },
  ];
  await expect(launchAction(w, "locked", "explorer")).rejects.toThrow(
    "EACCES: permission denied",
  );
});
