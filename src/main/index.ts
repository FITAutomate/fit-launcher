import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  Tray,
  Menu,
  nativeImage,
  nativeTheme,
  screen,
  shell,
} from "electron";
import fs from "node:fs/promises";
import { z } from "zod";
import path from "node:path";
import os from "node:os";
import { feedbackIssueUrl } from "./feedback";
import { Store } from "./store";
import { dataLocation, resolveLaunch } from "./paths";
import { windowsHelper } from "./windows";
import {
  WorkspaceSchema,
  LayoutSchema,
  RegistrySchema,
  ActionSchema,
  type Listener,
  type AppState,
  type ImportPreview,
} from "../shared/schema";
import { discover, folderKey, gitRemote } from "./discovery";
import { detectEditor, launchAction } from "./launch-actions";
import {
  portModel,
  governed,
  scanFailure,
  stopFailure,
  type Scan,
} from "./ports";
import { validateTransfer } from "./profile";
import { createGuide } from "./project-guide";
import { MIN_WINDOW } from "../shared/board-size";
import {
  nextWindowState,
  placeWindow,
  readWindowState,
  writeWindowState,
  type Tracked,
  type WindowEvent,
} from "./window-state";
// A stored and matched Windows identity, so it must not follow productName.
// It names the Start with Windows Run value that earlier versions wrote (the
// login item calls below pass no name, so Windows uses this id) and it groups
// taskbar pins. Set before anything reads login items or makes a window.
app.setAppUserModelId("electron.app.FIT Launcher");
const dataDir = dataLocation(process.execPath, process.argv, app.isPackaged);
app.setPath("userData", path.join(dataDir, "session"));
app.setAppLogsPath(path.join(dataDir, "logs"));
let win: BrowserWindow;
let tray: Tray;
let quitting = false;
const store = new Store(dataDir);
const guide = createGuide({
  store,
  chooseFolder: async () => {
    const result = await dialog.showOpenDialog(win, {
      properties: ["openDirectory", "createDirectory"],
    });
    return result.canceled ? null : result.filePaths[0] || null;
  },
});
const guidePages = {
  "git-download": "https://git-scm.com/downloads/win",
  "git-for-windows": "https://gitforwindows.org/",
};
const resources = () =>
  app.isPackaged
    ? process.resourcesPath
    : path.join(process.cwd(), "resources");
