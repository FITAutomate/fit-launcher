import type { Listener, PortAssignment } from "./schema";

/**
 * What the Ports page is told. The main process works these answers out once,
 * in reconcile, and sends them in the snapshot; the page only looks them up.
 * Pure: no Electron, no Node, no React.
 */

// Listed in first-match order: the earliest state that applies wins.
export const portStates = {
  "dead-path": { mark: "×", label: "Dead path" },
  "wrong-process": { mark: "≠", label: "Wrong process" },
  listening: { mark: "✓", label: "Listening" },
  "reserved-down": { mark: "○", label: "Reserved, down" },
  "assigned-down": { mark: "○", label: "Assigned, down" },
  unregistered: { mark: "!", label: "In use, unregistered" },
  service: { mark: "S", label: "Windows service" },
  free: { mark: "", label: "Free" },
} as const;
export type PortState = keyof typeof portStates;
const order = Object.keys(portStates) as PortState[];

export function portState(
  assignment:
    Pick<PortAssignment, "pathExists" | "verified" | "status"> | undefined,
  listener: Listener | undefined,
  system: Listener | undefined,
): PortState {
  const listening = !!(listener || system);
  if (assignment) {
    if (!assignment.pathExists) return "dead-path";
    if (listening)
      return assignment.verified === "mismatch" ? "wrong-process" : "listening";
    return assignment.status === "active" ? "assigned-down" : "reserved-down";
  }
  if (listener) return "unregistered";
  if (system) return "service";
  return "free";
}

export interface PortCell {
  port: number;
  state: PortState;
  /** The distinct names of the apps assigned to the port. */
  apps: string[];
  label: string;
}

// Display order of the chips, most urgent to look at first. This is not the
// first-match order of the state rules; that is the order of portStates.
export const chipOrder: PortState[] = [
  "listening",
  "wrong-process",
  "dead-path",
  "unregistered",
  "service",
  "assigned-down",
  "reserved-down",
];
/** The states a folded range shows: live or needing a look. */
export const foldedStates = chipOrder.slice(0, 4);
/** The states the page summary counts as "to look at". */
export const lookStates: PortState[] = [
  "wrong-process",
  "dead-path",
  "unregistered",
];

type Span = { start: number; end: number };
const inRange = (range: Span) => (port: number) =>
  port >= range.start && port <= range.end;

/**
 * The one rule for Stop: may this listener be stopped. The main process uses
 * it for the Stop button (each listener's `stoppable`) and for the check
 * before a Stop, which always runs it again on a fresh read of Windows.
 */
export function governed(
  listener: Listener,
  claims: {
    assignments: readonly { default_port: number }[];
    ranges: Record<string, Span>;
  },
  selfPid: number,
) {
  return (
    !listener.protected &&
    listener.pid !== selfPid &&
    !!listener.created &&
    (claims.assignments.some((a) => a.default_port === listener.port) ||
      Object.values(claims.ranges).some((r) => inRange(r)(listener.port)))
  );
}

export interface RangeCounts {
  known: number;
  live: number;
  free: number;
}
/** An assignment that needs a look, with why in plain words. */
export interface ReviewRow {
  key: string;
  repo: string;
  port: number;
  note: string;
}
export interface Told {
  /** Every port in use, in port order. Any other port is free. */
  cells: PortCell[];
  /** By the key of each range. */
  counts: Record<string, RangeCounts>;
  /** Live follows the range counts; to look at covers the ports the page shows. */
  summary: { live: number; look: number };
  review: ReviewRow[];
}

// A port claimed by several registries shows its most urgent state.
function cellOf(
  port: number,
  assigned: readonly PortAssignment[],
  owners: readonly Listener[],
  systemPids: ReadonlySet<number>,
): PortCell {
  const listener = owners.find((x) => !systemPids.has(x.pid)),
    system = owners.find((x) => systemPids.has(x.pid));
  const state = assigned.length
    ? order[
        Math.min(
          ...assigned.map((a) => order.indexOf(portState(a, listener, system))),
        )
      ]
    : portState(undefined, listener, system);
  const apps = [...new Set(assigned.map((x) => x.repo))];
  const parts = [
    "Port " + port,
    apps.length ? apps.join(", ") : "Unassigned",
    portStates[state].label,
  ];
  if (state === "listening" || state === "wrong-process")
    parts.push(
      ...new Set(
        owners.map((x) => `${x.name || "Unknown process"} PID ${x.pid}`),
      ),
    );
  return { port, state, apps, label: parts.join(" · ") };
}
export const freeCell = (port: number) => cellOf(port, [], [], new Set());

/** The cell of any port: the told cell of a port in use, else a free one. */
export function cellAt(view: Pick<Told, "cells">) {
  const cells = new Map(view.cells.map((x) => [x.port, x]));
  return (port: number) => cells.get(port) ?? freeCell(port);
}

export function told(facts: {
  assignments: readonly PortAssignment[];
  listeners: readonly Listener[];
  systems: readonly Listener[];
  ranges: Record<string, Span>;
}): Told {
  const { assignments, listeners } = facts;
  const systemPids = new Set(facts.systems.map((x) => x.pid)),
    known = new Set(assignments.map((x) => x.default_port));
  // The only ports that can be in any state but Free, so nothing walks a range.
  const cells = [...new Set([...known, ...listeners.map((x) => x.port)])]
    .sort((a, b) => a - b)
    .map((port) =>
      cellOf(
        port,
        assignments.filter((x) => x.default_port === port),
        listeners.filter((x) => x.port === port),
        systemPids,
      ),
    );
  // Live: an assigned port that something listens on.
  const live = new Set(
    listeners.map((x) => x.port).filter((p) => known.has(p)),
  );
  const counts: Record<string, RangeCounts> = {};
  for (const [key, range] of Object.entries(facts.ranges)) {
    const within = inRange(range);
    const knownIn = [...known].filter(within).length,
      unassigned = new Set(
        listeners.map((x) => x.port).filter((p) => within(p) && !known.has(p)),
      );
    counts[key] = {
      known: knownIn,
      live: [...live].filter(within).length,
      free: range.end - range.start + 1 - knownIn - unassigned.size,
    };
  }
  // To look at leaves out unassigned listeners outside every range.
  const ranges = Object.values(facts.ranges).map(inRange);
  const look = cells.filter(
    (x) =>
      (known.has(x.port) || ranges.some((within) => within(x.port))) &&
      lookStates.includes(x.state),
  ).length;
  const review = assignments
    .filter((x) => x.conflict || x.verified === "mismatch")
    .map((x) => ({
      key: x.origin + x.default_port + x.repo,
      repo: x.repo,
      port: x.default_port,
      note:
        (x.conflict ? "More than one assignment claims this port. " : "") +
        (x.verified === "mismatch"
          ? `Process command points to ${x.actualRepo}.`
          : ""),
    }));
  return { cells, counts, summary: { live: live.size, look }, review };
}
