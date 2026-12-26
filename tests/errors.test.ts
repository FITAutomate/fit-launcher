import { test, expect } from "vitest";
import { plainError } from "../src/renderer/errors";

test("plainError drops Electron's IPC wrapper and keeps a plain message", () => {
  expect(
    plainError(
      Error(
        "Error invoking remote method 'launcher': Error: Port owner changed. Inspect again.",
      ),
    ),
  ).toBe("Port owner changed. Inspect again.");
  expect(
    plainError(
      Error(
        "Error invoking remote method 'launcher': Error: Windows helper returned invalid data: x",
      ),
    ),
  ).toBe("Windows helper returned invalid data: x");
  expect(plainError(Error("Stop canceled."))).toBe("Stop canceled.");
});

test("plainError drops the type prefix from an error the page throws itself, and only one prefix", () => {
  expect(
    plainError(
      Error("That local port already has an assignment. Edit it instead."),
    ),
  ).toBe("That local port already has an assignment. Edit it instead.");
  expect(plainError(Error("Error: x"))).toBe("Error: x");
  expect(plainError("x")).toBe("x");
  expect(plainError(42)).toBe("42");
});
