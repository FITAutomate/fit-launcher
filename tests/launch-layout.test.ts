import { test, expect } from "vitest";
import {
  HEADER_STEP,
  byName,
  cardsByTitle,
  dropTarget,
  gridGeometry,
  groupIndexAt,
  moveCard,
  moveGroup,
  orderFromPositions,
  pack,
  positionsFor,
  reconcile,
  renameGroup,
  rows,
  type MyOrder,
} from "../src/renderer/launch-layout";
import { LayoutSchema } from "../src/shared/schema";
import {
  CARD_WIDTH,
  GAP,
  MIN_WINDOW,
  PADDING,
  SHORT_CARD_HEIGHT,
  columnsFor,
} from "../src/shared/board-size";

const card = (id: string, group: string) => ({ id, group });
// Three columns; a card row is 220px.
const grid = gridGeometry(1060, 200);
const ids = (order: MyOrder) => order.map((s) => [s.key, ...s.ids]);

test("an earlier layout becomes My order: groups by first card, order kept inside each group", () => {
  const launches = [
    card("new", "Beta"),
    card("a", "Alpha"),
    card("b", "Beta"),
    card("c", "Alpha"),
    card("d", "  "),
  ];
  // Free-form coordinates from before groups; they may overlap.
  const order = orderFromPositions(launches, {
    a: { x: 340, y: 20 },
    b: { x: 0, y: 20 },
    c: { x: 0, y: 300 },
    d: { x: -20, y: 40 },
  });
  expect(ids(order)).toEqual([
    ["Beta", "b", "new"],
    ["Alpha", "a", "c"],
    ["", "d"],
  ]);
});

test("reconcile drops removed cards, puts moved and new cards at the end of their group, and starts a new group first", () => {
  const order: MyOrder = [
    { key: "Alpha", ids: ["a", "b"] },
    { key: "Beta", ids: ["c", "d"] },
    { key: "Gamma", ids: ["e"] },
  ];
  const next = reconcile(order, [
    card("a", "Beta"),
    card("b", "Alpha"),
    card("c", "Beta"),
    card("d", "Beta"),
    card("f", "Delta"),
    card("g", "Alpha"),
  ]);
  expect(ids(next)).toEqual([
    ["Delta", "f"],
    ["Alpha", "b", "g"],
    ["Beta", "c", "d", "a"],
  ]);
});

const three: MyOrder = [
  { key: "Alpha", ids: ["a", "b"] },
  { key: "Beta", ids: ["c"] },
  { key: "Gamma", ids: ["e"] },
];
const threeCards = [
  card("a", "Alpha"),
  card("b", "Alpha"),
  card("c", "Beta"),
  card("e", "Gamma"),
];
const regroup = (id: string, group: string) =>
  threeCards.map((entry) => (entry.id === id ? card(id, group) : entry));

test("a card moved into an existing group joins its end and the group order stays", () => {
  expect(ids(reconcile(three, regroup("a", "Gamma")))).toEqual([
    ["Alpha", "b"],
    ["Beta", "c"],
    ["Gamma", "e", "a"],
  ]);
});

test("a card that leaves and empties its group leaves the other groups in order", () => {
  expect(ids(reconcile(three, regroup("c", "Alpha")))).toEqual([
    ["Alpha", "a", "b", "c"],
    ["Gamma", "e"],
  ]);
});

test("a lone card given a new group starts that group first and its old group goes", () => {
  expect(ids(reconcile(three, regroup("c", "Fresh")))).toEqual([
    ["Fresh", "c"],
    ["Alpha", "a", "b"],
    ["Gamma", "e"],
  ]);
});

test("new groups that arrive together all start first, in the order of their first cards", () => {
  const next = reconcile(three, [
    ...threeCards,
    card("x", "Second"),
    card("y", "First"),
    card("z", "Second"),
  ]);
  expect(ids(next)).toEqual([
    ["Second", "x", "z"],
    ["First", "y"],
    ["Alpha", "a", "b"],
    ["Beta", "c"],
    ["Gamma", "e"],
  ]);
});

