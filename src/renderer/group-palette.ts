import type React from "react";

// The one place for the colours of Launch groups. Data stores the key, so the
// colour values can change later without touching anyone's layout.json.
// `fill` carries the slate-50 label (--on-fill in styles.css) (first card
// button, header swatch); `ink` is text on the card (the title letters). tests/group-palette.test.ts checks their
// contrast in light and dark against the surfaces in styles.css.
export const GROUP_PALETTE = [
  { key: "blue", fill: ["#1d4ed8", "#2563eb"], ink: ["#1e40af", "#93c5fd"] },
  { key: "teal", fill: ["#0f766e", "#0f766e"], ink: ["#115e59", "#5eead4"] },
  { key: "green", fill: ["#15803d", "#15803d"], ink: ["#166534", "#86efac"] },
  { key: "amber", fill: ["#b45309", "#b45309"], ink: ["#92400e", "#fcd34d"] },
  { key: "orange", fill: ["#c2410c", "#c2410c"], ink: ["#9a3412", "#fdba74"] },
  { key: "red", fill: ["#b91c1c", "#dc2626"], ink: ["#991b1b", "#fca5a5"] },
  { key: "pink", fill: ["#be185d", "#db2777"], ink: ["#9d174d", "#f9a8d4"] },
  { key: "purple", fill: ["#7e22ce", "#9333ea"], ink: ["#6b21a8", "#d8b4fe"] },
] as const satisfies readonly {
  key: string;
  fill: readonly [light: string, dark: string];
  ink: readonly [light: string, dark: string];
}[];

const known = (color: string | undefined) =>
  GROUP_PALETTE.some((entry) => entry.key === color);

/**
 * Gives each group a colour. A group keeps the colour it has; a group
 * without one, in board order, gets a colour no group uses while one is
 * free, and after that the least used one.
 */
export function assignColors(keys: string[], current: Record<string, string>) {
  const next: Record<string, string> = {};
  for (const key of keys) if (known(current[key])) next[key] = current[key];
  for (const key of keys) {
    if (next[key]) continue;
    const uses = (color: string) =>
      Object.values(next).filter((used) => used === color).length;
    next[key] = GROUP_PALETTE.reduce((best, entry) =>
      uses(entry.key) < uses(best.key) ? entry : best,
    ).key;
  }
  return next;
}

/** CSS variables that colour a card or a header; styles.css reads them. */
export function groupStyle(color: string | undefined): React.CSSProperties {
  const entry =
    GROUP_PALETTE.find((item) => item.key === color) ?? GROUP_PALETTE[0];
  return {
    "--group-fill-light": entry.fill[0],
    "--group-fill-dark": entry.fill[1],
    "--group-ink-light": entry.ink[0],
    "--group-ink-dark": entry.ink[1],
  } as React.CSSProperties;
}
