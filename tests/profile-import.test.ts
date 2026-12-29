import { test, expect } from "vitest";
import os from "node:os";
import path from "node:path";
import { ZodError } from "zod";
import { createProfileImport } from "../src/main/profile";
import { newLayout, newRegistry, newWorkspace } from "../src/shared/schema";

// The profile import's checks with fakes in place of the file dialog, the
// file, the store and the Start with Windows switch. Every fake writes to one
// list, so a test sees the order of steps. The profile is fictional.

const ROOT = path.resolve(os.tmpdir(), "fictional-root");
const profile = () => ({
  schemaVersion: 1,
  workspace: {
    ...newWorkspace(),
    roots: [{ id: "root", path: ROOT, depth: 4 }],
    launches: [
      {
        id: "entry",
        label: "sample entry",
        group: "Samples",
        rootId: "root",
        relativePath: ".",
      },
    ],
    externalRegistry: "fictional-registry.yaml",
  },
  layout: newLayout(),
  registry: newRegistry(),
});
const FIRST = "Choose and preview a profile first.";

function setup(
  options: {
    picks?: { canceled: boolean; filePaths: string[] }[];
    file?: (file: string) => Promise<string>;
    revisions?: string[];
    replace?: () => Promise<void>;
  } = {},
) {
  const events: string[] = [];
  const replaced: unknown[] = [];
  const picks = [...(options.picks ?? [])];
  const revisions = [...(options.revisions ?? ["r1", "r1", "r1", "r1"])];
  const flow = createProfileImport({
    pick: async () => {
      events.push("pick");
      return picks.shift() ?? { canceled: false, filePaths: ["profile.json"] };
    },
    read: async (file) => {
      events.push(`read:${file}`);
      return options.file ? options.file(file) : JSON.stringify(profile());
    },
    store: {
      revision: async () => {
        events.push("revision");
        const value = revisions.shift();
        if (value === undefined) throw Error("The test ran out of revisions.");
        return value;
      },
      replace: async (input) => {
        events.push("replace");
        replaced.push(input);
        if (options.replace) await options.replace();
      },
    },
    disableStartup: () => events.push("disableStartup"),
  });
  return { flow, events, replaced };
}

test("apply without a preview is refused and replaces nothing", async () => {
  const { flow, events } = setup();
  await expect(flow.apply()).rejects.toHaveProperty("message", FIRST);
  expect(events).toEqual([]);
});

test("a cancelled file dialog gives nothing and drops the preview before it", async () => {
  const { flow, events } = setup({
    picks: [
      { canceled: false, filePaths: ["profile.json"] },
      { canceled: true, filePaths: [] },
    ],
  });
  expect(await flow.preview()).not.toBeNull();
  await expect(flow.preview()).resolves.toBeNull();
  await expect(flow.apply()).rejects.toHaveProperty("message", FIRST);
  expect(events).toEqual(["pick", "read:profile.json", "revision", "pick"]);
});

test("a file that cannot be read, is not JSON or is not a valid profile gives its error and no preview", async () => {
  const broken = profile();
  broken.workspace.roots[0].path = "relative-folder";
  const files: [
    () => Promise<string>,
    (failure: Promise<unknown>) => Promise<void>,
  ][] = [
    [
      () => Promise.reject(Error("The file is gone.")),
      (f) => expect(f).rejects.toHaveProperty("message", "The file is gone."),
    ],
    [
      async () => "{ not json",
      (f) => expect(f).rejects.toBeInstanceOf(SyntaxError),
    ],
    [
      async () => JSON.stringify(broken),
      (f) =>
        expect(f).rejects.toHaveProperty(
          "message",
          "Scan roots must be absolute folders.",
        ),
    ],
    [
      async () => JSON.stringify({ ...profile(), schemaVersion: 99 }),
      (f) => expect(f).rejects.toBeInstanceOf(ZodError),
    ],
  ];
  for (const [other, fails] of files) {
    const { flow, events } = setup({
      picks: [
        { canceled: false, filePaths: ["profile.json"] },
        { canceled: false, filePaths: ["other.json"] },
      ],
      file: async (file) =>
        file === "other.json" ? other() : JSON.stringify(profile()),
    });
    // A good preview first: the failed one after it must drop it.
    await flow.preview();
    await fails(flow.preview());
    await expect(flow.apply()).rejects.toHaveProperty("message", FIRST);
    expect(events).toEqual([
      "pick",
      "read:profile.json",
      "revision",
      "pick",
      "read:other.json",
    ]);
  }
});

test("the summary says what will be replaced", async () => {
  const { flow } = setup();
  await expect(flow.preview()).resolves.toEqual({
    summary: `Replace this profile with 1 shortcuts, 1 scan roots and 0 local assignments.\nRoots: ${ROOT}.\nConnected source: fictional-registry.yaml (disabled after import).\nExisting entries are replaced, not merged. Current data will be backed up. Startup and shell integration start disabled. Review/edit scan roots in Settings after import.`,
  });
  const empty = setup({
    file: async () =>
      JSON.stringify({
        schemaVersion: 1,
        workspace: newWorkspace(),
        layout: newLayout(),
        registry: newRegistry(),
      }),
  });
  await expect(empty.flow.preview()).resolves.toEqual({
    summary:
      "Replace this profile with 0 shortcuts, 0 scan roots and 0 local assignments.\nRoots: none.\nConnected source: none (disabled after import).\nExisting entries are replaced, not merged. Current data will be backed up. Startup and shell integration start disabled. Review/edit scan roots in Settings after import.",
  });
});

test("a profile that changed since the preview is refused and replaces nothing", async () => {
  const { flow, events } = setup({ revisions: ["r1", "r2"] });
  await flow.preview();
  await expect(flow.apply()).rejects.toHaveProperty(
    "message",
    "Profile changed. Preview the import again.",
  );
  expect(events).not.toContain("replace");
  expect(events).not.toContain("disableStartup");
});

test("apply replaces the profile with the previewed one, then turns Start with Windows off, once", async () => {
  const { flow, events, replaced } = setup();
  await flow.preview();
  await flow.apply();
  expect(events).toEqual([
    "pick",
    "read:profile.json",
    "revision",
    "revision",
    "replace",
    "disableStartup",
  ]);
  expect(replaced).toEqual([profile()]);
  await expect(flow.apply()).rejects.toHaveProperty("message", FIRST);
  expect(events.filter((x) => x === "replace")).toHaveLength(1);
});

test("a replace that fails leaves Start with Windows alone and uses the preview up", async () => {
  const { flow, events } = setup({
    replace: () => Promise.reject(Error("The disk is full.")),
  });
  await flow.preview();
  await expect(flow.apply()).rejects.toHaveProperty(
    "message",
    "The disk is full.",
  );
  expect(events).not.toContain("disableStartup");
  await expect(flow.apply()).rejects.toHaveProperty("message", FIRST);
});
