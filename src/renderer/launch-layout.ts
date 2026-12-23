import type { Launch, Layout } from "../shared/schema";
import { groupKey, groupName } from "../shared/launch-groups";
import {
  CARD_WIDTH,
  GAP,
  HEADER_STEP,
  PADDING,
  SHORT_CARD_HEIGHT,
  columnsFor,
} from "../shared/board-size";

export { CARD_WIDTH, GAP, PADDING, HEADER_STEP } from "../shared/board-size";
export const MIN_ZOOM = 0.01;
export const HOME_VIEW = { x: PADDING, y: PADDING, zoom: 1 };

/** One group on the board: its key and its cards in order. */
export type Section = { key: string; ids: string[] };
/** The person's own order: groups in order, each with its cards in order. */
export type MyOrder = Section[];
type Card = Pick<Launch, "id" | "group">;

/**
 * How the board packs cards. `tall` is the extra height an open short card
 * adds to its row; missing means none.
 */
export type Grid = {
  columns: number;
  short: boolean;
  rowStep: number;
  tall?: Record<string, number>;
};

const snap = (height: number) => Math.ceil(height / GAP) * GAP + GAP;

/**
 * The grid for a board `width` px wide whose tallest card is `height` px.
 * This is the one place that decides "one column": a board with one column
 * shows short cards, each row one short card high whatever `height` is, and
 * an open short card (`open` maps its id to its measured height) makes its
 * row taller. With two or more columns `open` is ignored.
 */
export function gridGeometry(
  width: number,
  height: number,
  open: Record<string, number> = {},
): Grid {
  const columns = columnsFor(width);
  const short = columns === 1;
  const rowStep = short ? SHORT_CARD_HEIGHT + GAP : snap(height);
  const tall = short
    ? Object.fromEntries(
        Object.entries(open).map(([id, h]) => [
          id,
          Math.max(0, snap(h) - rowStep),
        ]),
      )
    : {};
  return { columns, short, rowStep, tall };
}

/** The top of each row of `ids` packed from 0, and where the last row ends. */
function rowTops(ids: string[], grid: Grid) {
  const tops: number[] = [];
  let end = 0;
  for (let i = 0; i < ids.length; i += grid.columns) {
    tops.push(end);
    const extra = ids
      .slice(i, i + grid.columns)
      .map((id) => grid.tall?.[id] ?? 0);
    end += grid.rowStep + Math.max(0, ...extra);
  }
  return { tops, end };
}

export function pack(order: string[], grid: Grid): Layout["positions"] {
  const { tops } = rowTops(order, grid);
  return Object.fromEntries(
    order.map((id, i) => [
      id,
      {
        x: (i % grid.columns) * (CARD_WIDTH + GAP),
        y: tops[Math.floor(i / grid.columns)],
      },
    ]),
  );
}

/**
 * Reads My order from saved coordinates: cards by row, then column, and a
 * group comes in where its first card comes. Cards without a position are
 * new to the board and join through reconcile: at the end of a group the
 * order knows, or in a new group that starts first. This is also how an
 * order saved before Launch had groups becomes My order.
 */
export function orderFromPositions(
  launches: Card[],
  positions: Layout["positions"],
): MyOrder {
  const placed = launches
    .filter((entry) => positions[entry.id])
    .sort((a, b) => {
      const p = positions[a.id],
        q = positions[b.id];
      return p.y - q.y || p.x - q.x;
    });
  return reconcile(reconcile([], placed), launches);
}

/**
 * The one rule for where a new group goes: a group the order does not know
 * yet starts first, before the groups it knows. Several new groups keep the
 * order in which `keys` gives them.
 */
function startGroups(order: MyOrder, keys: string[]): MyOrder {
  const known = new Set(order.map((section) => section.key));
  const fresh = [...new Set(keys)].filter((key) => !known.has(key));
  return [...fresh.map((key) => ({ key, ids: [] as string[] })), ...order];
}

/**
 * Brings My order up to date with the cards: removed cards leave, a card
 * whose group changed goes to the end of its new group, a new card goes to
 * the end of its group, a group the order does not know yet starts first
 * (see startGroups) and an empty group goes.
 */
export function reconcile(order: MyOrder, launches: Card[]): MyOrder {
  const keys = new Map(launches.map((entry) => [entry.id, groupKey(entry)]));
  const kept = order.map((section) => ({
    key: section.key,
    ids: section.ids.filter((id) => keys.get(id) === section.key),
  }));
  const placed = new Set(kept.flatMap((section) => section.ids));
  const unplaced = launches.filter((entry) => !placed.has(entry.id));
  const next = startGroups(
    kept,
    unplaced.map((entry) => keys.get(entry.id)!),
  );
  for (const entry of unplaced)
    next.find((item) => item.key === keys.get(entry.id))!.ids.push(entry.id);
  return next.filter((section) => section.ids.length);
}

const compare = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: "base" });

const byTitle = (titles: Record<string, string>) => (a: string, b: string) =>
  compare(titles[a] ?? "", titles[b] ?? "") || (a < b ? -1 : 1);

/**
 * The sort A to Z: the cards of each group by the title they show, case
 * ignored. The groups keep their order.
 */
export function cardsByTitle(
  order: MyOrder,
  titles: Record<string, string>,
): MyOrder {
  return order.map((section) => ({
    key: section.key,
    ids: [...section.ids].sort(byTitle(titles)),
  }));
}

/**
 * Name order, for Reset layout only: groups by name, with the group without
 * a name last, and the cards of a group A to Z. Case does not matter.
 */
