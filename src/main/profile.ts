import path from "node:path";
import { z } from "zod";
import {
  WorkspaceSchema,
  LayoutSchema,
  RegistrySchema,
  type Workspace,
  type Registry,
} from "../shared/schema";
import { resolveLaunch } from "./paths";
import type { Store } from "./store";
export function validateWorkspace(input: unknown): Workspace {
  const value = WorkspaceSchema.parse(input);
  if (new Set(value.launches.map((x) => x.id)).size !== value.launches.length)
    throw Error("Duplicate shortcut IDs.");
  if (new Set(value.roots.map((x) => x.id)).size !== value.roots.length)
    throw Error("Duplicate root IDs.");
  for (const root of value.roots)
    if (!path.isAbsolute(root.path))
      throw Error("Scan roots must be absolute folders.");
  for (const launch of value.launches) resolveLaunch(value, launch);
  const aliases = value.launches.flatMap((x) =>
    x.shellName ? [x.shellName.toLowerCase()] : [],
  );
  if (new Set(aliases).size !== aliases.length)
    throw Error("PowerShell shortcut names must be unique.");
  return value;
}
export function validateRegistry(input: unknown): Registry {
  const value = RegistrySchema.parse(input);
  const ports = value.assignments.map((x) => x.default_port);
  if (new Set(ports).size !== ports.length)
    throw Error("Local assignments must use unique ports.");
  return value;
}
export function validateTransfer(input: unknown) {
  const value = z
    .object({
      schemaVersion: z.literal(1),
      workspace: WorkspaceSchema,
      layout: LayoutSchema,
      registry: RegistrySchema,
    })
    .parse(input);
  value.workspace = validateWorkspace(value.workspace);
  value.registry = validateRegistry(value.registry);
  for (const id of Object.keys(value.layout.positions))
    if (!value.workspace.launches.some((x) => x.id === id))
      throw Error("Imported layout references a missing shortcut.");
  return value;
}
/**
 * The profile import: a preview, then an apply that replaces the whole
 * profile. A preview is used once, and only while the profile is unchanged
 * since it was made. The caller passes the file dialog, the file read and the
 * Start with Windows switch in, so a test reaches each check without Electron.
 */
export function createProfileImport({
  pick,
  read,
  store,
  disableStartup,
}: {
  pick: () => Promise<{ canceled: boolean; filePaths: string[] }>;
  read: (file: string) => Promise<string>;
  store: Pick<Store, "revision" | "replace">;
  disableStartup: () => void;
}) {
  let pending: unknown;
  let pendingRevision = "";
  return {
    async preview(): Promise<{ summary: string } | null> {
      pending = undefined;
      const chosen = await pick();
      if (chosen.canceled) return null;
      const input = JSON.parse(await read(chosen.filePaths[0]));
      const profile = validateTransfer(input);
      pending = profile;
      pendingRevision = await store.revision();
      return {
        summary: `Replace this profile with ${profile.workspace.launches.length} shortcuts, ${profile.workspace.roots.length} scan roots and ${profile.registry.assignments.length} local assignments.\nRoots: ${profile.workspace.roots.map((r) => r.path).join("; ") || "none"}.\nConnected source: ${profile.workspace.externalRegistry || "none"} (disabled after import).\nExisting entries are replaced, not merged. Current data will be backed up. Startup and shell integration start disabled. Review/edit scan roots in Settings after import.`,
      };
    },
    async apply() {
      if (!pending) throw Error("Choose and preview a profile first.");
      if (pendingRevision !== (await store.revision()))
        throw Error("Profile changed. Preview the import again.");
      const input = pending;
      pending = undefined;
      await store.replace(input);
      disableStartup();
    },
  };
}
