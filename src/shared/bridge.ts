import type {
  AppState,
  Workspace,
  Layout,
  Registry,
  Discovery,
  PortSnapshot,
  ImportPreview,
  Action,
  Listener,
} from "./schema";
import type { FeedbackInput, FeedbackResult } from "./feedback";
import type {
  GuideGit,
  GuideCheck,
  GuideSignIn,
  GuidePlace,
  GuideReady,
  GuidePage,
} from "./guide";
/** A failed operation rejects with its plain message as a string, never with an Error (see `src/preload/request.ts`). */
export interface Bridge {
  state(): Promise<AppState>;
  save(workspace: Workspace, revision: string): Promise<AppState>;
  layout(layout: Layout): Promise<void>;
  registry(registry: Registry, revision: string): Promise<AppState>;
  pick(
    kind: "folder" | "editor" | "registry" | "shortcuts",
  ): Promise<string | null>;
  /** Each path with its `folderKey`: one key for every path to one folder. */
  folderKeys(paths: string[]): Promise<[string, string][]>;
  scan(): Promise<Discovery[]>;
  cancelScan(): Promise<void>;
  launch(id: string, action: Action): Promise<void>;
  ports(read?: boolean): Promise<PortSnapshot>;
  stop(listener: Listener): Promise<boolean>;
  importShortcuts(path: string): Promise<ImportPreview>;
  exportConfig(): Promise<boolean>;
  importConfig(): Promise<{ summary: string } | null>;
  applyImport(): Promise<AppState>;
  startup(enabled: boolean): Promise<AppState>;
  feedback(input: FeedbackInput): Promise<FeedbackResult>;
  quit(): Promise<void>;
  /** Keeps the window above other windows; gives the state it is now in. Not stored: off at every start. */
  keepOnTop(enabled: boolean): Promise<boolean>;
  guideGit(): Promise<GuideGit>;
  guideCheck(link: string): Promise<GuideCheck>;
  guideSignIn(): Promise<GuideSignIn>;
  guidePlace(): Promise<GuidePlace>;
  guideDownload(): Promise<GuideReady>;
  guideUseExisting(): Promise<GuideReady>;
  guideCancel(): Promise<void>;
  guideOpen(page: GuidePage): Promise<void>;
}
declare global {
  interface Window {
    launcher: Bridge;
  }
}
