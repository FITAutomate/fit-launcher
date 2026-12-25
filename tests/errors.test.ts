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
  expect(plainError(Error("Stop canceled."))).toBe("Error: Stop canceled.");
});