test("from an empty order, groups come in the order of their first cards", () => {
  expect(
    ids(
      reconcile([], [card("a", "Beta"), card("b", "Alpha"), card("c", "Beta")]),
    ),
  ).toEqual([
    ["Beta", "a", "c"],
    ["Alpha", "b"],
  ]);
});

test("a card without a saved position joins the end of its group, or starts a new group first", () => {
  const order = orderFromPositions(
    [
      card("d", "Delta"),
      card("a", "Alpha"),
      card("late", "Beta"),
      card("b", "Beta"),
    ],
    { a: { x: 0, y: 0 }, b: { x: 0, y: 300 } },
  );
  expect(ids(order)).toEqual([
    ["Delta", "d"],
    ["Alpha", "a"],
    ["Beta", "b", "late"],
  ]);
});

test("a group just started first is still first after it is saved and read back", () => {
  const next = reconcile(three, regroup("e", "Fresh"));
  const cards = regroup("e", "Fresh");
  expect(ids(orderFromPositions(cards, positionsFor(next, grid)))).toEqual(
    ids(next),
  );
  expect(next[0].key).toBe("Fresh");
});

const mixed: MyOrder = [
  { key: "", ids: ["n"] },
  { key: "beta", ids: ["b2", "b1"] },
  { key: "Alpha", ids: ["a2", "a1", "a3"] },
];
const titles = {
  n: "Loose",
  b1: "apple",
  b2: "Banana",
  a1: "zebra",
  a2: "Apple",
  a3: "apple",
};

test("A to Z sorts the cards inside each group by title without case and keeps the order of the groups", () => {
  expect(ids(cardsByTitle(mixed, titles))).toEqual([
    ["", "n"],
    ["beta", "b1", "b2"],
    ["Alpha", "a2", "a3", "a1"],
  ]);
  expect(mixed[2].ids).toEqual(["a2", "a1", "a3"]);
});

test("Reset's name order sorts groups by name, the group without a name last, and cards by title without case", () => {
  const order = mixed;
  expect(ids(byName(order, titles))).toEqual([
    ["Alpha", "a2", "a3", "a1"],
    ["beta", "b1", "b2"],
    ["", "n"],
  ]);
  // My order itself is untouched.
  expect(order[2].ids).toEqual(["a2", "a1", "a3"]);
});

test("one group has no header and packs exactly as the plain grid", () => {
  const order: MyOrder = [{ key: "Only", ids: ["a", "b", "c", "d"] }];
  const view = rows(order, grid, { folded: ["Only"], headers: false });
  expect(view.positions).toEqual(pack(["a", "b", "c", "d"], grid));
  expect(view.bands).toEqual([
    {
      key: "Only",
      y: 0,
      cards: 0,
      count: 4,
      folded: false,
      ids: ["a", "b", "c", "d"],
    },
  ]);
  expect(positionsFor(order, grid)).toEqual(pack(["a", "b", "c", "d"], grid));
});

test("each group gets a header row with its cards under it; a folded group keeps only its header", () => {
  const order: MyOrder = [
    { key: "Alpha", ids: ["a", "b", "c", "d"] },
    { key: "Beta", ids: ["e"] },
    { key: "Gamma", ids: ["f"] },
  ];
  const view = rows(order, grid, { folded: ["Beta"], headers: true });
  const step = grid.rowStep;
  expect(view.bands.map((b) => [b.key, b.y, b.count, b.folded])).toEqual([
    ["Alpha", 0, 4, false],
    ["Beta", HEADER_STEP + 2 * step, 1, true],
    ["Gamma", 2 * HEADER_STEP + 2 * step, 1, false],
  ]);
  expect(view.positions.a).toEqual({ x: 0, y: HEADER_STEP });
  expect(view.positions.d).toEqual({ x: 0, y: HEADER_STEP + step });
  expect(view.positions.e).toBeUndefined();
  expect(view.positions.f).toEqual({ x: 0, y: 3 * HEADER_STEP + 2 * step });
  expect(view.end).toBe(3 * HEADER_STEP + 3 * step);
  // Every card and header stays on the 20px snap grid.
  for (const y of [
    ...Object.values(view.positions).map((p) => p.y),
    ...view.bands.map((b) => b.y),
    view.end,
  ])
    expect(y % 20).toBe(0);
});

