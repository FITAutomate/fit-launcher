import { expect, test } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  containingRoot,
  removeRoot,
  rootCardPaths,
  rootCards,
} from "../src/shared/root-cards";
import { folderKey } from "../src/main/discovery";
import { WorkspaceSchema, type Workspace } from "../src/shared/schema";

const roots = [
  { id: "alpha", path: "C:\\Work\\Alpha", depth: 4 },
  { id: "beta", path: "D:/Sample/Beta/", depth: 4 },
  { id: "inner", path: "C:\\Work\\Alpha\\Inner", depth: 4 },
];

function workspace(): Workspace {
  return WorkspaceSchema.parse({
    schemaVersion: 1,
    roots,
    launches: [
      { id: "a1", label: "One", rootId: "alpha", relativePath: "one" },
      { id: "o1", label: "Outside", absolutePath: "E:\\Elsewhere\\x" },
      { id: "a2", label: "Two", absolutePath: "c:\\work\\ALPHA\\two" },
      { id: "i1", label: "Inner", absolutePath: "C:\\Work\\Alpha\\Inner\\x" },
      { id: "a3", label: "Deep", rootId: "alpha", relativePath: "Inner\\y" },
      { id: "b1", label: "Beta", rootId: "beta", relativePath: "." },
      { id: "b2", label: "Slash", absolutePath: "d:\\sample\\beta\\z" },
      { id: "n1", label: "Near", absolutePath: "C:\\Work\\Alphabet\\x" },
      { id: "a4", label: "Root", absolutePath: "C:/Work/Alpha/" },
    ],
  });
}
const ids = (cards: { id: string }[]) => cards.map((c) => c.id);

test("a folder belongs to the deepest root that holds it, ignoring case and slashes", () => {
  expect(containingRoot(roots, "c:\\work\\ALPHA\\Repo")).toEqual({
    root: roots[0],
    relativePath: "Repo",
  });
  expect(containingRoot(roots, "C:/Work/Alpha/Inner/Deep/App")).toEqual({
    root: roots[2],
    relativePath: "Deep/App",
  });
  expect(containingRoot(roots, "d:\\sample\\beta")).toEqual({
    root: roots[1],
    relativePath: ".",
  });
  expect(containingRoot(roots, "D:\\Sample\\Beta\\Web\\")?.root.id).toBe(
    "beta",
  );
  expect(containingRoot(roots, "C:\\Work\\Alphabet")).toBeUndefined();
  expect(containingRoot(roots, "C:\\Work")).toBeUndefined();
});

test("a root's cards are its own cards and the plain bookmarks it is the deepest root of", () => {
  const ws = workspace();
  expect(ids(rootCards(ws, "alpha"))).toEqual(["a1", "a2", "a3", "a4"]);
  expect(ids(rootCards(ws, "inner"))).toEqual(["i1"]);
  expect(ids(rootCards(ws, "beta"))).toEqual(["b1", "b2"]);
  expect(ids(rootCards(ws, "missing"))).toEqual([]);
});

test("keep turns the root's cards into bookmarks of the same folders and changes nothing else", () => {
  const ws = workspace();
  const kept = removeRoot(ws, "alpha", "keep");
  expect(kept.roots.map((r) => r.id)).toEqual(["beta", "inner"]);
  expect(ids(kept.launches)).toEqual(ids(ws.launches));
  const byId = Object.fromEntries(kept.launches.map((l) => [l.id, l]));
  expect(byId.a1).toEqual({
    id: "a1",
    label: "One",
    group: "My projects",
    absolutePath: "C:\\Work\\Alpha\\one",
  });
  expect(byId.a3.absolutePath).toBe("C:\\Work\\Alpha\\Inner\\y");
  for (const id of ["o1", "a2", "i1", "b1", "b2", "n1", "a4"])
    expect(byId[id]).toEqual(ws.launches.find((l) => l.id === id));
  const beta = removeRoot(ws, "beta", "keep").launches.find(
    (l) => l.id === "b1",
  );
  expect(beta).toMatchObject({ absolutePath: "D:/Sample/Beta\\." });
  expect(beta?.rootId).toBeUndefined();
});

test("remove takes only the root's cards off and keeps the order of the rest", () => {
  const ws = workspace();
  const removed = removeRoot(ws, "alpha", "remove");
  expect(removed.roots.map((r) => r.id)).toEqual(["beta", "inner"]);
  expect(ids(removed.launches)).toEqual(["o1", "i1", "b1", "b2", "n1"]);
  expect(ids(removeRoot(ws, "inner", "remove").launches)).toEqual([
    "a1",
    "o1",
    "a2",
    "a3",
    "b1",
    "b2",
    "n1",
    "a4",
  ]);
  expect(removeRoot(ws, "missing", "remove")).toBe(ws);
});

