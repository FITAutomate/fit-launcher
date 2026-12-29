import { test, expect } from "vitest";
import { ZodError } from "zod";
import {
  createStop,
  reconcile,
  stopFailure,
  type StopConfirm,
} from "../src/main/ports";
import {
  newRegistry,
  type Listener,
  type Registry,
} from "../src/shared/schema";

// Stop's safety checks with fakes in place of Windows, the confirm box and the
// app log. Every fake writes to one list, so a test sees the order of steps.
// All names, ports and process IDs are invented; nothing here starts or stops
// a process.

const SELF = 4000;
const CREATED = "2026-01-01T00:00:00Z";
const GOVERNED =
  "Owner changed, identity unavailable, or this process is not governed. Inspect again.";
const listener = (extra: Partial<Listener> = {}): Listener => ({
  port: 65150,
  address: "127.0.0.1",
  pid: 7100,
  name: "sample-server",
  command: "",
  created: CREATED,
  service: "",
  protected: false,
  ...extra,
});
const request = {
  port: 65150,
  address: "127.0.0.1",
  pid: 7100,
  created: CREATED,
};

function setup(
  options: {
    rows?: Listener[];
    read?: () => Promise<Listener[]>;
    response?: number;
    helper?: () => Promise<{ ok: boolean; message?: string }>;
    /** Clock values, one per call of now(). */
    clock?: number[];
    governedRange?: boolean;
    /** In place of the registry with the samples range. */
    registry?: Registry;
  } = {},
) {
  const events: string[] = [];
  const logs: string[] = [];
  const confirms: StopConfirm[] = [];
  const helperArgs: string[][] = [];
  const clock = [...(options.clock ?? [1000, 2000, 3000, 3250])];
  const registry = options.registry ?? newRegistry();
  if (!options.registry && options.governedRange !== false)
    registry.ranges.samples = { start: 65100, end: 65199 };
  const stop = createStop({
    scans: {
      read: async (fresh) => {
        events.push(`read:${fresh ? "fresh" : "cached"}`);
        return options.read ? options.read() : (options.rows ?? [listener()]);
      },
      invalidate: () => events.push("invalidate"),
    },
    model: async (listeners) => {
      events.push("model");
      return reconcile(
        listeners,
        [{ registry, origin: "Local registry", readOnly: false }],
        SELF,
      );
    },
    confirm: async (box) => {
      events.push("confirm");
      confirms.push(box);
      return { response: options.response ?? 1 };
    },
    runHelper: async (args) => {
      events.push("helper");
      helperArgs.push(args);
      return options.helper ? options.helper() : { ok: true };
    },
    log: async (message) => {
      events.push("log");
      logs.push(message);
    },
    now: () => {
      const value = clock.shift();
      if (value === undefined) throw Error("The test clock ran out.");
      return value;
    },
    selfPid: SELF,
  });
  return { stop, events, logs, confirms, helperArgs };
}

test("a request that does not fit is refused before anything is read", async () => {
  for (const bad of [
    { ...request, port: 0 },
    { ...request, port: 70000 },
    { ...request, port: 65150.5 },
    { ...request, pid: -1 },
    { ...request, created: "" },
    { ...request, address: "x".repeat(101) },
    null,
  ]) {
    const { stop, events } = setup();
    await expect(stop(bad)).rejects.toBeInstanceOf(ZodError);
    expect(events).toEqual([]);
  }
});

test("Windows is read again, not from the cache, and a failed read stops nothing", async () => {
  for (const fault of [
    Object.assign(Error("slow"), { timedOut: true }),
    Error("broken"),
  ]) {
    const { stop, events } = setup({ read: () => Promise.reject(fault) });
    await expect(stop(request)).rejects.toHaveProperty(
      "message",
      stopFailure(fault, "list"),
    );
    expect(events).toEqual(["read:fresh"]);
  }
  expect(stopFailure(Object.assign(Error(), { timedOut: true }), "list")).toBe(
    "Windows took longer than 30 seconds to list the ports in use, so nothing was stopped. Inspect again.",
  );
  expect(stopFailure(Error(), "list")).toBe(
    "Launchpad could not read the ports in use from Windows, so nothing was stopped. Details are in the app log.",
  );
});

test("the listener must be found again and be governed, or nothing is asked or stopped", async () => {
  const cases: { rows: Listener[]; governedRange?: boolean }[] = [
    { rows: [] },
    { rows: [listener({ port: 65151 })] },
    { rows: [listener({ address: "0.0.0.0" })] },
    { rows: [listener({ pid: 7101 })] },
    { rows: [listener({ created: "2026-01-02T00:00:00Z" })] },
    { rows: [listener({ protected: true })] },
    { rows: [listener()], governedRange: false },
  ];
  for (const c of cases) {
    const { stop, events } = setup(c);
    await expect(stop(request)).rejects.toHaveProperty("message", GOVERNED);
    expect(events).toEqual(["read:fresh", "model"]);
  }
  // The launcher itself is never governed.
  const self = setup({ rows: [listener({ pid: SELF })] });
  await expect(self.stop({ ...request, pid: SELF })).rejects.toHaveProperty(
    "message",
    GOVERNED,
  );
  expect(self.events).toEqual(["read:fresh", "model"]);
});

