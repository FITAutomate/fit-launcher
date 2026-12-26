import { test, expect } from "vitest";
import { recasedGroups, typedGroup } from "../src/shared/launch-groups";
import { reconcile, type MyOrder } from "../src/renderer/launch-layout";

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