let scanController: AbortController | undefined;
let pendingImport: unknown;
let pendingImportRevision = "";
const pickedSources = new Set<string>();
let cachedListeners: Listener[] = [];
let snapshotAt = 0;
let activeSnapshot: Promise<Listener[]> | undefined;
async function listeners(fresh = false) {
  if (!fresh && Date.now() - snapshotAt < 5000) return cachedListeners;
  if (activeSnapshot && !fresh) return activeSnapshot;
  const began = Date.now();
  const operation = windowsHelper<Listener[]>(resources(), "snapshot.ps1")
    .then((rows) => {
      void store.log(
        `ports scan: ${rows.length} listeners in ${Date.now() - began} ms`,
      );
      cachedListeners = rows.map((x) => ({
        ...x,
        protected: x.protected || x.pid === process.pid,
      }));
      snapshotAt = Date.now();
      return cachedListeners;
    })
    .catch((e: unknown) => {
      void store.log(
        `ports scan failed after ${Date.now() - began} ms: ${String(e)}`,
      );
      throw e;
    })
    .finally(() => {
      activeSnapshot = undefined;
    });
  activeSnapshot = operation;
  return operation;
}
async function state(): Promise<AppState> {
  await store.refresh();
  nativeTheme.themeSource = store.workspace.theme;
  const resolved: AppState["resolved"] = {};
  await Promise.all(
    store.workspace.launches.map(async (entry) => {
      try {
        const target = resolveLaunch(store.workspace, entry);
        resolved[entry.id] = {
          path: target,
          exists: await fs.stat(target).then(
            (x) => x.isDirectory(),
            () => false,
          ),
          githubUrl: entry.githubUrl || (await gitRemote(target)),
        };
      } catch {
        resolved[entry.id] = {
          path: entry.absolutePath || entry.relativePath || "",
          exists: false,
          githubUrl: "",
        };
      }
    }),
  );
  const login = app.getLoginItemSettings({
    path: process.execPath,
    args: ["--data-dir", dataDir],
  });
  return {
    version: app.getVersion(),
    workspace: store.workspace,
    layout: store.layout,
    registry: store.registry,
    revision: await store.revision(),
    dataDir,
    startup: login.openAtLogin,
    startupPath: process.execPath,
    warnings: store.warnings,
    editorDetected: await detectEditor(),
    resolved,
  };
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    win?.show();
    win?.focus();
  });
  app
    .whenReady()
    .then(async () => {
      try {
        await store.init();
      } catch (e) {
        dialog.showErrorBox(
          "Choose a writable data location",
          String(e) +
            "\nMove the portable folder or launch with --data-dir <folder>.",
        );
        app.exit(1);
        return;
      }
      nativeTheme.themeSource = store.workspace.theme;
      const backgroundColor = () =>
        nativeTheme.shouldUseDarkColors ? "#0d1320" : "#f4f6fb";
      // The saved bounds go to the constructor: one setBounds after it lands
      // at the wrong size on a screen whose scale differs from the main one.
      // The minimum that the place is fitted to here is MIN_WINDOW, a content
      // size and so below the outer minimum; fitMinimum below grows a window
      // that is smaller than the real one.
      const placed = placeWindow(
        readWindowState(dataDir),
        screen.getAllDisplays(),
        screen.getPrimaryDisplay(),
        MIN_WINDOW,
      );
      win = new BrowserWindow({
        ...placed.bounds,
        show: false,
        title: "FIT Launcher",
        backgroundColor: backgroundColor(),
        webPreferences: {
          preload: path.join(__dirname, "preload.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      // The smallest window. MIN_WINDOW is a content size; the minimum is set
      // on the outer size, which adds what the frame and the menu bar take.
      // The menu bar is not always laid out yet when the window is made or
      // first painted, so this runs again when it is painted and each time
      // the content is laid out, and a window below the new minimum grows to
      // it.
      const fitMinimum = () => {
        const [outerWidth, outerHeight] = win.getSize();
        const [contentWidth, contentHeight] = win.getContentSize();
        const min = {
          width: MIN_WINDOW.width + outerWidth - contentWidth,
          height: MIN_WINDOW.height + outerHeight - contentHeight,
        };
        win.setMinimumSize(min.width, min.height);
        if (outerWidth < min.width || outerHeight < min.height)
          win.setSize(
            Math.max(outerWidth, min.width),
            Math.max(outerHeight, min.height),
          );
      };
      fitMinimum();
      win.once("ready-to-show", fitMinimum);
      win.contentView.on("bounds-changed", fitMinimum);
      win.show();
      if (placed.maximized) win.maximize();
      // What is saved, and the size the window reported for it; see
      // nextWindowState. A window nobody touched writes nothing.
      const { width, height } = win.getNormalBounds();
      let tracked: Tracked = { saved: placed, reported: { width, height } };
      nativeTheme.on("updated", () => {
        if (!win.isDestroyed()) win.setBackgroundColor(backgroundColor());
      });
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      win.webContents.on("will-navigate", (e) => e.preventDefault());
      // A minimized window reports itself as not maximized, so it changes
      // nothing. getNormalBounds: a maximized window keeps the size and place
      // it restores to.
      const saveWindow = (event: WindowEvent) => {
        if (win.isMinimized()) return;
        const next = nextWindowState(tracked, event, win.getNormalBounds());
        const changed =
          JSON.stringify(next.saved) !== JSON.stringify(tracked.saved);
        tracked = next;
        if (changed) writeWindowState(dataDir, next.saved);
      };
      win.on("resized", () => saveWindow("resized"));
      win.on("moved", () => saveWindow("moved"));
      win.on("maximize", () => saveWindow("maximize"));
      win.on("unmaximize", () => saveWindow("unmaximize"));
      win.on("close", (e) => {
        saveWindow("close");
        if (!quitting) {
          e.preventDefault();
          win.hide();
        }
      });
      const size = 32,
        buffer = Buffer.alloc(size * size * 4);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const i = (y * size + x) * 4;
          const mark =
            (x > 7 && x < 13 && y > 7 && y < 25) ||
            (y > 7 && y < 12 && x > 7 && x < 25) ||
            (y > 15 && y < 19 && x > 7 && x < 21);
          buffer[i] = mark ? 205 : 32;
          buffer[i + 1] = mark ? 186 : 23;
          buffer[i + 2] = mark ? 111 : 16;
          buffer[i + 3] = 255;
        }
      const icon = nativeImage.createFromBitmap(buffer, {
        width: size,
        height: size,
      });
      win.setIcon(icon);
      tray = new Tray(icon);
      tray.setToolTip("FIT Launcher");
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: "Open FIT Launcher", click: () => win.show() },
          { label: "Quit", click: () => app.quit() },
        ]),
      );
      tray.on("click", () => {
        win.show();
        win.focus();
      });
      ipcMain.handle(
        "launcher",
        async (event, op: string, ...args: unknown[]) => {
          if (
            event.sender !== win.webContents ||
            event.senderFrame !== win.webContents.mainFrame
          )
            throw Error("Untrusted caller.");
          try {
            if (op === "state") return await state();
            if (op === "feedback") {
              await shell.openExternal(
                feedbackIssueUrl(args[0], {
                  version: app.getVersion(),
                  windows: os.release(),
                  arch: process.arch,
                }),
              );
              return;
            }
            if (op === "save") {
              await store.save(
                WorkspaceSchema.parse(args[0]),
                z.string().parse(args[1]),
              );
              return await state();
            }
            if (op === "registry") {
              await store.saveRegistry(
                RegistrySchema.parse(args[0]),
                z.string().parse(args[1]),
              );
              return await state();
            }
            if (op === "layout") {
              await store.saveLayout(LayoutSchema.parse(args[0]));
              return;
            }
            if (op === "pick") {
              const kind = z
                .enum(["folder", "editor", "registry", "shortcuts"])
                .parse(args[0]);
              const result = await dialog.showOpenDialog(win, {
                properties: [kind === "folder" ? "openDirectory" : "openFile"],
                filters:
                  kind === "editor"
                    ? [{ name: "Windows application", extensions: ["exe"] }]
                    : kind === "folder"
                      ? []
                      : [
                          {
                            name:
                              kind === "shortcuts"
                                ? "PowerShell functions"
                                : "YAML registry",
                            extensions:
                              kind === "shortcuts" ? ["ps1"] : ["yaml", "yml"],
                          },
                        ],
              });
              const selected = result.canceled ? null : result.filePaths[0];
              if (selected) pickedSources.add(selected);
              return selected;
            }
            if (op === "folderKeys") {
              const paths = z
                .array(z.string().max(32767))
                .max(10000)
                .parse(args[0]);
              return await Promise.all(
                paths.map(async (p): Promise<[string, string]> => [
                  p,
                  await folderKey(p),
                ]),
              );
            }
            if (op === "scan") {
              scanController?.abort();
              const controller = (scanController = new AbortController());
              return await discover(store.workspace, controller.signal);
            }
            if (op === "cancelScan") {
              scanController?.abort();
              return;
            }
            if (op === "launch") {
              await launchAction(
                store.workspace,
                z.string().parse(args[0]),
                ActionSchema.parse(args[1]),
                resources(),
              );
              return;
            }
            if (op === "ports") {
              // ports(false) answers at once with the registry alone, for the
              // page to show while Windows is read.
              let scan: Scan = { state: "reading" };
              if (z.boolean().optional().parse(args[0]) !== false)
                try {
                  scan = { state: "read", listeners: await listeners() };
                } catch (e) {
                  scan = { state: "failed", message: scanFailure(e) };
                }
              return await portModel(
                scan,
                store.registry,
                store.workspace.externalRegistry,
                process.pid,
              );
            }
            if (op === "stop") {
              const target = z
                .object({
                  port: z.number().int().min(1).max(65535),
                  address: z.string().max(100),
                  pid: z.number().int().positive(),
                  created: z.string().min(1),
                })
                .parse(args[0]);
              // listeners() logs the raw error; the page gets plain words.
              const observed = await listeners(true).catch((e: unknown) => {
                throw Error(stopFailure(e, "list"));
              });
              const current = observed.find(
                (x) =>
                  x.port === target.port &&
                  x.address === target.address &&
                  x.pid === target.pid &&
                  x.created === target.created,
              );
              const model = await portModel(
                { state: "read", listeners: observed },
                store.registry,
                store.workspace.externalRegistry,
                process.pid,
              );
              if (!current || !governed(current, model, process.pid))
                throw Error(
                  "Owner changed, identity unavailable, or this process is not governed. Inspect again.",
                );
              const began = Date.now();
              const answer = await dialog.showMessageBox(win, {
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
              if (Date.now() - began > 15000)
                throw Error("Confirmation expired. Inspect and try again.");
              // The script answers a refusal as { ok: false, message } in
              // plain words; only a fault or a timeout rejects.
              const helperAt = Date.now();
              const about = `PID ${current.pid} on port ${current.port}`;
              let result: { ok: boolean; message?: string };
              try {
                result = await windowsHelper(resources(), "stop-port.ps1", [
                  "-Port",
                  String(current.port),
                  "-Address",
                  current.address,
                  "-Owner",
                  String(current.pid),
                  "-Created",
                  current.created,
                  "-LauncherPid",
                  String(process.pid),
                ]);
              } catch (e) {
                await store.log(
                  `Stop ${about} failed after ${Date.now() - helperAt} ms: ${String(e)}`,
                );
                throw Error(stopFailure(e, "stop"));
              } finally {
                // The page scans again next; it must read Windows, not the cache.
                snapshotAt = 0;
              }
              if (!result.ok) {
                await store.log(
                  `Stop ${about} refused after ${Date.now() - helperAt} ms: ${result.message}`,
                );
                throw Error(result.message || stopFailure(null, "stop"));
              }
              await store.log(
                `Stopped ${about} in ${Date.now() - helperAt} ms`,
              );
              return true;
            }
            if (op === "importShortcuts") {
              const source = z.string().parse(args[0]);
              if (!pickedSources.has(source))
                throw Error("Choose the source file first.");
              return await windowsHelper<ImportPreview>(
                resources(),
                "import-shortcuts.ps1",
                ["-Path", source],
              );
            }
            if (op === "exportConfig") {
              const chosen = await dialog.showSaveDialog(win, {
                defaultPath: "fit-launcher-profile.json",
                filters: [
                  { name: "FIT Launcher profile", extensions: ["json"] },
                ],
              });
              if (chosen.canceled || !chosen.filePath) return false;
              await fs.writeFile(
                chosen.filePath,
                JSON.stringify(await store.transfer(), null, 2),
                "utf8",
              );
              return true;
            }
            if (op === "importConfig") {
              pendingImport = undefined;
              const chosen = await dialog.showOpenDialog(win, {
                properties: ["openFile"],
                filters: [
                  { name: "FIT Launcher profile", extensions: ["json"] },
                ],
              });
              if (chosen.canceled) return null;
              const input = JSON.parse(
                await fs.readFile(chosen.filePaths[0], "utf8"),
              );
              const profile = validateTransfer(input);
              pendingImport = profile;
              pendingImportRevision = await store.revision();
              return {
                summary: `Replace this profile with ${profile.workspace.launches.length} shortcuts, ${profile.workspace.roots.length} scan roots and ${profile.registry.assignments.length} local assignments.\nRoots: ${profile.workspace.roots.map((r) => r.path).join("; ") || "none"}.\nConnected source: ${profile.workspace.externalRegistry || "none"} (disabled after import).\nExisting entries are replaced, not merged. Current data will be backed up. Startup and shell integration start disabled. Review/edit scan roots in Settings after import.`,
              };
            }
            if (op === "applyImport") {
              if (!pendingImport)
                throw Error("Choose and preview a profile first.");
              if (pendingImportRevision !== (await store.revision()))
                throw Error("Profile changed. Preview the import again.");
              const input = pendingImport;
              pendingImport = undefined;
              await store.replace(input);
              app.setLoginItemSettings({
                openAtLogin: false,
                path: process.execPath,
                args: ["--data-dir", dataDir],
              });
              return await state();
            }
            if (op === "startup") {
              const enabled = z.boolean().parse(args[0]);
              if (!app.isPackaged && enabled)
                throw Error(
                  "Enable startup from the packaged app, not the development executable.",
                );
              app.setLoginItemSettings({
                openAtLogin: enabled,
                path: process.execPath,
                args: ["--data-dir", dataDir],
              });
              return await state();
            }
            if (op === "guideGit") return await guide.git();
            if (op === "guideCheck") return await guide.check(args[0]);
            if (op === "guideSignIn") return await guide.signIn();
            if (op === "guidePlace") return await guide.place();
            if (op === "guideDownload") return await guide.download();
            if (op === "guideUseExisting") return await guide.useExisting();
            if (op === "guideCancel") {
              await guide.cancel();
              return;
            }
            if (op === "guideOpen") {
              await shell.openExternal(
                guidePages[
                  z.enum(["git-download", "git-for-windows"]).parse(args[0])
                ],
              );
              return;
            }
            if (op === "keepOnTop") {
              win.setAlwaysOnTop(z.boolean().parse(args[0]));
              return win.isAlwaysOnTop();
            }
            if (op === "quit") {
              app.quit();
              return;
            }
            throw Error("Unknown operation.");
          } catch (e) {
            await store.log(`${op}: ${String(e)}`);
            throw e;
          }
        },
      );
      await win.loadFile(path.join(__dirname, "renderer", "index.html"));
    })
    .catch((e) => {
      dialog.showErrorBox("FIT Launcher", String(e));
      app.exit(1);
    });
  app.on("before-quit", (e) => {
    quitting = true;
    // Quitting during a download stops Git and removes the unfinished folder
    // before Launcher exits.
    const stopping = guide.cancel();
    if (stopping) {
      e.preventDefault();
      void stopping.finally(() => app.quit());
    }
  });
  app.on("window-all-closed", () => {});
}