test("the Stop button shows exactly when the check before a Stop allows it", async () => {
  const inRange = newRegistry();
  inRange.ranges.samples = { start: 65100, end: 65199 };
  const assigned = newRegistry();
  assigned.assignments = [
    {
      repo: "sample-app",
      path: "",
      framework: "",
      default_port: 65150,
      status: "active",
      source: "",
      note: "",
    },
  ];
  const cases: [string, Listener, Registry, boolean][] = [
    ["protected", listener({ protected: true }), inRange, false],
    ["Launchpad itself", listener({ pid: SELF }), inRange, false],
    ["no start time", listener({ created: "" }), inRange, false],
    ["assigned port", listener(), assigned, true],
    ["port in a range", listener(), inRange, true],
    ["port in neither", listener(), newRegistry(), false],
  ];
  for (const [name, row, registry, allowed] of cases) {
    const shown = reconcile(
      [row],
      [{ registry, origin: "Local registry", readOnly: false }],
      SELF,
    ).listeners[0].stoppable;
    expect(shown, name).toBe(allowed);
    // The page sends the row it shows; the check decides on its own read.
    const { stop, events } = setup({ rows: [row], registry });
    await stop(row).catch(() => false);
    expect(events.includes("confirm"), name).toBe(shown);
  }
});

test("the check refuses a Stop the rule does not allow, whatever the page says", async () => {
  const row = listener({ protected: true });
  const { stop, events, helperArgs } = setup({ rows: [row] });
  await expect(stop({ ...row, stoppable: true })).rejects.toHaveProperty(
    "message",
    GOVERNED,
  );
  expect(events).toEqual(["read:fresh", "model"]);
  expect(helperArgs).toEqual([]);
});

test("the confirm box names the process and each of its ports once, with Cancel as the default", async () => {
  const { stop, confirms } = setup({
    rows: [
      listener(),
      listener({ address: "::1" }),
      listener({ port: 65160 }),
      listener({ port: 65170, pid: 7200, name: "other-sample" }),
    ],
  });
  await stop(request);
  expect(confirms).toEqual([
    {
      type: "warning",
      buttons: ["Cancel", "Force stop"],
      defaultId: 0,
      cancelId: 0,
      title: "Stop this process?",
      message: "Force stop sample-server (PID 7100)?",
      detail:
        "This terminates the process, including these listening ports: 65150, 65160",
    },
  ]);
});

test("Cancel gives false and stops nothing", async () => {
  const { stop, events, logs } = setup({ response: 0 });
  await expect(stop(request)).resolves.toBe(false);
  expect(events).toEqual(["read:fresh", "model", "confirm"]);
  expect(logs).toEqual([]);
});

test("a confirmation older than 15 seconds stops nothing", async () => {
  const late = setup({ clock: [1000, 16001] });
  await expect(late.stop(request)).rejects.toHaveProperty(
    "message",
    "Confirmation expired. Inspect and try again.",
  );
  expect(late.events).toEqual(["read:fresh", "model", "confirm"]);

  const onTime = setup({ clock: [1000, 16000, 16000, 16010] });
  await expect(onTime.stop(request)).resolves.toBe(true);
  expect(onTime.events).toContain("helper");
});

test("the helper gets the port, address, owner, start time and the launcher's PID", async () => {
  const { stop, helperArgs } = setup();
  await stop(request);
  expect(helperArgs).toEqual([
    [
      "-Port",
      "65150",
      "-Address",
      "127.0.0.1",
      "-Owner",
      "7100",
      "-Created",
      CREATED,
      "-LauncherPid",
      String(SELF),
    ],
  ]);
});

test("a fault of the helper is logged, answered in plain words and drops the cache", async () => {
  for (const fault of [
    Object.assign(Error("slow"), { timedOut: true }),
    Error("broken"),
  ]) {
    const { stop, events, logs } = setup({
      helper: () => Promise.reject(fault),
      clock: [1000, 2000, 3000, 3400],
    });
    await expect(stop(request)).rejects.toHaveProperty(
      "message",
      stopFailure(fault, "stop"),
    );
    expect(logs).toEqual([
      `Stop PID 7100 on port 65150 failed after 400 ms: ${String(fault)}`,
    ]);
    expect(events).toEqual([
      "read:fresh",
      "model",
      "confirm",
      "helper",
      "log",
      "invalidate",
    ]);
  }
  expect(stopFailure(Object.assign(Error(), { timedOut: true }), "stop")).toBe(
    "Windows took longer than 30 seconds to stop the process, so Launchpad stopped waiting. The process may or may not have stopped; the list shows what is running now.",
  );
  expect(stopFailure(Error(), "stop")).toBe(
    "Windows could not stop the process. Details are in the app log.",
  );
});

test("a refusal of the helper drops the cache, is logged and gives the helper's own message", async () => {
  const refused = setup({
    helper: async () => ({ ok: false, message: "The owner changed." }),
  });
  await expect(refused.stop(request)).rejects.toHaveProperty(
    "message",
    "The owner changed.",
  );
  expect(refused.logs).toEqual([
    "Stop PID 7100 on port 65150 refused after 250 ms: The owner changed.",
  ]);
  expect(refused.events).toEqual([
    "read:fresh",
    "model",
    "confirm",
    "helper",
    "invalidate",
    "log",
  ]);

  const silent = setup({ helper: async () => ({ ok: false }) });
  await expect(silent.stop(request)).rejects.toHaveProperty(
    "message",
    "Windows could not stop the process. Details are in the app log.",
  );
  expect(silent.logs).toEqual([
    "Stop PID 7100 on port 65150 refused after 250 ms: undefined",
  ]);
});

test("a stop that succeeds drops the cache, is logged and gives true, in this order", async () => {
  const { stop, events, logs } = setup();
  await expect(stop(request)).resolves.toBe(true);
  expect(events).toEqual([
    "read:fresh",
    "model",
    "confirm",
    "helper",
    "invalidate",
    "log",
  ]);
  expect(logs).toEqual(["Stopped PID 7100 on port 65150 in 250 ms"]);
});
