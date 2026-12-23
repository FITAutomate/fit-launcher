import type { Launch } from "./schema";

export function folderTitle(target: string) {
  return (
    target
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .pop() || "Project"
  );
}

export function shortcutTitle(entry: Launch, target: string) {
  return entry.label !== entry.shellName || !target
    ? entry.label
    : folderTitle(target);
}

/**
 * Up to two letters for a card symbol: the first letters of the first two
 * words, or the first two letters of a one-word title.
 */
export function titleInitials(title: string) {
  const words = title.split(/[\s\-_.]+/).filter(Boolean);
  const letters =
    words.length > 1
      ? words.slice(0, 2).map((word) => Array.from(word)[0])
      : Array.from(words[0] ?? "").slice(0, 2);
  return letters.join("").toUpperCase() || "?";
}
