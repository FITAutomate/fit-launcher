import { test, expect } from "vitest";
import { GROUP_PALETTE, assignColors } from "../src/renderer/group-palette";
import { token } from "./css-tokens";

test("a new group takes a colour no group uses, and keeps it as other groups come and go", () => {
  const first = assignColors(["Alpha", "Beta"], {});
  expect(first).toEqual({ Alpha: "blue", Beta: "teal" });
  // Beta keeps teal when Alpha goes; the new group takes the free blue.
  expect(assignColors(["Beta", "Gamma"], { Beta: "teal" })).toEqual({
    Beta: "teal",
    Gamma: "blue",
  });
  // An unknown palette key counts as no colour.
  expect(assignColors(["Alpha"], { Alpha: "no-such-colour" })).toEqual({
    Alpha: "blue",
  });
});

test("when every colour is taken the least used one is given", () => {
  const keys = GROUP_PALETTE.map((_, i) => `Group ${i}`);
  const full = assignColors(keys, {});
  expect(new Set(Object.values(full)).size).toBe(GROUP_PALETTE.length);
  const current = { ...full, Extra: "blue" };
  expect(assignColors([...keys, "Extra", "More"], current).More).toBe("teal");
});

// The surfaces, the text and the label on a fill are the tokens of styles.css.
const surface = token("--surface");
const board = token("--canvas");
const text = token("--text");
const label = token("--on-fill");
// The one accepted pair: the label on pink in dark is 4.39 with slate-50;
// accepted by John 2026-12-24. It may not get worse.
const ACCEPTED = { key: "pink", theme: "dark" };
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, share: number) =>
  rgb(a).map((x, i) => Math.round(x * share + rgb(b)[i] * (1 - share)));
const luminance = (c: number[]) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test("group colours read well in light and in dark", () => {
  for (const entry of GROUP_PALETTE)
    for (const [i, theme] of (["light", "dark"] as const).entries()) {
      const fill = entry.fill[i],
        ink = entry.ink[i];
      const at = `${entry.key} ${theme}`;
      // The label on the first button and on the header count.
      const accepted = entry.key === ACCEPTED.key && theme === ACCEPTED.theme;
      expect(contrast(rgb(label[theme]), rgb(fill)), at).toBeGreaterThan(
        accepted ? 4.3 : 4.5,
      );
      // Title letters on the tinted symbol.
      expect(
        contrast(rgb(ink), mix(fill, surface[theme], 0.12)),
        at,
      ).toBeGreaterThan(4.5);
      expect(contrast(rgb(ink), rgb(surface[theme])), at).toBeGreaterThan(4.5);
      // Text on the lighter steps of the other buttons and on the header.
      for (const share of [0.26, 0.2, 0.14, 0.09])
        expect(
          contrast(rgb(text[theme]), mix(fill, surface[theme], share)),
          at,
        ).toBeGreaterThan(4.5);
      expect(
        contrast(rgb(text[theme]), mix(fill, board[theme], 0.12)),
        at,
      ).toBeGreaterThan(4.5);
    }
});