test("a search leaves out groups with no match and shows matches inside folded groups", () => {
  const order: MyOrder = [
    { key: "Alpha", ids: ["a", "b"] },
    { key: "Beta", ids: ["c", "d"] },
    { key: "Gamma", ids: ["e"] },
  ];
  const view = rows(order, grid, {
    folded: ["Beta"],
    headers: true,
    match: (id) => id === "d" || id === "b",
  });
  expect(view.bands.map((b) => [b.key, b.count, b.folded])).toEqual([
    ["Alpha", 2, false],
    ["Beta", 2, false],
  ]);
  expect(Object.keys(view.positions).sort()).toEqual(["b", "d"]);
});

test("stored positions read back to the same My order, folded groups included", () => {
  const order: MyOrder = [
    { key: "Beta", ids: ["e", "a", "c", "b"] },
    { key: "Alpha", ids: ["d"] },
    { key: "", ids: ["g", "f"] },
  ];
  const launches = order.flatMap((s) => s.ids.map((id) => card(id, s.key)));
  // positionsFor ignores folds and the shown sort, so nothing is lost by them.
  expect(orderFromPositions(launches, positionsFor(order, grid))).toEqual(
    order,
  );
  const single: MyOrder = [{ key: "Only", ids: ["c", "a", "b", "d"] }];
  expect(
    orderFromPositions(
      single[0].ids.map((id) => card(id, "Only")),
      positionsFor(single, grid),
    ),
  ).toEqual(single);
});

test("a drop lands among cards, on a header, at the end of a folded group, and below the last group at its end", () => {
  const order: MyOrder = [
    { key: "Alpha", ids: ["a", "b", "c", "d"] },
    { key: "Beta", ids: ["e"] },
    { key: "Gamma", ids: ["f", "g"] },
  ];
  const view = rows(order, grid, { folded: ["Beta"], headers: true });
  const [, beta, gamma] = view.bands;
  expect(dropTarget(view, { x: 340, y: HEADER_STEP }, grid)).toEqual({
    key: "Alpha",
    index: 1,
  });
  expect(dropTarget(view, { x: -50, y: -40 }, grid)).toEqual({
    key: "Alpha",
    index: 0,
  });
  expect(dropTarget(view, { x: 0, y: beta.y }, grid)).toEqual({
    key: "Beta",
    index: 1,
  });
  expect(dropTarget(view, { x: 700, y: gamma.y - 10 }, grid)).toEqual({
    key: "Gamma",
    index: 2,
  });
  expect(dropTarget(view, { x: 340, y: gamma.cards }, grid)).toEqual({
    key: "Gamma",
    index: 1,
  });
  expect(dropTarget(view, { x: 0, y: view.end + 400 }, grid)).toEqual({
    key: "Gamma",
    index: 9,
  });
});

test("moving a card: by hand puts it where it is dropped, A to Z only changes its group, a new group starts first", () => {
  const order: MyOrder = [
    { key: "Alpha", ids: ["a", "b", "c"] },
    { key: "Beta", ids: ["d", "e"] },
  ];
  expect(ids(moveCard(order, "a", "Alpha", 2, "custom"))).toEqual([
    ["Alpha", "b", "c", "a"],
    ["Beta", "d", "e"],
  ]);
  expect(ids(moveCard(order, "b", "Beta", 1, "custom"))).toEqual([
    ["Alpha", "a", "c"],
    ["Beta", "d", "b", "e"],
  ]);
  // A folded target reports its count: the card goes last.
  expect(ids(moveCard(order, "a", "Beta", 2, "custom"))).toEqual([
    ["Alpha", "b", "c"],
    ["Beta", "d", "e", "a"],
  ]);
  expect(moveCard(order, "a", "Alpha", 2, "name")).toBe(order);
  expect(ids(moveCard(order, "a", "Beta", 0, "name"))).toEqual([
    ["Alpha", "b", "c"],
    ["Beta", "d", "e", "a"],
  ]);
  expect(
    ids(
      moveCard(
        moveCard(order, "d", "New group", 0, "custom"),
        "e",
        "Alpha",
        9,
        "custom",
      ),
    ),
  ).toEqual([
    ["New group", "d"],
    ["Alpha", "a", "b", "c", "e"],
  ]);
  expect(ids(moveCard(order, "a", "New group", 0, "name"))[0]).toEqual([
    "New group",
    "a",
  ]);
  expect(order).toEqual([
    { key: "Alpha", ids: ["a", "b", "c"] },
    { key: "Beta", ids: ["d", "e"] },
  ]);
});

