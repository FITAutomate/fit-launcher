import fs from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import { z } from "zod";
import {
  AssignmentSchema,
  ConnectedRegistrySchema,
  RangeSchema,
  type Registry,
  type Listener,
  type PortSnapshot,
  type PortAssignment,
  type ReadSnapshot,
  type ScanState,
  type ShownListener,
  type UnreadSnapshot,
} from "../shared/schema";
import { governed, told } from "../shared/port-view";
import { HELPER_TIMEOUT_MS } from "./windows";
const normalized = (value: string) =>
  value.replaceAll("/", "\\").replace(/\\$/, "").toLowerCase();
export function reconcile(
  listeners: Listener[],
  sources: { registry: Registry; origin: string; readOnly: boolean }[],
  selfPid: number,
  /** Whether an assignment's folder exists; portModel reads the disk first. */
  exists: (path: string) => boolean = () => true,
): ReadSnapshot {
  const ranges: ReadSnapshot["ranges"] = {};
  for (const source of sources)
    for (const [name, range] of Object.entries(source.registry.ranges))
      ranges[source.origin + " / " + name] = {
        ...range,
        origin: source.origin,
        name,
      };
  const claims = {
    assignments: sources.flatMap((x) => x.registry.assignments),
    ranges,
  };
  const shown: ShownListener[] = listeners.map((x) => ({
    ...x,
    stoppable: governed(x, claims, selfPid),
  }));
  const assignments: PortAssignment[] = [];
  for (const source of sources) {
    for (const row of source.registry.assignments) {
      const owners = shown.filter((x) => x.port === row.default_port);
      assignments.push({
        ...row,
        origin: source.origin,
        readOnly: source.readOnly,
        listening: owners.length > 0,
        owners,
        pathExists: row.path ? exists(row.path) : true,
        verified: owners.length ? "unknown" : "down",
        actualRepo: "",
        conflict: false,
      });
    }
  }
  const paths = assignments
    .filter((x) => x.path)
    .sort((a, b) => b.path.length - a.path.length);
  for (const item of assignments) {
    item.conflict =
      assignments.filter((x) => x.default_port === item.default_port).length >
      1;
    if (item.listening) {
      const identified = item.owners.map((owner) =>
        paths.find((p) => {
          const command = normalized(owner.command),
            folder = normalized(p.path);
          let offset = command.indexOf(folder);
          while (offset >= 0) {
            const after = command[offset + folder.length];
            if (!after || /[\\\s"']/.test(after)) return true;
            offset = command.indexOf(folder, offset + 1);
          }
          return false;
        }),
      );
      const wrong = identified.filter(
        (p) => p && normalized(p.path) !== normalized(item.path),
      );
      if (wrong.length) {
        item.verified = "mismatch";
        item.actualRepo = [...new Set(wrong.map((p) => p!.repo))].join(", ");
      } else if (
        identified.every(
          (p) => p && normalized(p.path) === normalized(item.path),
        )
      )
        item.verified = "match";
    }
  }
  const systems = shown.filter((x) => x.protected || x.pid === selfPid);
  const other = shown.filter(
    (x) =>
      !systems.includes(x) &&
      !assignments.some((a) => a.default_port === x.port),
  );
  const inRange = (p: number) =>
    Object.values(ranges).some((r) => p >= r.start && p <= r.end);
  assignments.sort(
    (a, b) =>
      Number(b.listening) - Number(a.listening) ||
      a.path.localeCompare(b.path) ||
      a.default_port - b.default_port,
  );
  return {
    scan: { state: "read" },
    at: new Date().toISOString(),
    listeners: shown,
    assignments,
    ranges,
    unassignedInRange: other.filter((x) => inRange(x.port)),
    systems,
    observed: other.filter((x) => !inRange(x.port)),
    errors: [],
    ...told({ assignments, listeners: shown, systems, ranges }),
  };
}
/**
 * Reads a connected registry entry by entry. An entry that cannot be read is
 * left out and named in plain words; no validation text reaches the page.
 */
export function readConnected(text: string, label: string) {
  const file = ConnectedRegistrySchema.safeParse(YAML.parse(text));
  if (!file.success)
    throw Error(`${label} is not a port registry Launchpad can read.`);
  const registry: Registry = { ranges: {}, assignments: [] },
    skipped: string[] = [];
  const reason = (raw: unknown, error: z.ZodError, whole: string) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      return "it is not an entry";
    const key = error.issues[0]?.path[0];
    if (typeof key !== "string") return whole;
    return key in raw ? `its ${key} is not valid` : `it has no ${key}`;
  };
  for (const [key, raw] of Object.entries(file.data.ranges)) {
    const range = RangeSchema.safeParse(raw);
    if (range.success) registry.ranges[key] = range.data;
    else
      skipped.push(
        `Range "${key}" in ${label} is not shown: ${reason(raw, range.error, "its end comes before its start")}.`,
      );
  }
  file.data.assignments.forEach((raw, i) => {
    const row = AssignmentSchema.safeParse(raw);
    if (row.success) {
      registry.assignments.push(row.data);
      return;
    }
    const entry = (raw && typeof raw === "object" ? raw : {}) as Record<
      string,
      unknown
    >;
    // A repo can have one entry per surface, so the surface tells them apart.
    const text = (x: unknown) =>
      typeof x === "string" && x.trim() !== "" ? x : "";
    const repo = text(entry.repo),
      surface = text(entry.surface);
    const name =
      (repo ? `"${repo}"` : `Entry ${i + 1}`) +
      (surface ? ` (${surface} surface)` : "");
    skipped.push(
      `${name} in ${label} is not shown: ${reason(raw, row.error, "it is not valid")}.`,
    );
  });
  return { registry, skipped };
}
/** What the ports op got from Windows: the listeners, or why it has none. */
export type Scan =
  | { state: "read"; listeners: Listener[] }
  | Exclude<ScanState, { state: "read" }>;
/** A scan failure in plain words for the page; the raw error goes to the app log. */
export function scanFailure(e: unknown) {
  return (e as { timedOut?: boolean } | null)?.timedOut
    ? `Windows took longer than ${HELPER_TIMEOUT_MS / 1000} seconds to list the ports in use, so Launchpad stopped waiting. The registry shows without live state.`
    : "Launchpad could not read the ports in use from Windows. The registry shows without live state. Details are in the app log.";
}
/**
 * A Stop fault in plain words for the page; the raw error goes to the app log.
 * "list" is the scan before the confirm box, when nothing has been stopped.
 * After the stop helper times out it may already have ended the process, so
 * that text does not say that nothing was stopped.
 */
export function stopFailure(e: unknown, step: "list" | "stop") {
  const timedOut = (e as { timedOut?: boolean } | null)?.timedOut;
  const limit = `Windows took longer than ${HELPER_TIMEOUT_MS / 1000} seconds`;
  if (step === "list")
    return timedOut
      ? `${limit} to list the ports in use, so nothing was stopped. Inspect again.`
      : "Launchpad could not read the ports in use from Windows, so nothing was stopped. Details are in the app log.";
  return timedOut
    ? `${limit} to stop the process, so Launchpad stopped waiting. The process may or may not have stopped; the list shows what is running now.`
    : "Windows could not stop the process. Details are in the app log.";
}
/**
 * The snapshot the Ports page is told. Without a read of Windows it holds the
 * registry alone: no Windows fact is copied into it.
 */
export function portModel(
  scan: Extract<Scan, { state: "read" }>,
  local: Registry,
  external: string,
  selfPid: number,
): Promise<ReadSnapshot>;
export function portModel(
  scan: Exclude<Scan, { state: "read" }>,
  local: Registry,
  external: string,
  selfPid: number,
): Promise<UnreadSnapshot>;
export function portModel(
  scan: Scan,
  local: Registry,
  external: string,
  selfPid: number,
): Promise<PortSnapshot>;
export async function portModel(
  scan: Scan,
  local: Registry,
  external: string,
  selfPid: number,
): Promise<PortSnapshot> {
  const sources = [
    { registry: local, origin: "Local registry", readOnly: false },
  ];
  const errors: string[] = [];
  if (external)
    try {
      const { registry, skipped } = readConnected(
        await fs.readFile(external, "utf8"),
        path.basename(external),
      );
      sources.push({ registry, origin: external, readOnly: true });
      errors.push(...skipped);
    } catch (e) {
      errors.push("Connected registry: " + String(e));
    }
  const folders = [
    ...new Set(
      sources.flatMap((x) => x.registry.assignments.map((a) => a.path)),
    ),
  ].filter(Boolean);
  const found = new Map(
    await Promise.all(
      folders.map(
        async (folder) =>
          [
            folder,
            await fs.stat(folder).then(
              (x) => x.isDirectory(),
              () => false,
            ),
          ] as const,
      ),
    ),
  );
  const model = reconcile(
    scan.state === "read" ? scan.listeners : [],
    sources,
    selfPid,
    (folder) => found.get(folder) ?? false,
  );
  model.errors = errors;
  if (scan.state === "read") return model;
  return {
    scan:
      scan.state === "failed"
        ? { state: "failed", message: scan.message }
        : { state: scan.state },
    at: model.at,
    ranges: model.ranges,
    errors: model.errors,
    review: model.review,
    assignments: model.assignments.map(
      ({ listening, owners, verified, actualRepo, ...registered }) =>
        registered,
    ),
    counts: Object.fromEntries(
      Object.entries(model.counts).map(([key, { known }]) => [key, { known }]),
    ),
  };
}
/** The confirm box Stop shows: the Electron message box options it uses. */
export type StopConfirm = {
  type: "warning";
  buttons: string[];
  defaultId: number;
  cancelId: number;
  title: string;
  message: string;
  detail: string;
};
/**
 * Stop on the Ports page: every safety check, in order, before the helper
 * ends a process. The caller passes Electron, Windows and the app log in, so
 * a test reaches each check without them.
 */
export function createStop({
  scans,
  model,
  confirm,
  runHelper,
  log,
  now = Date.now,
  selfPid,
}: {
  scans: { read(fresh: boolean): Promise<Listener[]>; invalidate(): void };
  model: (
    listeners: Listener[],
  ) => Promise<Pick<PortSnapshot, "assignments" | "ranges">>;
  confirm: (options: StopConfirm) => Promise<{ response: number }>;
  runHelper: (args: string[]) => Promise<{ ok: boolean; message?: string }>;
  log: (message: string) => Promise<void>;
  now?: () => number;
  selfPid: number;
}) {
  return async (request: unknown): Promise<boolean> => {
    const target = z
      .object({
        port: z.number().int().min(1).max(65535),
        address: z.string().max(100),
        pid: z.number().int().positive(),
        created: z.string().min(1),
      })
      .parse(request);
    // The scan logs the raw error; the page gets plain words.
    const observed = await scans.read(true).catch((e: unknown) => {
      throw Error(stopFailure(e, "list"));
    });
    const current = observed.find(
      (x) =>
        x.port === target.port &&
        x.address === target.address &&
        x.pid === target.pid &&
        x.created === target.created,
    );
    const snapshot = await model(observed);
    if (!current || !governed(current, snapshot, selfPid))
      throw Error(
        "Owner changed, identity unavailable, or this process is not governed. Inspect again.",
      );
    const began = now();
    const answer = await confirm({
      type: "warning",
      buttons: ["Cancel", "Force stop"],
      defaultId: 0,
      cancelId: 0,
      title: "Stop this process?",
      message: `Force stop ${current.name} (PID ${current.pid})?`,
      detail:
        "This terminates the process, including these listening ports: " +
        observed
          .filter((x) => x.pid === current.pid)
          .map((x) => x.port)
          .filter((v, i, a) => a.indexOf(v) === i)
          .join(", "),
    });
    if (answer.response !== 1) return false;
    if (now() - began > 15000)
      throw Error("Confirmation expired. Inspect and try again.");
    // The script answers a refusal as { ok: false, message } in
    // plain words; only a fault or a timeout rejects.
    const helperAt = now();
    const about = `PID ${current.pid} on port ${current.port}`;
    let result: { ok: boolean; message?: string };
    try {
      result = await runHelper([
        "-Port",
        String(current.port),
        "-Address",
        current.address,
        "-Owner",
        String(current.pid),
        "-Created",
        current.created,
        "-LauncherPid",
        String(selfPid),
      ]);
    } catch (e) {
      await log(
        `Stop ${about} failed after ${now() - helperAt} ms: ${String(e)}`,
      );
      throw Error(stopFailure(e, "stop"));
    } finally {
      // The page scans again next; it must read Windows, not the cache.
      scans.invalidate();
    }
    if (!result.ok) {
      await log(
        `Stop ${about} refused after ${now() - helperAt} ms: ${result.message}`,
      );
      throw Error(result.message || stopFailure(null, "stop"));
    }
    await log(`Stopped ${about} in ${now() - helperAt} ms`);
    return true;
  };
}