// A second name for one folder: P: is a subst drive for C:\Work (fictional).
function linked(): Workspace {
  return WorkspaceSchema.parse({
    schemaVersion: 1,
    roots: [
      { id: "p", path: "P:\\projects", depth: 4 },
      { id: "deep", path: "P:\\projects\\invoices", depth: 4 },
      { id: "work", path: "C:\\Work", depth: 4 },
    ],
    launches: [
      {
        id: "inv",
        label: "Invoices",
        absolutePath: "C:\\Work\\projects\\ledger",
      },
      { id: "typed", label: "Typed", absolutePath: "P:\\projects\\a" },
      { id: "lost", label: "Lost", absolutePath: "Q:\\nowhere" },
    ],
  });
}
const linkedKeys = new Map([
  ["P:\\projects", "c:\\work\\projects"],
  ["P:\\projects\\invoices", "c:\\work\\projects\\invoices"],
  ["C:\\Work\\projects\\ledger", "c:\\work\\projects\\ledger"],
  ["P:\\projects\\a", "c:\\work\\projects\\a"],
]);

test("with folder keys, a bookmark that reaches a root's folder by another path is one of its cards", () => {
  const ws = linked();
  // Without keys: the typed path puts the card under C:\Work.
  expect(ids(rootCards(ws, "p"))).toEqual(["typed"]);
  // Typed C:\Work holds it, and the typed compare always wins.
  expect(ids(rootCards(ws, "p", linkedKeys))).toEqual(["typed"]);
  const noWork = { ...ws, roots: ws.roots.filter((r) => r.id !== "work") };
  expect(ids(rootCards(noWork, "p"))).toEqual(["typed"]);
  expect(ids(rootCards(noWork, "p", linkedKeys))).toEqual(["inv", "typed"]);
  // A card that no key holds matches no root, and nothing throws.
  expect(ids(rootCards(noWork, "deep", linkedKeys))).toEqual([]);
  expect(ids(rootCards(noWork, "p", new Map()))).toEqual(["typed"]);
  expect(ids(removeRoot(noWork, "p", "remove", linkedKeys).launches)).toEqual([
    "lost",
  ]);
  expect(removeRoot(noWork, "p", "keep").launches).toEqual(noWork.launches);
  expect(rootCardPaths(noWork)).toEqual([
    "P:\\projects",
    "P:\\projects\\invoices",
    "C:\\Work\\projects\\ledger",
    "P:\\projects\\a",
    "Q:\\nowhere",
  ]);
});

test("with folder keys, the deepest root by key holds the bookmark", () => {
  const ws = linked();
  ws.roots = ws.roots.filter((r) => r.id !== "work");
  ws.launches[0].absolutePath = "C:\\Work\\projects\\invoices\\x";
  const keys = new Map(linkedKeys);
  keys.set(
    "C:\\Work\\projects\\invoices\\x",
    "c:\\work\\projects\\invoices\\x",
  );
  expect(ids(rootCards(ws, "deep", keys))).toEqual(["inv"]);
  expect(ids(rootCards(ws, "p", keys))).toEqual(["typed"]);
});

test("an empty key map gives the same cards as none", () => {
  const ws = workspace();
  for (const id of ["alpha", "inner", "beta", "missing"])
    expect(rootCards(ws, id, new Map())).toEqual(rootCards(ws, id));
  expect(removeRoot(ws, "alpha", "remove", new Map())).toEqual(
    removeRoot(ws, "alpha", "remove"),
  );
});

test("a card through a junction or symbolic link to a root's folder is its card, both ways round", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fit-root-cards-"));
  try {
    const real = path.join(dir, "Real"),
      alias = path.join(dir, "Alias");
    await fs.mkdir(path.join(real, "projects", "invoices"), {
      recursive: true,
    });
    // A junction on Windows, a symbolic link elsewhere.
    await fs.symlink(real, alias, "junction");
    const keysFor = async (ws: Workspace) =>
      new Map(
        await Promise.all(
          rootCardPaths(ws).map(async (p) => [p, await folderKey(p)] as const),
        ),
      );
    for (const [rootBase, cardBase] of [
      [alias, real],
      [real, alias],
    ]) {
      const ws = WorkspaceSchema.parse({
        schemaVersion: 1,
        roots: [{ id: "r", path: path.join(rootBase, "projects"), depth: 4 }],
        launches: [
          {
            id: "inv",
            label: "Invoices",
            absolutePath: path.join(cardBase, "projects", "invoices"),
          },
          { id: "out", label: "Outside", absolutePath: dir },
        ],
      });
      const keys = await keysFor(ws);
      expect(ids(rootCards(ws, "r"))).toEqual([]);
      expect(ids(rootCards(ws, "r", keys))).toEqual(["inv"]);
      expect(ids(removeRoot(ws, "r", "remove", keys).launches)).toEqual([
        "out",
      ]);
    }
    // Add directory refuses a second path by this equality.
    expect(await folderKey(path.join(alias, "projects"))).toBe(
      await folderKey(path.join(real, "projects")),
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