test("a rename keeps the group's place; the name of another group joins the two", () => {
  const order: MyOrder = [
    { key: "Alpha", ids: ["a", "b"] },
    { key: "Beta", ids: ["c"] },
    { key: "Gamma", ids: ["d"] },
  ];
  expect(ids(renameGroup(order, "Beta", "Delta"))).toEqual([
    ["Alpha", "a", "b"],
    ["Delta", "c"],
    ["Gamma", "d"],
  ]);
  expect(ids(renameGroup(order, "Alpha", "Gamma"))).toEqual([
    ["Beta", "c"],
    ["Gamma", "d", "a", "b"],
  ]);
});

test("a group moves with its cards to the place it is given, clamped to the ends", () => {
  const order: MyOrder = [
    { key: "Alpha", ids: ["a", "b"] },
    { key: "Beta", ids: ["c"] },
    { key: "Gamma", ids: ["d", "e"] },
  ];
  const keys = (next: MyOrder) => next.map((s) => s.key);
  expect(keys(moveGroup(order, "Beta", 0))).toEqual(["Beta", "Alpha", "Gamma"]);
  expect(keys(moveGroup(order, "Beta", 2))).toEqual(["Alpha", "Gamma", "Beta"]);
  expect(ids(moveGroup(order, "Gamma", 0))).toEqual([
    ["Gamma", "d", "e"],
    ["Alpha", "a", "b"],
    ["Beta", "c"],
  ]);
  expect(keys(moveGroup(order, "Alpha", 2))).toEqual([
    "Beta",
    "Gamma",
    "Alpha",
  ]);
  expect(keys(moveGroup(order, "Alpha", -1))).toEqual([
    "Alpha",
    "Beta",
    "Gamma",
  ]);
  expect(keys(moveGroup(order, "Beta", 9))).toEqual(["Alpha", "Gamma", "Beta"]);
  expect(moveGroup(order, "Delta", 0)).toBe(order);
  expect(keys(order)).toEqual(["Alpha", "Beta", "Gamma"]);
});

test("a dragged header takes the place of the folded header row nearest to it", () => {
  expect(groupIndexAt(0, 4)).toBe(0);
  expect(groupIndexAt(HEADER_STEP / 2 - 1, 4)).toBe(0);
  expect(groupIndexAt(HEADER_STEP / 2, 4)).toBe(1);
  expect(groupIndexAt(2 * HEADER_STEP + 10, 4)).toBe(2);
  expect(groupIndexAt(-500, 4)).toBe(0);
  expect(groupIndexAt(99 * HEADER_STEP, 4)).toBe(3);
});

test("a folded layout can start at any top, with every header one row apart", () => {
  const order: MyOrder = [
    { key: "Alpha", ids: ["a", "b"] },
    { key: "Beta", ids: ["c"] },
  ];
  const view = rows(order, grid, {
    folded: ["Alpha", "Beta"],
    headers: true,
    top: -120,
  });
  expect(view.bands.map((b) => b.y)).toEqual([-120, -120 + HEADER_STEP]);
  expect(view.positions).toEqual({});
});

test("full size columns respect padding and rows clear the tallest card", () => {
  expect(gridGeometry(1039, 287).columns).toBe(2);
  const wide = gridGeometry(1040, 287);
  expect(wide.columns).toBe(3);
  const positions = pack(["a", "b", "c", "d"], wide);
  expect(positions.c.x + 320 + 40).toBe(1040);
  expect(positions.d.y).toBeGreaterThanOrEqual(287 + 20);
  expect(gridGeometry(200, 200).columns).toBe(1);
});

