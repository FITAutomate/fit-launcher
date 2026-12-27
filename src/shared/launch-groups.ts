import type { Launch, Layout } from "./schema";

// The one owner of what a Launch group is, in both processes. A card's group
// is its trimmed `group` text; cards with empty text form one group with a
// fixed name. A group has no record of its own: its fold and colour are kept
// in the layout under that text, and its place in My order. So every place
// that gives a card a group calls the operations below, and none of them puts
// the lower-level rules together itself:
//
// - placeCard / placeCards: the group a new or edited card gets (Add/Edit,
//   the project guide, the PowerShell import).
// - renameTarget: what a name typed on a group header means.
// - newGroupName: the name of a group started on the new-group strip.
// - renameBoardGroup: place, fold and colour after a rename or a join.
// - followCards: place, fold and colour after any change of the cards.
// - pruneGroupState: the layout that Store.save keeps.
//
// These are pure. Who writes what, in which order, stays with the callers:
// Store.save writes the cards and then the layout; a rename or a move on the
// board writes the layout and then the cards (Board.regroup).
export const NO_GROUP_NAME = "No group";
export const NEW_GROUP_NAME = "New group";
export const DEFAULT_GROUP_NAME = "My projects";

export const groupKey = (launch: Pick<Launch, "group">) => launch.group.trim();
export const groupName = (key: string) => key || NO_GROUP_NAME;

/** One group on the board: its key and its cards in order. */
export type Section = { key: string; ids: string[] };
/** The person's own order: groups in order, each with its cards in order. */
export type MyOrder = Section[];
/** What the board keeps of its groups: their places, folds and colours. */
export type GroupBoard = { order: MyOrder; layout: Layout };
type Card = Pick<Launch, "id" | "group">;

/** The name for a group started on the new-group strip: no group has it. */
export function newGroupName(keys: string[]) {
  for (let n = 1; ; n++) {
    const name = n === 1 ? NEW_GROUP_NAME : `${NEW_GROUP_NAME} ${n}`;
    if (findGroup(keys, name) === undefined) return name;
  }
}

/** The existing group a typed name refers to; case does not matter. */
export function findGroup(keys: string[], typed: string) {
  const wanted = typed.trim().toLocaleLowerCase();
  return keys.find((key) => key.toLocaleLowerCase() === wanted);
}

/**
 * Puts a card that a source gives a group among `launches`: replaced where a
 * card with its id is, else at the end. Its group is an existing group that
 * another card is in when the names match apart from case, else its own text
 * trimmed, or DEFAULT_GROUP_NAME when that is empty. The card itself does not
 * count, so a group's only card can change the case of the group's name.
 * The other cards are returned unchanged.
 */
export function placeCard<T extends Card>(launches: T[], card: T): T[] {
  const typed = card.group.trim() || DEFAULT_GROUP_NAME;
  const keys = launches.filter((x) => x.id !== card.id).map(groupKey);
  const placed = { ...card, group: findGroup(keys, typed) ?? typed };
  return launches.some((x) => x.id === card.id)
    ? launches.map((x) => (x.id === card.id ? placed : x))
    : [...launches, placed];
}

/**
 * placeCard for each card in turn, so each sees the ones before it: names
 * that differ only in case give one group, spelled as the first one.
 */
export function placeCards<T extends Card>(launches: T[], cards: T[]): T[] {
  return cards.reduce(placeCard, launches);
}

/**
 * What a name typed on the header of group `from` means: nothing (empty or
 * unchanged), a rename, or a join of the existing group it matches apart
 * from case, under that group's spelling. The group's own name in other
 * capitals is a rename.
 */
export function renameTarget(keys: string[], from: string, typed: string) {
  const to = typed.trim();
  if (!to || to === from) return null;
  const existing = findGroup(
    keys.filter((key) => key !== from),
    to,
  );
  return existing === undefined
    ? { to, join: false }
    : { to: existing, join: true };
}

/**
 * The one rule for where a new group goes: a group the order does not know
 * yet starts first, before the groups it knows. Several new groups keep the
 * order in which `keys` gives them.
 */
export function startGroups(order: MyOrder, keys: string[]): MyOrder {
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

/**
 * Renames group `from` to `to` on the board. A new name keeps the group's
 * place, fold and colour. The name of another group joins the two: the
 * renamed cards go to the end of that group, which keeps its place, fold and
 * colour, and the fold and colour of `from` are forgotten.
 */
export function renameBoardGroup(
  board: GroupBoard,
  from: string,
  to: string,
): GroupBoard {
  const { order, layout } = board;
  const join = order.some((section) => section.key === to);
  const moved = order.find((section) => section.key === from)?.ids ?? [];
  const nextOrder = join
    ? order
        .filter((section) => section.key !== from)
        .map((section) =>
          section.key === to
            ? { key: to, ids: [...section.ids, ...moved] }
            : section,
        )
    : order.map((section) =>
        section.key === from ? { key: to, ids: section.ids } : section,
      );
  const groupColors = { ...layout.groupColors };
  delete groupColors[from];
  if (!join && layout.groupColors[from])
    groupColors[to] = layout.groupColors[from];
  const foldedGroups = layout.foldedGroups.filter((key) => key !== from);
  if (!join && layout.foldedGroups.includes(from)) foldedGroups.push(to);
  return { order: nextOrder, layout: { ...layout, foldedGroups, groupColors } };
}

/**
 * The groups a change of the cards renamed only in case: a key in `before`
 * that no card has now, paired with the one new key equal to it apart from
 * case. Add/Edit makes this when a group's only card is saved with its group
 * name in other capitals (see placeCard). Ambiguous keys are not paired.
 */
export function recasedGroups(
  before: string[],
  after: string[],
): [from: string, to: string][] {
  const gone = before.filter((key) => !after.includes(key));
  const fresh = [...new Set(after)].filter((key) => !before.includes(key));
  const same = (keys: string[], key: string) =>
    keys.filter((other) => findGroup([key], other) !== undefined);
  return gone.flatMap((from): [string, string][] => {
    const to = same(fresh, from);
    return to.length === 1 && same(gone, from).length === 1
      ? [[from, to[0]]]
      : [];
  });
}

/**
 * The board after the cards changed, whatever changed them. A group its
 * cards renamed only in case keeps its place, fold and colour, as a rename
 * does. Then My order follows the cards (see reconcile): a card that joins a
 * group goes to its end, a new group is first and an empty group goes, and
 * the fold and colour of a group no card has are forgotten.
 */
export function followCards(board: GroupBoard, launches: Card[]): GroupBoard {
  const recased = recasedGroups(
    board.order.map((section) => section.key),
    launches.map(groupKey),
  ).reduce((next, [from, to]) => renameBoardGroup(next, from, to), board);
  return {
    order: reconcile(recased.order, launches),
    layout: pruneGroupState(recased.layout, launches),
  };
}

/** Forgets the fold and colour of groups that no card has any more. */
export function pruneGroupState(
  layout: Layout,
  launches: Pick<Launch, "group">[],
): Layout {
  const keys = new Set(launches.map(groupKey));
  const foldedGroups = layout.foldedGroups.filter((key) => keys.has(key));
  const colors = Object.entries(layout.groupColors);
  const kept = colors.filter(([key]) => keys.has(key));
  if (
    foldedGroups.length === layout.foldedGroups.length &&
    kept.length === colors.length
  )
    return layout;
  return { ...layout, foldedGroups, groupColors: Object.fromEntries(kept) };
}
