import type { Launch, Layout } from "./schema";

// The one owner of what a Launch group is. A card's group is its trimmed
// `group` text; cards with empty text form one group with a fixed name.
export const NO_GROUP_NAME = "No group";
export const NEW_GROUP_NAME = "New group";

export const groupKey = (launch: Pick<Launch, "group">) => launch.group.trim();
export const groupName = (key: string) => key || NO_GROUP_NAME;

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
 * The group a new or edited card joins (Add, Edit and the project guide):
 * an existing group that another card is in, when the typed name matches it
 * apart from case, else the typed name. `id` is the card being edited.
 */
export function typedGroup(
  launches: Pick<Launch, "id" | "group">[],
  typed: string,
  id?: string,
) {
  const keys = launches.filter((x) => x.id !== id).map(groupKey);
  return findGroup(keys, typed) ?? typed.trim();
}

/**
 * The groups a change of the cards renamed only in case: a key in `before`
 * that no card has now, paired with the one new key equal to it apart from
 * case. Add/Edit makes this when a group's only card is saved with its group
 * name in other capitals (see typedGroup). Ambiguous keys are not paired.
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

/**
 * Moves the fold and colour of a renamed group to its new name. A group
 * joined into an existing one drops its own; the existing group keeps its.
 */
export function renameGroupState(
  layout: Layout,
  from: string,
  to: string,
  join: boolean,
): Layout {
  const groupColors = { ...layout.groupColors };
  delete groupColors[from];
  if (!join && layout.groupColors[from])
    groupColors[to] = layout.groupColors[from];
  const foldedGroups = layout.foldedGroups.filter((key) => key !== from);
  if (!join && layout.foldedGroups.includes(from)) foldedGroups.push(to);
  return { ...layout, foldedGroups, groupColors };
}