test("large-grid overview zoom round trips through the profile contract", () => {
  expect(
    LayoutSchema.parse({
      schemaVersion: 1,
      positions: {},
      viewport: { x: 20, y: 20, zoom: 0.04 },
    }).viewport.zoom,
  ).toBe(0.04);
  expect(
    LayoutSchema.safeParse({
      schemaVersion: 1,
      viewport: { x: 0, y: 0, zoom: 0 },
    }).success,
  ).toBe(false);
});

test("one column, and only one column, makes short cards one short row apart", () => {
  expect(gridGeometry(699, 287).columns).toBe(1);
  expect(gridGeometry(699, 287).short).toBe(true);
  expect(gridGeometry(700, 287).columns).toBe(2);
  expect(gridGeometry(700, 287).short).toBe(false);
  for (const height of [0, 120, 287, 600])
    expect(gridGeometry(560, height).rowStep).toBe(SHORT_CARD_HEIGHT + GAP);
});

test("the smallest window has one column and room for a card", () => {
  expect(columnsFor(MIN_WINDOW.width)).toBe(1);
  expect(MIN_WINDOW.width).toBeGreaterThanOrEqual(CARD_WIDTH + 2 * PADDING);
});

const tallOrder: MyOrder = [
  { key: "Alpha", ids: ["a", "b", "c"] },
  { key: "Beta", ids: ["d"] },
];

test("an open short card pushes the cards and groups below it down; with two columns it is ignored", () => {
  const closed = gridGeometry(560, 287);
  const open = gridGeometry(560, 287, { b: 330 });
  const step = closed.rowStep;
  // 330 snaps to 340, plus the gap: 360 instead of one short row.
  expect(open.tall).toEqual({ b: 360 - step });
  const before = rows(tallOrder, closed, { folded: [], headers: true });
  const after = rows(tallOrder, open, { folded: [], headers: true });
  expect(after.positions.a).toEqual(before.positions.a);
  expect(after.positions.b).toEqual(before.positions.b);
  expect(after.positions.c.y).toBe(after.positions.b.y + 360);
  expect(after.positions.c.y - before.positions.c.y).toBe(360 - step);
  expect(after.bands[1].y - before.bands[1].y).toBe(360 - step);
  expect(after.end - before.end).toBe(360 - step);

  const wide = gridGeometry(1060, 200, { b: 600 });
  expect(wide.tall).toEqual({});
  expect(rows(tallOrder, wide, { folded: [], headers: true })).toEqual(
    rows(tallOrder, grid, { folded: [], headers: true }),
  );
});

test("the stored positions do not depend on which short cards are open", () => {
  expect(positionsFor(tallOrder, gridGeometry(560, 287, { b: 330 }))).toEqual(
    positionsFor(tallOrder, gridGeometry(560, 287)),
  );
});

test("a drop among open short cards lands at the nearest row, and without open cards as before", () => {
  const closed = gridGeometry(560, 287);
  const step = closed.rowStep;
  const flat = rows(tallOrder, closed, { folded: [], headers: true });
  const [alpha, beta] = flat.bands;
  for (const offset of [-50, 0, 60, 80, step, 2.4 * step, 2.6 * step])
    expect(
      dropTarget(flat, { x: 0, y: alpha.cards + offset }, closed).index,
    ).toBe(Math.max(0, Math.round(offset / step)));
  // Below the last group the rows go on.
  for (const offset of [2.4 * step, 9 * step])
    expect(
      dropTarget(flat, { x: 0, y: beta.cards + offset }, closed).index,
    ).toBe(Math.round(offset / step));

  const open = gridGeometry(560, 287, { a: 330 });
  const tall = rows(tallOrder, open, { folded: [], headers: true });
  const at = (y: number) => dropTarget(tall, { x: 0, y }, open);
  // Card a now takes 360px; b starts there.
  expect(at(tall.positions.a.y + 170)).toEqual({ key: "Alpha", index: 0 });
  expect(at(tall.positions.b.y - 20)).toEqual({ key: "Alpha", index: 1 });
  expect(at(tall.positions.c.y + 10)).toEqual({ key: "Alpha", index: 2 });
  expect(at(tall.positions.c.y + 0.6 * step)).toEqual({
    key: "Alpha",
    index: 3,
  });
  expect(at(tall.positions.d.y)).toEqual({ key: "Beta", index: 0 });
});
