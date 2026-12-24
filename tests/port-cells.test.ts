import { test, expect } from "vitest";
import {
  outsideRanges,
  pageSummary,
  plainError,
  portCells,
  portState,
  rangeChips,
  rangeCounts,
  portStates,
  rangeName,
  registryChips,
  registryCell,
  registryLabel,
} from "../src/renderer/port-cells";
import { reconcile } from "../src/main/ports";
import type {
  Listener,
  PortAssignment,
  PortSnapshot,
} from "../src/shared/schema";

const listener = (port: number, extra: Partial<Listener> = {}): Listener => ({
  port,
  address: "127.0.0.1",
  pid: 100,
  name: "node",
  command: "",
  created: "2026-01-01T00:00:00Z",
  service: "",
  protected: false,
  ...extra,
});
const assignment = (
  port: number,
  extra: Partial<PortAssignment> = {},
): PortAssignment => ({
  repo: "demo-" + port,
  path: "C:/fixtures/demo-" + port,
  framework: "",
  default_port: port,
  status: "active",
  source: "",
  note: "",
  origin: "Local registry",
  readOnly: false,
  listening: false,
  owners: [],
  pathExists: true,
  verified: "down",
  actualRepo: "",
  conflict: false,
  ...extra,
});

test("each table row maps to its state, first match winning", () => {
  const live = listener(5100),
    system = listener(5100, { pid: 4, protected: true, name: "System" });
  const dead = assignment(5100, { pathExists: false, verified: "mismatch" });
  expect(portState(dead, live, undefined)).toBe("dead-path");
  expect(portState(dead, undefined, undefined)).toBe("dead-path");
  expect(
    portState(assignment(5100, { verified: "mismatch" }), live, undefined),
  ).toBe("wrong-process");
  expect(
    portState(assignment(5100, { verified: "unknown" }), live, undefined),
  ).toBe("listening");
  expect(
    portState(assignment(5100, { verified: "match" }), undefined, system),
  ).toBe("listening");
  expect(
    portState(assignment(5100, { status: "reserved" }), undefined, undefined),
  ).toBe("reserved-down");
  expect(portState(assignment(5100), undefined, undefined)).toBe(
    "assigned-down",
  );
  expect(portState(undefined, live, system)).toBe("unregistered");
  expect(portState(undefined, undefined, system)).toBe("service");
  expect(portState(undefined, undefined, undefined)).toBe("free");
});

const snapshot = (extra: Partial<PortSnapshot>): PortSnapshot => ({
  scan: { state: "read" },
  at: "",
  listeners: [],
  assignments: [],
  ranges: {},
  drift: [],
  systems: [],
  observed: [],
  errors: [],
  ...extra,
});

test("cells name the app and owner, and a port in several registries shows its most urgent state", () => {
  const owner = listener(5100, { pid: 321, name: "node" }),
    system = listener(5105, { pid: 4, protected: true, name: "System" });
  const model = snapshot({
    listeners: [owner, listener(5104, { pid: 500 }), system],
    systems: [system],
    assignments: [
      assignment(5100, { repo: "local-app", verified: "unknown" }),
      assignment(5100, {
        repo: "connected-app",
        verified: "mismatch",
        readOnly: true,
      }),
      assignment(5101, { status: "reserved" }),
    ],
  });
  const cell = portCells(model);
  expect(cell(5100)).toEqual({
    port: 5100,
    state: "wrong-process",
    apps: ["local-app", "connected-app"],
    label:
      "Port 5100 · local-app, connected-app · Wrong process · node PID 321",
  });
  expect(cell(5101).label).toBe("Port 5101 · demo-5101 · Reserved, down");
  expect(cell(5104).state).toBe("unregistered");
  expect(cell(5105)).toEqual({
    port: 5105,
    state: "service",
    apps: [],
    label: "Port 5105 · Unassigned · Windows service",
  });
  expect(cell(5106).state).toBe("free");
});

test("range counts cover the whole range and outside assignments get their own strip", () => {
  const system = listener(5300, { pid: 4, protected: true });
  const model = snapshot({
    ranges: {
      apps: {
        start: 5100,
        end: 5299,
        note: "",
        origin: "Local registry",
        name: "apps",
      },
    },
    listeners: [
      listener(5100),
      listener(5100, { address: "::1" }),
      listener(5250),
      system,
      listener(5280, { pid: 4, protected: true }),
    ],
    systems: [system],
    assignments: [
      assignment(5100),
      assignment(5100, { origin: "connected.yaml" }),
      assignment(5200),
      assignment(6000),
      assignment(4000),
    ],
  });
  expect(rangeCounts(model.ranges.apps, model)).toEqual({
    known: 2,
    live: 1,
    free: 200 - 2 - 2,
  });
  expect(outsideRanges(model)).toEqual([4000, 6000]);
});

