import { test, expect, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/main/store";
import { validateTransfer } from "../src/main/profile";
import { newLayout, newRegistry } from "../src/shared/schema";
import {
  WINDOW_FILE,
  readWindowState,
  writeWindowState,
} from "../src/main/window-state";
test("portable stores reject stale writes and retain a recoverable backup", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-store-"));
  try {
    const store = new Store(dir);
    await store.init();
    const revision = await store.revision();
    const workspace = { ...store.workspace, setupComplete: true };
    await store.save(workspace, revision);
    await expect(store.save(workspace, revision)).rejects.toThrow("changed");
    expect(
      (await fs.readdir(path.join(dir, "backups"))).length,
    ).toBeGreaterThan(0);
    const again = new Store(dir);
    await again.init();
    expect(again.workspace.setupComplete).toBe(true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("failed atomic replacement leaves the original file and in-memory profile intact", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-interrupted-"));
  try {
    const store = new Store(dir);
    await store.init();
    const file = path.join(dir, "workspace.json"),
      before = await fs.readFile(file),
      revision = await store.revision();
    // Refused on every attempt: a lock that outlasts the retry.
    const replacement = vi
      .spyOn(fs, "rename")
      .mockRejectedValue(
        Object.assign(Error("fixture access denied"), { code: "EACCES" }),
      );
    try {
      await expect(
        store.save({ ...store.workspace, setupComplete: true }, revision),
      ).rejects.toThrow("access denied");
    } finally {
      replacement.mockRestore();
    }
    expect(await fs.readFile(file)).toEqual(before);
    expect((await fs.readdir(dir)).filter((f) => f.endsWith(".tmp"))).toEqual(
      [],
    );
    expect(await fs.readdir(path.join(dir, "backups"))).toEqual([]);
    expect(store.workspace.setupComplete).toBe(false);
    await store.save({ ...store.workspace, setupComplete: true }, revision);
    expect(store.workspace.setupComplete).toBe(true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("layout saves leave no backups while configuration saves still back up the prior file", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-backups-"));
  try {
    const store = new Store(dir);
    await store.init();
    const backups = () => fs.readdir(path.join(dir, "backups"));
    for (let x = 0; x < 25; x++)
      await store.saveLayout({
        ...store.layout,
        viewport: { x, y: 0, zoom: 1 },
      });
    expect(await backups()).toEqual([]);
    const prior = await fs.readFile(path.join(dir, "workspace.json"), "utf8");
    await store.save(
      { ...store.workspace, setupComplete: true },
      await store.revision(),
    );
    const saved = (await backups()).filter((f) =>
      f.startsWith("workspace.json."),
    );
    expect(saved).toHaveLength(1);
    expect(await fs.readFile(path.join(dir, "backups", saved[0]), "utf8")).toBe(
      prior,
    );
    const priorRegistry = await fs.readFile(
      path.join(dir, "registry.yaml"),
      "utf8",
    );
    await store.saveRegistry(store.registry, await store.revision());
    const registryBackups = (await backups()).filter((f) =>
      f.startsWith("registry.yaml."),
    );
    expect(registryBackups).toHaveLength(1);
    expect(
      await fs.readFile(path.join(dir, "backups", registryBackups[0]), "utf8"),
    ).toBe(priorRegistry);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("layout.json from before Launch groups loads with the group defaults", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-old-layout-"));
  try {
    await fs.writeFile(
      path.join(dir, "layout.json"),
      JSON.stringify({
        schemaVersion: 1,
        positions: {},
        viewport: { x: 20, y: 20, zoom: 1 },
      }),
    );
    const store = new Store(dir);
    await store.init();
    expect(store.warnings).toEqual([]);
    expect(store.layout).toMatchObject({
      schemaVersion: 1,
      sort: "name",
      foldedGroups: [],
      groupColors: {},
    });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("layout saves keep the group state and an emptied group is forgotten with the workspace save", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-group-state-"));
  try {
    const store = new Store(dir);
    await store.init();
    const card = (id: string, group: string) => ({
      id,
      label: id,
      group,
      absolutePath: dir,
    });
    const launches = [card("a", "Alpha"), card("b", "Beta"), card("c", "")];
    await store.save({ ...store.workspace, launches }, await store.revision());
    await store.saveLayout({
      ...store.layout,
      sort: "custom",
      foldedGroups: ["Alpha", "Beta"],
      groupColors: { Alpha: "teal", Beta: "amber", "": "blue" },
    });
    let saved = JSON.parse(
      await fs.readFile(path.join(dir, "layout.json"), "utf8"),
    );
    expect(saved).toMatchObject({
      schemaVersion: 1,
      sort: "custom",
      foldedGroups: ["Alpha", "Beta"],
      groupColors: { Alpha: "teal", Beta: "amber", "": "blue" },
    });
    const before = (await fs.readdir(path.join(dir, "backups"))).length;
    await store.save(
      {
        ...store.workspace,
        launches: [card("a", "Alpha"), card("b", "Alpha"), card("c", "")],
      },
      await store.revision(),
    );
    saved = JSON.parse(
      await fs.readFile(path.join(dir, "layout.json"), "utf8"),
    );
    expect(saved.sort).toBe("custom");
    expect(saved.foldedGroups).toEqual(["Alpha"]);
    expect(saved.groupColors).toEqual({ Alpha: "teal", "": "blue" });
    expect((await fs.readdir(path.join(dir, "backups"))).length).toBe(
      before + 2,
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("profile exports carry the group state, and exports from before it still import", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-group-export-"));
  const fresh = await fs.mkdtemp(path.join(os.tmpdir(), "fit-group-import-"));
  try {
    const store = new Store(dir);
    await store.init();
    const launches = [
      { id: "a", label: "Alpha project", group: "Alpha", absolutePath: dir },
      { id: "b", label: "Beta project", group: "Beta", absolutePath: dir },
    ];
    await store.save({ ...store.workspace, launches }, await store.revision());
    const groups = {
      sort: "custom" as const,
      foldedGroups: ["Beta"],
      groupColors: { Alpha: "green", Beta: "purple" },
    };
    await store.saveLayout({ ...store.layout, ...groups });
    const exported = JSON.parse(JSON.stringify(await store.transfer()));
    const target = new Store(fresh);
    await target.init();
    await target.replace(exported);
    const reopened = new Store(fresh);
    await reopened.init();
    expect(reopened.layout).toMatchObject(groups);
    expect(reopened.workspace.launches.map((l) => l.group)).toEqual([
      "Alpha",
      "Beta",
    ]);
    const old = {
      ...exported,
      layout: {
        schemaVersion: 1,
        positions: {},
        viewport: exported.layout.viewport,
      },
    };
    expect(validateTransfer(old).layout).toMatchObject({
      sort: "name",
      foldedGroups: [],
      groupColors: {},
    });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(fresh, { recursive: true, force: true });
  }
});
test("the window's size and place stay out of a profile export, and an import leaves them alone", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-window-export-"));
  const fresh = await fs.mkdtemp(path.join(os.tmpdir(), "fit-window-import-"));
  try {
    const window = {
      bounds: { x: 40, y: 30, width: 900, height: 650 },
      maximized: true,
    };
    writeWindowState(dir, window);
    const store = new Store(dir);
    await store.init();
    const exported = JSON.stringify(await store.transfer());
    expect(exported).not.toContain("maximized");
    expect(exported).not.toContain("bounds");

    const other = {
      bounds: { x: -1200, y: 10, width: 1000, height: 700 },
      maximized: false,
    };
    writeWindowState(fresh, other);
    const before = await fs.readFile(path.join(fresh, WINDOW_FILE));
    const target = new Store(fresh);
    await target.init();
    await target.replace(JSON.parse(exported));
    expect(await fs.readFile(path.join(fresh, WINDOW_FILE))).toEqual(before);
    expect(readWindowState(fresh)).toEqual(other);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(fresh, { recursive: true, force: true });
  }
});

// Every file under dir, temp files and backups included, by relative path.
async function snapshot(
  dir: string,
  sub = "",
): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const item of await fs.readdir(path.join(dir, sub), {
    withFileTypes: true,
  })) {
    const name = path.join(sub, item.name);
    if (item.isDirectory()) Object.assign(files, await snapshot(dir, name));
    else
      files[name] = (await fs.readFile(path.join(dir, name))).toString(
        "base64",
      );
  }
  return files;
}
// Makes the listed calls of fs.rename fail (1 is the first) and lets every
// other call through, so a roll back can still put files back. The error is
// one a save does not try again, so each listed call fails the rename.
function failRenames(...calls: number[]) {
  const real = fs.rename;
  let count = 0;
  return vi
    .spyOn(fs, "rename")
    .mockImplementation((from, to) =>
      calls.includes(++count)
        ? Promise.reject(
            Object.assign(Error("fixture I/O error"), { code: "EIO" }),
          )
        : real(from, to),
    );
}
const card = (dir: string, id: string, group: string, shellName?: string) => ({
  id,
  label: id,
  group,
  absolutePath: dir,
  ...(shellName ? { shellName } : {}),
});
// Alpha holds a and b, Beta holds c and d; Beta is folded and purple, and
// shell integration is on, so a save writes three files.
async function grouped(dir: string) {
  const store = new Store(dir);
  await store.init();
  await store.save(
    {
      ...store.workspace,
      shellIntegration: true,
      launches: [
        card(dir, "a", "Alpha"),
        card(dir, "b", "Alpha"),
        card(dir, "c", "Beta", "sample-jump"),
        card(dir, "d", "Beta"),
      ],
    },
    await store.revision(),
  );
  await store.saveLayout({
    ...store.layout,
    foldedGroups: ["Beta"],
    groupColors: { Beta: "purple" },
  });
  return store;
}
const renamed = (store: Store) => ({
  ...store.workspace,
  launches: store.workspace.launches.map((l) =>
    l.group === "Beta" ? { ...l, group: "Delta" } : l,
  ),
});
const memory = (store: Store) =>
  structuredClone({
    workspace: store.workspace,
    layout: store.layout,
    registry: store.registry,
  });

test.each([
  [1, "workspace.json"],
  [2, "layout.json"],
  [3, "integrations/shortcuts.ps1"],
])(
  "a save that fails at write %i (%s) keeps nothing, and the same save works once the cause is gone",
  async (call) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-save-fails-"));
    try {
      const store = await grouped(dir);
      const files = await snapshot(dir),
        before = memory(store),
        revision = await store.revision();
      const failing = failRenames(call);
      try {
        await expect(store.save(renamed(store), revision)).rejects.toThrow(
          "fixture I/O error",
        );
      } finally {
        failing.mockRestore();
      }
      expect(await snapshot(dir)).toEqual(files);
      expect(memory(store)).toEqual(before);
      expect(await store.revision()).toBe(revision);
      await store.save(renamed(store), revision);
      const reopened = new Store(dir);
      await reopened.init();
      expect(reopened.workspace.launches.map((l) => l.group)).toEqual([
        "Alpha",
        "Alpha",
        "Delta",
        "Delta",
      ]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
);
test.each([
  [1, "workspace.json"],
  [2, "layout.json"],
  [3, "registry.yaml"],
])(
  "a profile import that fails at write %i (%s) keeps nothing, and the import works once the cause is gone",
  async (call) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-import-fails-"));
    const source = await fs.mkdtemp(path.join(os.tmpdir(), "fit-import-src-"));
    try {
      const other = new Store(source);
      await other.init();
      await other.save(
        { ...other.workspace, launches: [card(source, "e", "Gamma")] },
        await other.revision(),
      );
      await other.saveLayout({
        ...other.layout,
        groupColors: { Gamma: "teal" },
      });
      await other.saveRegistry(
        { ...other.registry, ranges: { sample: { start: 4100, end: 4199 } } },
        await other.revision(),
      );
      const exported = JSON.parse(JSON.stringify(await other.transfer()));
      const store = await grouped(dir);
      const files = await snapshot(dir),
        before = memory(store),
        revision = await store.revision();
      const failing = failRenames(call);
      try {
        await expect(store.replace(exported)).rejects.toThrow(
          "fixture I/O error",
        );
      } finally {
        failing.mockRestore();
      }
      expect(await snapshot(dir)).toEqual(files);
      expect(memory(store)).toEqual(before);
      expect(await store.revision()).toBe(revision);
      await store.replace(exported);
      const reopened = new Store(dir);
      await reopened.init();
      expect(reopened.workspace.launches.map((l) => l.id)).toEqual(["e"]);
      expect(reopened.layout.groupColors).toEqual({ Gamma: "teal" });
      expect(reopened.registry).toEqual(other.registry);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
      await fs.rm(source, { recursive: true, force: true });
    }
  },
);
test("a save whose temp file cannot be written leaves nothing behind", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-stage-fails-"));
  try {
    const store = await grouped(dir);
    const files = await snapshot(dir),
      before = memory(store),
      revision = await store.revision();
    const real = fs.writeFile;
    let count = 0;
    const full = vi
      .spyOn(fs, "writeFile")
      .mockImplementation((file, data, options) =>
        ++count === 2
          ? Promise.reject(
              Object.assign(Error("fixture disk full"), { code: "ENOSPC" }),
            )
          : real(file, data, options),
      );
    try {
      await expect(store.save(renamed(store), revision)).rejects.toThrow(
        "fixture disk full",
      );
    } finally {
      full.mockRestore();
    }
    expect(await snapshot(dir)).toEqual(files);
    expect(memory(store)).toEqual(before);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("when a file cannot be put back either, its backup is kept and the next save is refused as stale", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-double-fault-"));
  try {
    const store = await grouped(dir);
    const prior = await fs.readFile(path.join(dir, "workspace.json"), "utf8"),
      before = memory(store),
      revision = await store.revision(),
      backups = await fs.readdir(path.join(dir, "backups"));
    // Call 2 replaces layout.json; call 3 puts workspace.json back.
    const failing = failRenames(2, 3);
    try {
      await expect(store.save(renamed(store), revision)).rejects.toThrow(
        "fixture I/O error",
      );
    } finally {
      failing.mockRestore();
    }
    expect(memory(store)).toEqual(before);
    const kept = (await fs.readdir(path.join(dir, "backups"))).filter(
      (f) => !backups.includes(f),
    );
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatch(/^workspace\.json\./);
    expect(await fs.readFile(path.join(dir, "backups", kept[0]), "utf8")).toBe(
      prior,
    );
    expect((await fs.readdir(dir)).filter((f) => f.endsWith(".tmp"))).toEqual(
      [],
    );
    await expect(store.save(renamed(store), revision)).rejects.toThrow(
      "changed",
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
// Refuses renames onto the named profile files, as Windows does while another
// program holds the file open. For each file, refuse(n) gets the number of
// the rename onto it (1 is the first) and returns the error code to refuse it
// with, or nothing to let it through. calls counts the renames onto each file.
function refuseRenames(rules: Record<string, (n: number) => string | void>) {
  const real = fs.rename;
  const calls: Record<string, number> = {};
  const spy = vi.spyOn(fs, "rename").mockImplementation((from, to) => {
    const file = path.basename(String(to)),
      rule = rules[file];
    if (!rule) return real(from, to);
    calls[file] = (calls[file] ?? 0) + 1;
    const code = rule(calls[file]);
    return code
      ? Promise.reject(Object.assign(Error(`fixture ${code}`), { code }))
      : real(from, to);
  });
  return { calls, restore: () => spy.mockRestore() };
}
// Refuses the first `times` renames onto layout.json with `code`. The save
// tries a held file 6 times in all, so 5 refusals are within the bound.
const lockLayout = (times: number, code = "EPERM") =>
  refuseRenames({ "layout.json": (n) => (n <= times ? code : undefined) });
const temps = async (dir: string) =>
  (await fs.readdir(dir)).filter((f) => f.endsWith(".tmp"));

// Each code a rename onto a held file can be refused with on Windows.
test.each(["EPERM", "EACCES", "EBUSY"])(
  "a layout save lands when layout.json is held open for a moment (%s)",
  async (code) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-held-layout-"));
    try {
      const store = await grouped(dir);
      const next = { ...store.layout, groupColors: { Beta: "teal" } };
      const lock = lockLayout(5, code);
      try {
        await store.saveLayout(next);
      } finally {
        lock.restore();
      }
      expect(lock.calls["layout.json"]).toBe(6);
      const saved = JSON.parse(
        await fs.readFile(path.join(dir, "layout.json"), "utf8"),
      );
      expect(saved.groupColors).toEqual({ Beta: "teal" });
      expect(store.layout.groupColors).toEqual({ Beta: "teal" });
      expect(await temps(dir)).toEqual([]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
);
test("a configuration save lands when layout.json is held open for a moment", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-held-save-"));
  try {
    const store = await grouped(dir);
    const lock = lockLayout(5);
    try {
      await store.save(renamed(store), await store.revision());
    } finally {
      lock.restore();
    }
    const reopened = new Store(dir);
    await reopened.init();
    expect(reopened.workspace.launches.map((l) => l.group)).toEqual([
      "Alpha",
      "Alpha",
      "Delta",
      "Delta",
    ]);
    expect(reopened.layout).toEqual(store.layout);
    expect(await temps(dir)).toEqual([]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test.each(["save", "saveLayout"] as const)(
  "a %s that finds layout.json still held after the retries keeps nothing",
  async (kind) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-held-long-"));
    try {
      const store = await grouped(dir);
      const files = await snapshot(dir),
        before = memory(store),
        revision = await store.revision();
      const attempt = () =>
        kind === "save"
          ? store.save(renamed(store), revision)
          : store.saveLayout({ ...store.layout, groupColors: {} });
      const lock = lockLayout(6);
      try {
        await expect(attempt()).rejects.toThrow("fixture EPERM");
      } finally {
        lock.restore();
      }
      expect(lock.calls["layout.json"]).toBe(6);
      expect(await snapshot(dir)).toEqual(files);
      expect(memory(store)).toEqual(before);
      expect(await store.revision()).toBe(revision);
      await attempt();
      expect(await snapshot(dir)).not.toEqual(files);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
);
test("a rename refused for another reason than a held file is not tried again", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-no-retry-"));
  try {
    const store = await grouped(dir);
    const files = await snapshot(dir);
    const full = refuseRenames({ "layout.json": () => "ENOSPC" });
    try {
      await expect(
        store.saveLayout({ ...store.layout, groupColors: {} }),
      ).rejects.toThrow("fixture ENOSPC");
    } finally {
      full.restore();
    }
    expect(full.calls["layout.json"]).toBe(1);
    expect(await snapshot(dir)).toEqual(files);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("a file held open for a moment while a failed save puts it back is still put back", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-held-putback-"));
  try {
    const store = await grouped(dir);
    const files = await snapshot(dir),
      before = memory(store),
      revision = await store.revision();
    // layout.json cannot be replaced, so workspace.json is put back; its
    // second rename is that put-back, and it is refused twice.
    const refused = refuseRenames({
      "layout.json": () => "EIO",
      "workspace.json": (n) => (n === 2 || n === 3 ? "EPERM" : undefined),
    });
    try {
      await expect(store.save(renamed(store), revision)).rejects.toThrow(
        "fixture EIO",
      );
    } finally {
      refused.restore();
    }
    expect(refused.calls).toEqual({ "layout.json": 1, "workspace.json": 4 });
    expect(await snapshot(dir)).toEqual(files);
    expect(memory(store)).toEqual(before);
    await store.save(renamed(store), revision);
    expect(store.workspace.launches.map((l) => l.group)).toContain("Delta");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
// The first save the app makes for each profile file.
const firstSave = {
  "workspace.json": async (store: Store) =>
    store.save(
      { ...store.workspace, setupComplete: true },
      await store.revision(),
    ),
  "layout.json": (store: Store) => store.saveLayout(newLayout()),
  "registry.yaml": async (store: Store) =>
    store.saveRegistry(newRegistry(), await store.revision()),
};
const profileFiles = Object.keys(firstSave) as (keyof typeof firstSave)[];
// A profile file that cannot be read is copied to backups/ at start, before
// any save can replace it, and the message names the file and the copy.
for (const file of profileFiles)
  test(`an unreadable ${file} is copied at start, and the copy outlives the first save`, async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-unreadable-"));
    try {
      const broken = "{broken: [";
      await fs.writeFile(path.join(dir, file), broken);
      const store = new Store(dir);
      await store.init();
      const kept = await fs.readdir(path.join(dir, "backups"));
      expect(kept).toHaveLength(1);
      expect(kept[0].startsWith(file + ".")).toBe(true);
      expect(kept[0].endsWith(".bak")).toBe(true);
      const copy = path.join(dir, "backups", kept[0]);
      const message =
        `Launchpad could not read ${file}, so it started with a new one. ` +
        `A copy of the file it could not read is kept at ${copy}.`;
      expect(store.warnings).toEqual([message]);
      expect(await fs.readFile(copy, "utf8")).toBe(broken);
      expect(await fs.readFile(path.join(dir, file), "utf8")).toBe(broken);
      await firstSave[file](store);
      expect(await fs.readFile(path.join(dir, file), "utf8")).not.toBe(broken);
      expect(await fs.readFile(copy, "utf8")).toBe(broken);
      expect(store.warnings).toEqual([message]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
for (const file of ["workspace.json", "registry.yaml"] as const)
  test(`a ${file} changed outside Launchpad that cannot be read keeps the settings, and a save copies it first`, async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-outside-"));
    try {
      const store = new Store(dir);
      await store.init();
      const workspace = { ...store.workspace, setupComplete: true };
      await store.save(workspace, await store.revision());
      const registry = store.registry;
      const before = await fs.readdir(path.join(dir, "backups"));
      const broken = "{broken: [";
      await fs.writeFile(path.join(dir, file), broken);
      await store.refresh();
      await store.refresh();
      expect(store.warnings).toEqual([
        `${file} was changed outside Launchpad, and Launchpad cannot read it. ` +
          "Launchpad keeps using the settings it had. When you save, Launchpad " +
          `writes them over ${file} and first keeps a copy of the changed file ` +
          `in ${path.join(dir, "backups")}.`,
      ]);
      expect(store.workspace).toEqual(workspace);
      expect(store.registry).toEqual(registry);
      await firstSave[file](store);
      // The file is replaced now, so the warning about it is gone.
      expect(store.warnings).toEqual([]);
      const kept = (await fs.readdir(path.join(dir, "backups"))).filter(
        (f) => !before.includes(f) && f.startsWith(file + "."),
      );
      expect(kept).toHaveLength(1);
      expect(
        await fs.readFile(path.join(dir, "backups", kept[0]), "utf8"),
      ).toBe(broken);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
for (const file of profileFiles)
  test(`a ${file} that cannot be opened at all starts new, and no save replaces it`, async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-unopenable-"));
    try {
      // The file is there, but the system refuses to open it, as Windows
      // does for a file another program holds locked.
      const location = path.join(dir, file);
      const original = "fixture bytes Launchpad may not open";
      await fs.writeFile(location, original);
      const read = fs.readFile;
      const denied = vi
        .spyOn(fs, "readFile")
        .mockImplementation(((
          target: Parameters<typeof read>[0],
          ...rest: unknown[]
        ) =>
          target === location
            ? Promise.reject(
                Object.assign(new Error("fixture denied"), { code: "EACCES" }),
              )
            : (read as (...a: unknown[]) => unknown)(
                target,
                ...rest,
              )) as typeof read);
      const message =
        `Launchpad could not open ${file}, so it started with a new one. ` +
        "The file is left as it is, and Launchpad saves nothing over it " +
        "while it cannot open it.";
      const store = new Store(dir);
      try {
        await store.init();
        expect(store.warnings).toEqual([message]);
        await expect(firstSave[file](store)).rejects.toThrow("fixture denied");
      } finally {
        denied.mockRestore();
      }
      expect(await fs.readFile(location, "utf8")).toBe(original);
      expect(store.warnings).toEqual([message]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
