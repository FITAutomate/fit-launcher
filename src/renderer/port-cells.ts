import type {
  Listener,
  PortAssignment,
  PortRange,
  PortSnapshot,
} from "../shared/schema";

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

export function portCells(snapshot: PortSnapshot) {
  const systemPids = new Set(snapshot.systems.map((x) => x.pid));
  return (port: number): PortCell => {
    const assigned = snapshot.assignments.filter(
        (x) => x.default_port === port,
      ),
      owners = snapshot.listeners.filter((x) => x.port === port),
      listener = owners.find((x) => !systemPids.has(x.pid)),
      system = owners.find((x) => systemPids.has(x.pid));
    // A port claimed by several registries shows its most urgent state.
    const state = assigned.length
      ? order[
          Math.min(
            ...assigned.map((a) =>
              order.indexOf(portState(a, listener, system)),
            ),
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
  };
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
/** The most tray cells one range draws. */
export const TRAY_LIMIT = 1000;

type Within = (port: number) => boolean;
const inRange =
  (range: { start: number; end: number }): Within =>
  (port) =>
    port >= range.start && port <= range.end;

// The only ports that can be in any state but Free, so nothing walks a range.
function inUse(snapshot: PortSnapshot, within: Within) {
  return [
    ...new Set([
      ...snapshot.assignments.map((x) => x.default_port),
      ...snapshot.listeners.map((x) => x.port),
    ]),
  ]
    .filter(within)
    .sort((a, b) => a - b);
}

// Live: an assigned port that something listens on.
function liveSet(snapshot: PortSnapshot) {
  const known = new Set(snapshot.assignments.map((x) => x.default_port));
  return new Set(
    snapshot.listeners.map((x) => x.port).filter((p) => known.has(p)),
  );
}

export function rangeCounts(
  range: { start: number; end: number },
  snapshot: PortSnapshot,
) {
  const within = inRange(range);
  const known = new Set(
      snapshot.assignments.map((x) => x.default_port).filter(within),
    ),
    live = [...liveSet(snapshot)].filter(within),
    unassigned = new Set(
      snapshot.listeners
        .map((x) => x.port)
        .filter((p) => within(p) && !known.has(p)),
    );
  return {
    known: known.size,
    live: live.length,
    free: range.end - range.start + 1 - known.size - unassigned.size,
  };
}

export function sortChips(cells: PortCell[]) {
  return [...cells].sort(
    (a, b) =>
      chipOrder.indexOf(a.state) - chipOrder.indexOf(b.state) ||
      a.port - b.port,
  );
}

/** The chips of a range: its live and notable ports, or every port in use when open. */
export function rangeChips(
  range: { start: number; end: number },
  snapshot: PortSnapshot,
  cellFor: (port: number) => PortCell,
  open: boolean,
) {
  const shown = open ? chipOrder : foldedStates;
  return sortChips(
    inUse(snapshot, inRange(range))
      .map(cellFor)
      .filter((cell) => shown.includes(cell.state)),
  );
}

/**
 * The top line of the page. Live follows the range counts; to look at covers
 * the ports the page shows, which leaves out unassigned listeners outside
 * every range.
 */
export function pageSummary(
  snapshot: PortSnapshot,
  cellFor: (port: number) => PortCell,
) {
  const ranges = Object.values(snapshot.ranges).map(inRange),
    known = new Set(snapshot.assignments.map((x) => x.default_port));
  const look = inUse(
    snapshot,
    (port) => known.has(port) || ranges.some((within) => within(port)),
  ).filter((port) => lookStates.includes(cellFor(port).state));
  return { live: liveSet(snapshot).size, look: look.length };
}

/**
 * The name of a range for a person: its note when the note reads as a title
 * (at most 40 characters, one line, no sentence punctuation), else its key
 * with underscores and dashes as spaces and the first letter upper-cased.
 */
export function rangeName(range: Pick<PortRange, "name" | "note">) {
  const note = range.note?.trim() || "";
  if (
    note &&
    note.length <= 40 &&
    !/[\r\n]/.test(note) &&
    !/[.!?;](\s|$)/.test(note)
  )
    return note;
  const key = range.name.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return key ? key[0].toUpperCase() + key.slice(1) : range.name;
}

/** The registry a range comes from, as a file name ("Local registry" stays as it is). */
export function registryLabel(origin: string) {
  return origin.split(/[\\/]/).filter(Boolean).pop() || origin;
}

/**
 * A port as the registry alone knows it, for a page that has not read
 * Windows: its apps and no state.
 */
export type RegistryCell = Omit<PortCell, "state">;
export function registryCell(snapshot: PortSnapshot) {
  return (port: number): RegistryCell => {
    const apps = [
      ...new Set(
        snapshot.assignments
          .filter((x) => x.default_port === port)
          .map((x) => x.repo),
      ),
    ];
    return {
      port,
      apps,
      label: `Port ${port} · ${apps.join(", ") || "Unassigned"}`,
    };
  };
}
/** The assigned ports of a range, in port order, as the registry knows them. */
export function registryChips(
  range: { start: number; end: number },
  snapshot: PortSnapshot,
) {
  const within = inRange(range);
  return [...new Set(snapshot.assignments.map((x) => x.default_port))]
    .filter(within)
    .sort((a, b) => a - b)
    .map(registryCell(snapshot));
}
export function outsideRanges(snapshot: PortSnapshot) {
  const ranges = Object.values(snapshot.ranges).map(inRange);
  return [...new Set(snapshot.assignments.map((x) => x.default_port))]
    .filter((p) => !ranges.some((within) => within(p)))
    .sort((a, b) => a - b);
}

/** An error from the main process as the page shows it, without Electron's IPC wrapper. */
export function plainError(e: unknown) {
  return String(e).replace(
    /^Error: Error invoking remote method '[^']*': (?:Error: )?/,
    "",
  );
}

export type Read<T> = { ok: true; value: T } | { ok: false; error: unknown };
// The page's reload rule: one read at a time. A load asked for during a read
// is not dropped: it runs once after it, and its promise settles only then.
// stale() drops the result of any read that began before it (Stop changed
// Windows), so the table never shows a read from before the Stop.
export function reloads<T>(read: () => Promise<T>, show: (r: Read<T>) => void) {
  let running: Promise<void> | undefined,
    again = false,
    epoch = 0;
  return {
    load(): Promise<void> {
      if (running) {
        again = true;
        return running;
      }
      running = (async () => {
        try {
          do {
            again = false;
            const began = epoch;
            let r: Read<T>;
            try {
              r = { ok: true, value: await read() };
            } catch (error) {
              r = { ok: false, error };
            }
            if (began === epoch) show(r);
            else again = true;
          } while (again);
        } finally {
          running = undefined;
        }
      })();
      return running;
    },
    stale() {
      epoch++;
    },
  };
}
