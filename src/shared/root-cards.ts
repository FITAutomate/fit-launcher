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
 * A root's cards: those added from it, and the plain bookmarks whose folder
 * it is the deepest root of. A card tied to another root is never one of them.
 */
export function rootCards(workspace: Workspace, rootId: string): Launch[] {
  return workspace.launches.filter((l) =>
    l.rootId
      ? l.rootId === rootId
      : !!l.absolutePath &&
        containingRoot(workspace.roots, l.absolutePath)?.root.id === rootId,
  );
}

/**
 * The workspace without the root. Keep turns its cards into plain folder
 * bookmarks that open the same folders; remove takes them off Launch.
 */
export function removeRoot(
  workspace: Workspace,
  rootId: string,
  cards: "keep" | "remove",
): Workspace {
  const root = workspace.roots.find((r) => r.id === rootId);
  if (!root) return workspace;
  const roots = workspace.roots.filter((r) => r.id !== rootId);
  if (cards === "remove") {
    const ids = new Set(rootCards(workspace, rootId).map((l) => l.id));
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
