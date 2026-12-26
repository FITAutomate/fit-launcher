import { test, expect } from "vitest";
import {
  pruneGroupState,
  recasedGroups,
  renameGroupState,
  typedGroup,
} from "../src/shared/launch-groups";
import {
  reconcile,
  renameGroup,
  type MyOrder,
} from "../src/renderer/launch-layout";
import { newLayout, type Layout } from "../src/shared/schema";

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
const ids = (order: MyOrder) => order.map((s) => [s.key, ...s.ids]);

test("a group typed in Add in another case joins the existing group, and the board has one such group", () => {
  expect(typedGroup(CARDS, "alpha")).toBe("Alpha");
  expect(typedGroup(CARDS, "  ALPHA ")).toBe("Alpha");
  const added = [...CARDS, card("n", typedGroup(CARDS, "alpha"))];
  expect(ids(reconcile(ORDER, added))).toEqual([
    ["Alpha", "a", "b", "n"],
    ["Beta", "c"],
    ["Gamma", "e"],
  ]);
});

test("a group typed in Edit in another case joins the existing group", () => {
  expect(typedGroup(CARDS, "alpha", "c")).toBe("Alpha");
  const edited = CARDS.map((x) =>
    x.id === "c" ? card("c", typedGroup(CARDS, "alpha", "c")) : x,
  );
  expect(ids(reconcile(ORDER, edited))).toEqual([
    ["Alpha", "a", "b", "c"],
    ["Gamma", "e"],
  ]);
});

test("a name that matches no group starts a new group, trimmed", () => {
  expect(typedGroup(CARDS, "  Delta ")).toBe("Delta");
});

test("the edited card's own group does not count, so a lone card can change the case of its group", () => {
  expect(typedGroup(CARDS, "gamma", "e")).toBe("gamma");
  // b is still in Alpha, so a stays in Alpha.
  expect(typedGroup(CARDS, "alpha", "a")).toBe("Alpha");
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

test("editing a group's only card to its name in other capitals keeps the group's place, fold and colour", () => {
  // What the board does when the cards change (Launch.tsx).
  const update = (order: MyOrder, layout: Layout, cards: typeof CARDS) => {
    for (const [from, to] of recasedGroups(
      order.map((s) => s.key),
      cards.map((x) => x.group),
    )) {
      order = renameGroup(order, from, to);
      layout = renameGroupState(layout, from, to, false);
    }
    order = reconcile(order, cards);
    return { order, layout: pruneGroupState(layout, cards) };
  };
  const layout = {
    ...newLayout(),
    foldedGroups: ["Gamma"],
    groupColors: { Gamma: "teal" },
  };
  const edited = CARDS.map((x) =>
    x.id === "e" ? card("e", typedGroup(CARDS, "GAMMA", "e")) : x,
  );
  const next = update(ORDER, layout, edited);
  expect(ids(next.order)).toEqual([
    ["Alpha", "a", "b"],
    ["Beta", "c"],
    ["GAMMA", "e"],
  ]);
  expect(next.layout.foldedGroups).toEqual(["GAMMA"]);
  expect(next.layout.groupColors).toEqual({ GAMMA: "teal" });

  // A move to a really different group still starts a new group first.
  const moved = CARDS.map((x) => (x.id === "e" ? card("e", "Delta") : x));
  const other = update(ORDER, layout, moved);
  expect(ids(other.order)[0]).toEqual(["Delta", "e"]);
  expect(other.layout.foldedGroups).toEqual([]);
  expect(other.layout.groupColors).toEqual({});
});
