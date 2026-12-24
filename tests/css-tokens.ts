import { readFileSync } from "node:fs";

// Reads the colour tokens from the first :root block of styles.css, the one
// owner of the app's colours. `--x: light-dark(#light, #dark)` gives both;
// `--x: #hex` is the same in both themes. Tokens that read var() are skipped.
type Pair = { light: string; dark: string };
const css = readFileSync("src/renderer/styles.css", "utf8");
const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
const hex = "(#[0-9a-fA-F]{6})";
const tokens = new Map<string, Pair>();
for (const [, name, light, dark] of root.matchAll(
  new RegExp(`(--[\\w-]+):\\s*light-dark\\(${hex},\\s*${hex}\\)`, "g"),
))
  tokens.set(name, { light, dark });
for (const [, name, value] of root.matchAll(
  new RegExp(`(--[\\w-]+):\\s*${hex}\\s*;`, "g"),
))
  tokens.set(name, { light: value, dark: value });

export function token(name: string): Pair {
  const pair = tokens.get(name);
  if (!pair) throw new Error(`styles.css has no ${name} token`);
  return pair;
}
