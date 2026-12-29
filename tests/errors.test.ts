import { test, expect } from "vitest";
import { plainError } from "../src/renderer/errors";
import { plainRequest } from "../src/preload/request";

// What Electron 45 hands the preload when the main process throws: an Error
// whose message carries its wrapper in front of the main process's text.
const rejecting = (message: string) =>
  plainRequest(() =>
    Promise.reject(
      Error(`Error invoking remote method 'launcher': ${message}`),
    ),
  )("stop");
const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => expect.unreachable(),
    (e: unknown) => e,
  );

test("every bridge operation rejects with the plain message, so a catch site shows it as it is", async () => {
  for (const [message, plain] of [
    [
      "Error: Port owner changed. Inspect again.",
      "Port owner changed. Inspect again.",
    ],
    [
      "Error: Windows helper returned invalid data: x",
      "Windows helper returned invalid data: x",
    ],
    ["Error: Error: inner text", "Error: inner text"],
    ['ZodError: [\n  {"code":"x"}\n]', 'ZodError: [\n  {"code":"x"}\n]'],
  ]) {
    const e = await caught(rejecting(message));
    expect(e).toBe(plain);
    expect(String(e)).toBe(plain);
    expect(`${e}`).toBe(plain);
    expect(plainError(e)).toBe(plain);
  }
  expect(plainError(Error("Stop canceled."))).toBe("Stop canceled.");
});

test("a bridge operation that succeeds gives its value unchanged", async () => {
  const value = { ok: true };
  await expect(
    plainRequest(async (op, ...args) => ({ op, args, value }))("ports", true),
  ).resolves.toEqual({ op: "ports", args: [true], value });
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
