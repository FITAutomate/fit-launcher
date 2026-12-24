import { test, expect } from "vitest";
import { CANVAS } from "../src/shared/canvas";
import { token } from "./css-tokens";

test("the window background is the canvas colour of styles.css", () => {
  const canvas = token("--canvas");
  expect(CANVAS.light.toLowerCase()).toBe(canvas.light.toLowerCase());
  expect(CANVAS.dark.toLowerCase()).toBe(canvas.dark.toLowerCase());
});
