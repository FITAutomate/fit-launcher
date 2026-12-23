import type { Launch, Root, Workspace } from "./schema";

// Windows folder paths compare without case, with either slash, and without a
// trailing separator. String-only so it behaves the same on every host.
function normalizeFolder(folder: string) {
  return folder.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
}
function trimSeparators(folder: string) {
  return folder.replace(/[\\/]+$/, "");
}
function isInside(folder: string, rootPath: string) {
  const f = normalizeFolder(folder);
  const r = normalizeFolder(rootPath);
  return f === r || f.startsWith(r + "\\");
}

/** The deepest root that holds the folder, and the folder's path inside it. */
export function containingRoot(
  roots: Root[],
  folder: string,
): { root: Root; relativePath: string } | undefined {
  const root = roots
    .filter((r) => isInside(folder, r.path))
    .sort(
      (a, b) => normalizeFolder(b.path).length - normalizeFolder(a.path).length,
    )[0];
  if (!root) return undefined;
  return {
    root,
    relativePath:
      folder.slice(trimSeparators(root.path).length).replace(/^[\\/]+/, "") ||
      ".",
  };
}

/**
 * A card for the folder: tied to the deepest root that holds it, or a plain
 * folder bookmark when no root does.
 */
export function launchFor(
  roots: Root[],
  folder: string,
  fields: Omit<Launch, "rootId" | "relativePath" | "absolutePath">,
): Launch {
  const match = containingRoot(roots, folder);
  return {
    ...fields,
    ...(match
      ? { rootId: match.root.id, relativePath: match.relativePath }
      : { absolutePath: folder }),
  };
}

/**
 * Each typed path with its folder key, from `folderKey` in the main process.
 * The key is the same for every path that reaches one folder, so a link, a
 * junction or a second drive name gives the same key.
 */
export type FolderKeys = ReadonlyMap<string, string>;

/**
 * The deepest root that holds the folder. The typed compare always wins; only
 * when it finds no root do the folder keys decide. A path with no key matches
 * nothing.
 */
function holdingRoot(
  roots: Root[],
  folder: string,
  keys?: FolderKeys,
): Root | undefined {
  const typed = containingRoot(roots, folder)?.root;
  const key = keys?.get(folder);
  if (typed || !keys || key === undefined) return typed;
  return roots
    .flatMap((root) => {
      const rootKey = keys.get(root.path);
      return rootKey !== undefined && isInside(key, rootKey)
        ? [{ root, depth: normalizeFolder(rootKey).length }]
        : [];
    })
    .sort((a, b) => b.depth - a.depth)[0]?.root;
}

/**
 * A root's cards: those added from it, and the plain bookmarks whose folder
 * it is the deepest root of. A card tied to another root is never one of them.
 * With `keys` for `rootCardPaths`, a bookmark that reaches the root's folder by
 * another path is one of them too.
 */
export function rootCards(
  workspace: Workspace,
  rootId: string,
  keys?: FolderKeys,
): Launch[] {
  return workspace.launches.filter((l) =>
    l.rootId
      ? l.rootId === rootId
      : !!l.absolutePath &&
        holdingRoot(workspace.roots, l.absolutePath, keys)?.id === rootId,
  );
}

/** The paths whose folder keys `rootCards` and `removeRoot` read. */
export function rootCardPaths(workspace: Workspace): string[] {
  return [
    ...workspace.roots.map((r) => r.path),
    ...workspace.launches.flatMap((l) =>
      !l.rootId && l.absolutePath ? [l.absolutePath] : [],
    ),
  ];
}

/**
 * The workspace without the root. Keep turns its cards into plain folder
 * bookmarks that open the same folders; remove takes them off Launch, with
 * the same `keys` as `rootCards`.
 */
export function removeRoot(
  workspace: Workspace,
  rootId: string,
  cards: "keep" | "remove",
  keys?: FolderKeys,
): Workspace {
  const root = workspace.roots.find((r) => r.id === rootId);
  if (!root) return workspace;
  const roots = workspace.roots.filter((r) => r.id !== rootId);
  if (cards === "remove") {
    const ids = new Set(rootCards(workspace, rootId, keys).map((l) => l.id));
    return {
      ...workspace,
      roots,
      launches: workspace.launches.filter((l) => !ids.has(l.id)),
    };
  }
  return {
    ...workspace,
    roots,
    launches: workspace.launches.map((l) => {
      if (l.rootId !== rootId) return l;
      const { rootId: _, relativePath, ...rest } = l;
      return {
        ...rest,
        absolutePath: trimSeparators(root.path) + "\\" + (relativePath || "."),
      };
    }),
  };
}
