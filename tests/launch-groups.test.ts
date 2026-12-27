import { test, expect } from "vitest";
import {
  DEFAULT_GROUP_NAME,
  followCards,
  newGroupName,
  placeCard,
  placeCards,
  pruneGroupState,
  recasedGroups,
  renameBoardGroup,
  renameTarget,
  type GroupBoard,
  type MyOrder,
} from "../src/shared/launch-groups";
import { LayoutSchema } from "../src/shared/schema";

// These call the operations that the five places call (Add/Edit, the
// project guide, a rename on the header, a drag and the PowerShell import),
// so each rule is tested once, where it is kept.

const card = (id: string, group: string) => ({ id, group });
const CARDS = [
  card("a", "Alpha"),
  card("b", "Alpha"),
  card("c", "Beta"),
  card("e", "Gamma"),
];
const ORDER: MyOrder = [
  { key: "Alpha", ids: ["a", "b"] },
  { key: "Beta", ids: ["c"] },
  { key: "Gamma", ids: ["e"] },
];
const BOARD: GroupBoard = {
  order: ORDER,
  layout: LayoutSchema.parse({
    schemaVersion: 1,
    foldedGroups: ["Alpha", "Gamma"],
    groupColors: { Alpha: "teal", Beta: "purple", Gamma: "amber" },
  }),
};
const ids = (order: MyOrder) => order.map((s) => [s.key, ...s.ids]);
const groupOf = (launches: { id: string; group: string }[], id: string) =>
  launches.find((x) => x.id === id)!.group;

// The name rule

test("a group typed in Add in another case joins the existing group, and the board has one such group", () => {
  expect(groupOf(placeCard(CARDS, card("n", "alpha")), "n")).toBe("Alpha");
  expect(groupOf(placeCard(CARDS, card("n", "  ALPHA ")), "n")).toBe("Alpha");
  const added = placeCard(CARDS, card("n", "alpha"));
  expect(added.slice(0, 4)).toEqual(CARDS);
  expect(ids(followCards(BOARD, added).order)).toEqual([
    ["Alpha", "a", "b", "n"],
    ["Beta", "c"],
    ["Gamma", "e"],
  ]);
});

test("a group typed in Edit in another case joins the existing group", () => {
  const edited = placeCard(CARDS, card("c", "alpha"));
  expect(edited.map((x) => x.id)).toEqual(["a", "b", "c", "e"]);
  expect(groupOf(edited, "c")).toBe("Alpha");
  expect(ids(followCards(BOARD, edited).order)).toEqual([
    ["Alpha", "a", "b", "c"],
    ["Gamma", "e"],
  ]);
});

test("a name that matches no group starts a new group, trimmed; an empty one gets the default group", () => {
  expect(groupOf(placeCard(CARDS, card("n", "  Delta ")), "n")).toBe("Delta");
  expect(groupOf(placeCard(CARDS, card("n", "  ")), "n")).toBe(
    DEFAULT_GROUP_NAME,
  );
});

test("the edited card's own group does not count, so a lone card can change the case of its group", () => {
  expect(groupOf(placeCard(CARDS, card("e", "gamma")), "e")).toBe("gamma");
  // b is still in Alpha, so a stays in Alpha.
  expect(groupOf(placeCard(CARDS, card("a", "alpha")), "a")).toBe("Alpha");
});

test("the project guide's card joins My projects in any capitals", () => {
  const launches = [...CARDS, card("m", "my projects")];
  const placed = placeCard(launches, card("n", DEFAULT_GROUP_NAME));
  expect(groupOf(placed, "n")).toBe("my projects");
});

test("a name typed on a header renames the group, joins a group it matches apart from case, or does nothing", () => {
  const keys = ORDER.map((s) => s.key);
  expect(renameTarget(keys, "Alpha", "beta")).toEqual({
    to: "Beta",
    join: true,
  });
  expect(renameTarget(keys, "Alpha", " ALPHA ")).toEqual({
    to: "ALPHA",
    join: false,
  });
  expect(renameTarget(keys, "Alpha", " Delta ")).toEqual({
    to: "Delta",
    join: false,
  });
  expect(renameTarget(keys, "Alpha", "  ")).toBeNull();
  expect(renameTarget(keys, "Alpha", "Alpha ")).toBeNull();
});

test("a group started on the new-group strip matches no group, also not in other capitals", () => {
  expect(newGroupName(["Alpha"])).toBe("New group");
  expect(newGroupName(["new group"])).toBe("New group 2");
  expect(newGroupName(["NEW GROUP", "new group 2"])).toBe("New group 3");
});

test("imported cards join a group they match apart from case, and categories in one import that differ in case give one group, spelled as the first", () => {
  const imported = placeCards(CARDS, [
    card("n1", "alpha"),
    card("n2", "Delta"),
    card("n3", "DELTA"),
  ]);
  expect(imported.map((x) => [x.id, x.group])).toEqual([
    ["a", "Alpha"],
    ["b", "Alpha"],
    ["c", "Beta"],
    ["e", "Gamma"],
    ["n1", "Alpha"],
    ["n2", "Delta"],
    ["n3", "Delta"],
  ]);
  // The cards that exist do not change.
  CARDS.forEach((x, i) => expect(imported[i]).toBe(x));
  expect(ids(followCards(BOARD, imported).order)).toEqual([
    ["Delta", "n2", "n3"],
    ["Alpha", "a", "b", "n1"],
    ["Beta", "c"],
    ["Gamma", "e"],
  ]);
});

