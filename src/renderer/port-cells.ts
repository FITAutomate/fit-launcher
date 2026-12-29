import type { PortRange, RegisteredAssignment } from "../shared/schema";
import { chipOrder, foldedStates, type PortCell } from "../shared/port-view";

/** The most tray cells one range draws. */
export const TRAY_LIMIT = 1000;

type Span = { start: number; end: number };
const inRange = (range: Span) => (port: number) =>
  port >= range.start && port <= range.end;
/** What the registry alone knows, with or without a read of Windows. */
type Registered = {
  assignments: readonly RegisteredAssignment[];
  ranges: Record<string, PortRange>;
};

export function sortChips(cells: PortCell[]) {
  return [...cells].sort(
    (a, b) =>
      chipOrder.indexOf(a.state) - chipOrder.indexOf(b.state) ||
      a.port - b.port,
  );
}

/** The chips of a range: its live and notable ports, or every port in use when open. */
export function rangeChips(range: Span, cells: PortCell[], open: boolean) {
  const shown = open ? chipOrder : foldedStates,
    within = inRange(range);
  return sortChips(
    cells.filter((cell) => within(cell.port) && shown.includes(cell.state)),
  );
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
export function registryCell(snapshot: Pick<Registered, "assignments">) {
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
  range: Span,
  snapshot: Pick<Registered, "assignments">,
) {
  const within = inRange(range);
  return [...new Set(snapshot.assignments.map((x) => x.default_port))]
    .filter(within)
    .sort((a, b) => a - b)
    .map(registryCell(snapshot));
}
export function outsideRanges(snapshot: Registered) {
  const ranges = Object.values(snapshot.ranges).map(inRange);
  return [...new Set(snapshot.assignments.map((x) => x.default_port))]
    .filter((p) => !ranges.some((within) => within(p)))
    .sort((a, b) => a - b);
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
