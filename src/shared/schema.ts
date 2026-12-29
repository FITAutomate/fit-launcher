import { z } from "zod";
import type { RangeCounts, ReviewRow, Told } from "./port-view";
import { DEFAULT_GROUP_NAME } from "./launch-groups";
export const RootSchema = z.object({
  id: z.string().min(1),
  path: z.string().min(1),
  depth: z.number().int().min(1).max(12).default(4),
});
export const LaunchSchema = z
  .object({
    id: z.string(),
    label: z.string().trim().min(1).max(100),
    group: z.string().max(80).default(DEFAULT_GROUP_NAME),
    rootId: z.string().optional(),
    relativePath: z.string().optional(),
    absolutePath: z.string().optional(),
    shellName: z
      .string()
      .regex(/^[A-Za-z][A-Za-z0-9-]{0,63}$/)
      .optional(),
    githubUrl: z.string().optional(),
  })
  .refine((x) => !!x.absolutePath || !!x.rootId, "A folder is required");
export const ThemeSchema = z.enum(["system", "light", "dark"]);
export const WorkspaceSchema = z.object({
  schemaVersion: z.literal(1),
  theme: ThemeSchema.default("system"),
  setupComplete: z.boolean().default(false),
  roots: z.array(RootSchema).default([]),
  launches: z.array(LaunchSchema).default([]),
  editor: z.string().default(""),
  externalRegistry: z.string().default(""),
  shellIntegration: z.boolean().default(false),
});
export const LayoutSchema = z.object({
  schemaVersion: z.literal(1),
  positions: z
    .record(
      z.string(),
      z.object({ x: z.number().finite(), y: z.number().finite() }),
    )
    .default({}),
  viewport: z
    .object({
      x: z.number().finite(),
      y: z.number().finite(),
      zoom: z.number().min(0.01).max(4),
    })
    .default({ x: 0, y: 0, zoom: 1 }),
  // Launch groups. Optional with defaults, so older layout.json files and
  // profile exports load unchanged and older builds can still read this file.
  // The order of the groups is not stored here: `positions` already carries
  // it (see orderFromPositions in src/renderer/launch-layout.ts).
  sort: z.enum(["name", "custom"]).default("name"),
  foldedGroups: z.array(z.string().max(80)).default([]),
  // Group text -> palette key (src/renderer/group-palette.ts), not a colour value.
  groupColors: z.record(z.string(), z.string().max(40)).default({}),
});
export const RangeSchema = z
  .object({
    start: z.number().int().min(1).max(65535),
    end: z.number().int().min(1).max(65535),
    note: z.string().optional(),
  })
  .refine((x) => x.start <= x.end, "Range end must follow start");
export const AssignmentSchema = z.object({
  repo: z.string().min(1),
  path: z.string().default(""),
  framework: z.string().default(""),
  default_port: z.number().int().min(1).max(65535),
  status: z.string().default("active"),
  source: z.string().default(""),
  note: z.string().default(""),
  surface: z.string().optional(),
});
export const RegistrySchema = z.object({
  schemaVersion: z.literal(1).optional(),
  last_updated: z.string().optional(),
  ranges: z.record(z.string(), RangeSchema).default({}),
  assignments: z.array(AssignmentSchema).default([]),
});
/**
 * The outer shape of a connected (read-only) registry. Its ranges and
 * assignments are checked one at a time in src/main/ports.ts, so one entry
 * that cannot be read is skipped and the rest of the file still shows.
 */
export const ConnectedRegistrySchema = z.object({
  schemaVersion: z.literal(1).optional(),
  ranges: z.record(z.string(), z.unknown()).default({}),
  assignments: z.array(z.unknown()).default([]),
});
export type Root = z.infer<typeof RootSchema>;
export type Workspace = z.infer<typeof WorkspaceSchema>;
export type Launch = z.infer<typeof LaunchSchema>;
export type Layout = z.infer<typeof LayoutSchema>;
export type Registry = z.infer<typeof RegistrySchema>;
export type Assignment = z.infer<typeof AssignmentSchema>;
export const newWorkspace = (): Workspace =>
  WorkspaceSchema.parse({ schemaVersion: 1 });
export const newLayout = (): Layout => LayoutSchema.parse({ schemaVersion: 1 });
export const newRegistry = (): Registry =>
  RegistrySchema.parse({ schemaVersion: 1 });
export interface AppState {
  version: string;
  workspace: Workspace;
  layout: Layout;
  registry: Registry;
  revision: string;
  dataDir: string;
  startup: boolean;
  startupPath: string;
  warnings: string[];
  editorDetected: string;
  resolved: Record<
    string,
    { path: string; exists: boolean; githubUrl: string }
  >;
}
export interface Discovery {
  path: string;
  name: string;
  rootId: string;
  relativePath: string;
  isRepo: boolean;
  hint: string;
  githubUrl: string;
  modified: string;
}
export interface Listener {
  port: number;
  address: string;
  pid: number;
  name: string;
  command: string;
  created: string;
  service: string;
  protected: boolean;
}
/** An assignment as the registries alone know it. */
export interface RegisteredAssignment extends Assignment {
  origin: string;
  readOnly: boolean;
  pathExists: boolean;
  conflict: boolean;
}
/** A listener on the Ports page. */
export interface ShownListener extends Listener {
  /** For display only: Stop decides again on a fresh read of Windows. */
  stoppable: boolean;
}
/** An assignment with what Windows says about its port. */
export interface PortAssignment extends RegisteredAssignment {
  listening: boolean;
  owners: ShownListener[];
  verified: "match" | "mismatch" | "unknown" | "down";
  actualRepo: string;
}
/** A declared range in a snapshot, with the registry it comes from and its key there. */
export type PortRange = z.infer<typeof RangeSchema> & {
  origin: string;
  name: string;
};
/** Whether the ports in use were read from Windows for a snapshot. */
export type ScanState =
  | { state: "read" }
  | { state: "reading" }
  | { state: "failed"; message: string };
interface SnapshotBase {
  at: string;
  ranges: Record<string, PortRange>;
  errors: string[];
  review: ReviewRow[];
}
/** A snapshot for which Windows was read: the only one with Windows facts. */
export interface ReadSnapshot extends SnapshotBase, Told {
  scan: { state: "read" };
  listeners: ShownListener[];
  assignments: PortAssignment[];
  /** Unassigned listeners inside a declared range. */
  unassignedInRange: ShownListener[];
  systems: ShownListener[];
  /** Unassigned listeners outside every declared range. */
  observed: ShownListener[];
}
/** A snapshot for which Windows was not read: the registry alone. */
export interface UnreadSnapshot extends SnapshotBase {
  scan: Exclude<ScanState, { state: "read" }>;
  assignments: RegisteredAssignment[];
  counts: Record<string, Pick<RangeCounts, "known">>;
}
export type PortSnapshot = ReadSnapshot | UnreadSnapshot;
/** The one way to reach the Windows facts of a snapshot. */
export const isRead = (s: PortSnapshot): s is ReadSnapshot =>
  s.scan.state === "read";
export interface ImportRow {
  label: string;
  path: string;
  group: string;
  shellName: string;
}
export interface ImportPreview {
  rows: ImportRow[];
  skipped: string[];
}
export const ActionSchema = z.enum([
  "explorer",
  "editor",
  "terminal",
  "github",
  "copy-path",
]);
export type Action = z.infer<typeof ActionSchema>;