export function byName(
  order: MyOrder,
  titles: Record<string, string>,
): MyOrder {
  return cardsByTitle(
    [...order].sort(
      (a, b) =>
        Number(!a.key) - Number(!b.key) ||
        compare(groupName(a.key), groupName(b.key)) ||
        compare(a.key, b.key),
    ),
    titles,
  );
}

/**
 * A group's place on the board: from its header down to the next header.
 * `ids` are the cards it shows, in order.
 */
export type Band = {
  key: string;
  y: number;
  cards: number;
  count: number;
  folded: boolean;
  ids: string[];
};
export type View = {
  positions: Layout["positions"];
  bands: Band[];
  headers: boolean;
  end: number;
};

/**
 * Lays the groups out one under another: a header row per group, then its
 * cards packed under it. Without headers (one group) the cards pack exactly
 * as a plain grid. A folded group takes its header row only. While a search
 * is on (`match`), a group with no match is left out and folds are ignored.
 * The first group starts at `top` (0 by default).
 */
export function rows(
  sections: MyOrder,
  grid: Grid,
  show: {
    folded: string[];
    headers: boolean;
    match?: (id: string) => boolean;
    top?: number;
  },
): View {
  const folded = show.match ? [] : show.folded;
  const positions: Layout["positions"] = {},
    bands: Band[] = [];
  let y = show.top ?? 0;
  for (const section of sections) {
    const ids = show.match ? section.ids.filter(show.match) : section.ids;
    if (!ids.length) continue;
    const band: Band = {
      key: section.key,
      y,
      cards: y,
      count: section.ids.length,
      folded: show.headers && folded.includes(section.key),
      ids,
    };
    bands.push(band);
    if (show.headers) y = band.cards = y + HEADER_STEP;
    if (band.folded) continue;
    for (const [id, p] of Object.entries(pack(ids, grid)))
      positions[id] = { x: p.x, y: y + p.y };
    y += rowTops(ids, grid).end;
  }
  return { positions, bands, headers: show.headers, end: y };
}

/**
 * The positions that layout.json keeps: My order, groups open, whatever the
 * board shows. orderFromPositions reads them back to the same My order. An
 * open short card is left out (`tall` is dropped), so opening one writes
 * nothing.
 */
export function positionsFor(order: MyOrder, grid: Grid) {
  return rows(
    order,
    { ...grid, tall: {} },
    { folded: [], headers: order.length > 1 },
  ).positions;
}

export type Target = { key: string; index: number };

/**
 * Where a card dragged to `position` (its top left) lands on `view`: a group
 * and a place in it. A card over a header lands in that header's group; over
 * a folded group, at its end; below the last group, at the end of that group.
 */
export function dropTarget(
  view: View,
  position: { x: number; y: number },
  grid: Grid,
): Target {
  const probe = position.y + HEADER_STEP / 2;
  const band =
    [...view.bands].reverse().find((item) => probe >= item.y) ?? view.bands[0];
  if (band.folded) return { key: band.key, index: band.count };
  const column = Math.max(
    0,
    Math.min(grid.columns - 1, Math.round(position.x / (CARD_WIDTH + GAP))),
  );
  // The row whose top is nearest; past the last row, rows go on at rowStep.
  const { tops, end } = rowTops(band.ids, grid);
  const top = (r: number) =>
    r < tops.length ? tops[r] : end + (r - tops.length) * grid.rowStep;
  const offset = position.y - band.cards;
  let row = 0;
  while ((top(row) + top(row + 1)) / 2 <= offset) row++;
  return { key: band.key, index: row * grid.columns + column };
}

/**
 * Moves a card in My order. By hand it goes where it was dropped. A to Z, a
 * card dropped in its own group goes back to its place, and one dropped in
 * another group goes to the end of that group in My order; the board shows it
 * at its place by title. A group that does not exist yet starts first (see
 * startGroups).
 */
export function moveCard(
  order: MyOrder,
  id: string,
  key: string,
  index: number,
  sort: Layout["sort"],
): MyOrder {
  const from = order.find((section) => section.ids.includes(id));
  if (!from || (sort === "name" && from.key === key)) return order;
  const next = startGroups(
    order.map((section) => ({
      key: section.key,
      ids: section.ids.filter((item) => item !== id),
    })),
    [key],
  );
  const section = next.find((item) => item.key === key)!;
  section.ids.splice(sort === "custom" ? index : section.ids.length, 0, id);
  return next.filter((item) => item.ids.length);
}

/**
 * Renames a group in My order. A new name keeps the group's place; the name
 * of another group joins the two, with the renamed cards at its end.
 */
export function renameGroup(order: MyOrder, from: string, to: string) {
  const moved = order.find((section) => section.key === from)?.ids ?? [];
  if (!order.some((section) => section.key === to))
    return order.map((section) =>
      section.key === from ? { key: to, ids: section.ids } : section,
    );
  return order
    .filter((section) => section.key !== from)
    .map((section) =>
      section.key === to
        ? { key: to, ids: [...section.ids, ...moved] }
        : section,
    );
}

/**
 * Moves a group, with its cards, so that it is at `index` in the result
 * (clamped to the first and last place). An unknown group changes nothing.
 */
export function moveGroup(order: MyOrder, key: string, index: number) {
  const section = order.find((item) => item.key === key);
  if (!section) return order;
  const next = order.filter((item) => item !== section);
  next.splice(Math.max(0, Math.min(next.length, index)), 0, section);
  return next;
}

/**
 * The place a dragged header with top `y` takes among `count` folded groups
 * laid out from 0, one header row each.
 */
export function groupIndexAt(y: number, count: number) {
  return Math.max(0, Math.min(count - 1, Math.round(y / HEADER_STEP)));
}