test("groups that already differ only in case stay two groups", () => {
  const launches = [card("a", "Beta"), card("b", "beta")];
  const order: MyOrder = [
    { key: "Beta", ids: ["a"] },
    { key: "beta", ids: ["b"] },
  ];
  const placed = placeCards(launches, [card("n", "BETA")]);
  expect(placed.slice(0, 2)).toEqual(launches);
  const board = followCards({ order, layout: BOARD.layout }, placed);
  expect(board.order.map((s) => s.key)).toEqual(["Beta", "beta"]);
});

// The state of a group

test("a rename keeps the group's place, fold and colour under the new name", () => {
  const next = renameBoardGroup(BOARD, "Gamma", "Delta");
  expect(ids(next.order)).toEqual([
    ["Alpha", "a", "b"],
    ["Beta", "c"],
    ["Delta", "e"],
  ]);
  expect(next.layout.foldedGroups).toEqual(["Alpha", "Delta"]);
  expect(next.layout.groupColors).toEqual({
    Alpha: "teal",
    Beta: "purple",
    Delta: "amber",
  });
  // A middle group keeps its place too; a rename starts no group.
  expect(ids(renameBoardGroup(BOARD, "Beta", "Delta").order)).toEqual([
    ["Alpha", "a", "b"],
    ["Delta", "c"],
    ["Gamma", "e"],
  ]);
});

// Moved from tests/launch-layout.test.ts with renameGroup, which is now
// part of renameBoardGroup.
test("a rename keeps the group's place; the name of another group joins the two", () => {
  const order: MyOrder = [
    { key: "Alpha", ids: ["a", "b"] },
    { key: "Beta", ids: ["c"] },
    { key: "Gamma", ids: ["d"] },
  ];
  const board = { order, layout: BOARD.layout };
  expect(ids(renameBoardGroup(board, "Beta", "Delta").order)).toEqual([
    ["Alpha", "a", "b"],
    ["Delta", "c"],
    ["Gamma", "d"],
  ]);
  expect(ids(renameBoardGroup(board, "Alpha", "Gamma").order)).toEqual([
    ["Beta", "c"],
    ["Gamma", "d", "a", "b"],
  ]);
});

test("a join keeps the joined group's place, fold and colour, puts the joining cards at its end and forgets the other name", () => {
  const next = renameBoardGroup(BOARD, "Alpha", "Gamma");
  expect(ids(next.order)).toEqual([
    ["Beta", "c"],
    ["Gamma", "e", "a", "b"],
  ]);
  expect(next.layout.foldedGroups).toEqual(["Gamma"]);
  expect(next.layout.groupColors).toEqual({ Beta: "purple", Gamma: "amber" });
});

test("a case-only change of a group's only card keeps its place, fold and colour and starts no group", () => {
  const next = followCards(BOARD, placeCard(CARDS, card("e", "gamma")));
  expect(ids(next.order)).toEqual([
    ["Alpha", "a", "b"],
    ["Beta", "c"],
    ["gamma", "e"],
  ]);
  expect(next.layout.foldedGroups).toEqual(["Alpha", "gamma"]);
  expect(next.layout.groupColors).toEqual({
    Alpha: "teal",
    Beta: "purple",
    gamma: "amber",
  });
});

test("a card moved to an existing group goes to its end, and a group that loses its last card is forgotten", () => {
  const moved = CARDS.map((x) => (x.id === "e" ? card("e", "Beta") : x));
  const next = followCards(BOARD, moved);
  expect(ids(next.order)).toEqual([
    ["Alpha", "a", "b"],
    ["Beta", "c", "e"],
  ]);
  expect(next.layout.foldedGroups).toEqual(["Alpha"]);
  expect(next.layout.groupColors).toEqual({ Alpha: "teal", Beta: "purple" });
});

test("a group that a card starts is first on the board", () => {
  const next = followCards(BOARD, placeCard(CARDS, card("n", "Delta")));
  expect(ids(next.order)[0]).toEqual(["Delta", "n"]);
  expect(next.order).toHaveLength(4);
});

test("the layout keeps no fold and no colour for a group no card has", () => {
  const pruned = pruneGroupState(BOARD.layout, [card("a", "Alpha")]);
  expect(pruned.foldedGroups).toEqual(["Alpha"]);
  expect(pruned.groupColors).toEqual({ Alpha: "teal" });
  expect(pruneGroupState(BOARD.layout, CARDS)).toBe(BOARD.layout);
});

test("a group whose cards now have its name in other capitals is a case-only rename", () => {
  expect(recasedGroups(["alpha", "Beta"], ["Alpha", "Beta"])).toEqual([
    ["alpha", "Alpha"],
  ]);
  // One key per card: a group with several cards counts once.
  expect(recasedGroups(["alpha"], ["Alpha", "Alpha"])).toEqual([
    ["alpha", "Alpha"],
  ]);
  // A really different name, unchanged keys and a removed group are not.
  expect(recasedGroups(["alpha"], ["Gamma"])).toEqual([]);
  expect(recasedGroups(["Alpha", "Beta"], ["Alpha", "Beta"])).toEqual([]);
  expect(recasedGroups(["Alpha", "Beta"], ["Beta"])).toEqual([]);
  // Ambiguous: two old or two new keys match apart from case.
  expect(recasedGroups(["alpha", "ALPHA"], ["Alpha"])).toEqual([]);
  expect(recasedGroups(["alpha"], ["Alpha", "ALPHA"])).toEqual([]);
});
