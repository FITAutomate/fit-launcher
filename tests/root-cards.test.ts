import { expect, test } from "vitest";
import {
  containingRoot,
  removeRoot,
  rootCards,
} from "../src/shared/root-cards";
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
