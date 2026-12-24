import { test, expect, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/main/store";
import { validateTransfer } from "../src/main/profile";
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
    const replacement = vi
      .spyOn(fs, "rename")
      .mockRejectedValueOnce(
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