test("a snapshot range carries its registry and key, and the key stays its identity", () => {
  const model = reconcile(
    [],
    [
      {
        registry: {
          ranges: { web_apps: { start: 4300, end: 4399, note: "Web apps" } },
          assignments: [],
        },
        origin: "C:\\fixtures\\registry\\local-dev-ports.yaml",
        readOnly: true,
      },
    ],
    1,
  );
  expect(model.ranges).toEqual({
    "C:\\fixtures\\registry\\local-dev-ports.yaml / web_apps": {
      start: 4300,
      end: 4399,
      note: "Web apps",
      origin: "C:\\fixtures\\registry\\local-dev-ports.yaml",
      name: "web_apps",
    },
  });
});

// One port in every state, two of them past the 120th port of the range.
const range = {
  start: 5100,
  end: 5299,
  note: "",
  origin: "Local registry",
  name: "apps",
};
const system = listener(5104, { pid: 4, protected: true, name: "System" });
const everyState = snapshot({
  ranges: { apps: range },
  systems: [system],
  listeners: [
    listener(5110),
    listener(5101),
    listener(5102),
    listener(5103, { pid: 7 }),
    system,
  ],
  assignments: [
    assignment(5250, { pathExists: false }),
    assignment(5260),
    assignment(5101, { verified: "mismatch" }),
    assignment(5110, { verified: "unknown" }),
    assignment(5102, { verified: "match" }),
    assignment(5105, { status: "reserved" }),
    assignment(5111, { pathExists: false }),
  ],
});

test("a folded range shows its live and notable ports, an open one every port in use", () => {
  const cell = portCells(everyState);
  const show = (open: boolean) =>
    rangeChips(range, everyState, cell, open).map((x) => [x.state, x.port]);
  expect(show(false)).toEqual([
    ["listening", 5102],
    ["listening", 5110],
    ["wrong-process", 5101],
    ["dead-path", 5111],
    ["dead-path", 5250],
    ["unregistered", 5103],
  ]);
  expect(show(true)).toEqual([
    ...show(false),
    ["service", 5104],
    ["assigned-down", 5260],
    ["reserved-down", 5105],
  ]);
  expect(show(true).length).toBe(200 - rangeCounts(range, everyState).free);
});

test("the summary counts live ports once and only the ports the page shows to look at", () => {
  const model = snapshot({
    ranges: {
      a: { ...range, end: 5199 },
      b: { ...range, start: 5150, name: "b" },
    },
    listeners: [
      listener(5160),
      listener(5170),
      listener(6000),
      listener(7000, { pid: 9 }),
    ],
    assignments: [
      assignment(5160, { verified: "mismatch" }),
      assignment(5180, { pathExists: false }),
      assignment(6000, { verified: "unknown" }),
    ],
  });
  // Live: 5160 (wrong process) and 6000 (outside the ranges). To look at:
  // 5160, the dead path 5180 and the unassigned listener 5170, not 7000.
  expect(pageSummary(model, portCells(model))).toEqual({ live: 2, look: 3 });
});

test("a range is named by a short note, else by its key made readable", () => {
  expect(rangeName({ name: "apps", note: " Web apps " })).toBe("Web apps");
  expect(rangeName({ name: "apps", note: "Node.js apps" })).toBe(
    "Node.js apps",
  );
  for (const note of [
    "A note that runs well past forty characters",
    "Web apps for staging.",
    "Web apps\nfor staging",
    "",
  ])
    expect(rangeName({ name: "fit_web_astro", note })).toBe("Fit web astro");
  expect(rangeName({ name: "API-tools" })).toBe("API tools");
  expect(rangeName({ name: "--" })).toBe("--");
});

test("the registry of a range shows as its file name", () => {
  expect(registryLabel("Local registry")).toBe("Local registry");
  expect(registryLabel("C:\\fixtures\\registry\\local-dev-ports.yaml")).toBe(
    "local-dev-ports.yaml",
  );
  expect(registryLabel("/srv/fixtures/a.yaml")).toBe("a.yaml");
});

test("without a scan a range lists its assigned ports with their apps and no state", () => {
  const model = snapshot({
    scan: { state: "reading" },
    assignments: [
      assignment(5103, { repo: "app-b" }),
      assignment(5101, { repo: "app-a" }),
      assignment(5101, { repo: "app-a", origin: "fixture.yaml" }),
      assignment(5200),
    ],
  });
  const chips = registryChips({ start: 5100, end: 5110 }, model);
  expect(chips).toEqual([
    { port: 5101, apps: ["app-a"], label: "Port 5101 · app-a" },
    { port: 5103, apps: ["app-b"], label: "Port 5103 · app-b" },
  ]);
  expect(registryCell(model)(5105).label).toBe("Port 5105 · Unassigned");
  for (const { label } of [...chips, registryCell(model)(5105)])
    for (const state of Object.values(portStates))
      expect(label).not.toContain(state.label);
});

test("plainError drops Electron's IPC wrapper and keeps a plain message", () => {
  expect(
    plainError(
      Error(
        "Error invoking remote method 'launcher': Error: Port owner changed. Inspect again.",
      ),
    ),
  ).toBe("Port owner changed. Inspect again.");
  expect(plainError(Error("Stop canceled."))).toBe("Error: Stop canceled.");
});
