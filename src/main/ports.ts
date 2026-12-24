import fs from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import type { z } from "zod";
import {
  AssignmentSchema,
  ConnectedRegistrySchema,
  RangeSchema,
  type Registry,
  type Listener,
  type PortSnapshot,
  type PortAssignment,
  type ScanState,
} from "../shared/schema";
import { HELPER_TIMEOUT_MS } from "./windows";
const normalized = (value: string) =>
  value.replaceAll("/", "\\").replace(/\\$/, "").toLowerCase();
export function reconcile(
  listeners: Listener[],
  sources: { registry: Registry; origin: string; readOnly: boolean }[],
  selfPid: number,
): PortSnapshot {
  const ranges: PortSnapshot["ranges"] = {};
  const assignments: PortAssignment[] = [];
  for (const source of sources) {
    for (const [name, range] of Object.entries(source.registry.ranges))
      ranges[source.origin + " / " + name] = {
        ...range,
        origin: source.origin,
        name,
      };
    for (const row of source.registry.assignments) {
      const owners = listeners.filter((x) => x.port === row.default_port);
      assignments.push({
        ...row,
        origin: source.origin,
        readOnly: source.readOnly,
        listening: owners.length > 0,
        owners,
        pathExists: true,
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
  const systems = listeners.filter((x) => x.protected || x.pid === selfPid);
  const other = listeners.filter(
    (x) =>
      !systems.includes(x) &&
      !assignments.some((a) => a.default_port === x.port),
  );
  const inRange = (p: number) =>
    Object.values(ranges).some((r) => p >= r.start && p <= r.end);
  return {
    scan: { state: "read" },
    at: new Date().toISOString(),
    listeners,
    assignments: assignments.sort(
      (a, b) =>
        Number(b.listening) - Number(a.listening) ||
        a.path.localeCompare(b.path) ||
        a.default_port - b.default_port,
    ),
    ranges,
    drift: other.filter((x) => inRange(x.port)),
    systems,
    observed: other.filter((x) => !inRange(x.port)),
    errors: [],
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
export async function portModel(
  scan: Scan,
  local: Registry,
  external: string,
  selfPid: number,
) {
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
  const model = reconcile(
    scan.state === "read" ? scan.listeners : [],
    sources,
    selfPid,
  );
  model.scan =
    scan.state === "failed"
      ? { state: "failed", message: scan.message }
      : { state: scan.state };
  for (const a of model.assignments) {
    if (a.path)
      a.pathExists = await fs.stat(a.path).then(
        (x) => x.isDirectory(),
        () => false,
      );
  }
  model.errors = errors;
  return model;
}
export function governed(
  listener: Listener,
  model: PortSnapshot,
  selfPid: number,
) {
  return (
    !listener.protected &&
    listener.pid !== selfPid &&
    !!listener.created &&
    (model.assignments.some((a) => a.default_port === listener.port) ||
      Object.values(model.ranges).some(
        (r) => listener.port >= r.start && listener.port <= r.end,
      ))
  );
}
