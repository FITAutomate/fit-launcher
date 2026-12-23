import { expect, test } from "vitest";
import {
  folderTitle,
  shortcutTitle,
  titleInitials,
} from "../src/shared/shortcut-title";

test("imported alias titles fall back to the folder while descriptive names remain", () => {
  const entry = {
    id: "sample",
    label: "jump",
    shellName: "jump",
    group: "Examples",
    absolutePath: "C:\\Projects\\Actual Repo",
  };
  expect(shortcutTitle(entry, entry.absolutePath)).toBe("Actual Repo");
  expect(
    shortcutTitle({ ...entry, label: "Workshop demo" }, entry.absolutePath),
  ).toBe("Workshop demo");
  expect(shortcutTitle(entry, "")).toBe("jump");
  expect(
    shortcutTitle({ ...entry, shellName: undefined }, entry.absolutePath),
  ).toBe("jump");
  expect(folderTitle("C:\\Projects\\Actual Repo\\")).toBe("Actual Repo");
});

test("card symbols show up to two letters of the title", () => {
  expect(titleInitials("Example project")).toBe("EP");
  expect(titleInitials("example project tools")).toBe("EP");
  expect(titleInitials("widget")).toBe("WI");
  expect(titleInitials("my-cool_app")).toBe("MC");
  expect(titleInitials("X")).toBe("X");
  expect(titleInitials("  ")).toBe("?");
  expect(titleInitials("élan vital")).toBe("ÉV");
  expect(titleInitials("𝒜lpha")).toBe("𝒜L");
});
