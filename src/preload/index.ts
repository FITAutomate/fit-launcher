import { contextBridge, ipcRenderer } from "electron";
import type { Bridge } from "../shared/bridge";
import { plainRequest } from "./request";
const request = plainRequest((op, ...args) =>
  ipcRenderer.invoke("launcher", op, ...args),
);
const bridge: Bridge = {
  state: () => request("state"),
  save: (...a) => request("save", ...a),
  layout: (...a) => request("layout", ...a),
  registry: (...a) => request("registry", ...a),
  pick: (...a) => request("pick", ...a),
  folderKeys: (...a) => request("folderKeys", ...a),
  scan: () => request("scan"),
  cancelScan: () => request("cancelScan"),
  launch: (...a) => request("launch", ...a),
  ports: (...a) => request("ports", ...a),
  stop: (...a) => request("stop", ...a),
  importShortcuts: (...a) => request("importShortcuts", ...a),
  exportConfig: () => request("exportConfig"),
  importConfig: () => request("importConfig"),
  applyImport: () => request("applyImport"),
  startup: (...a) => request("startup", ...a),
  feedback: (...a) => request("feedback", ...a),
  quit: () => request("quit"),
  keepOnTop: (...a) => request("keepOnTop", ...a),
  guideGit: () => request("guideGit"),
  guideCheck: (...a) => request("guideCheck", ...a),
  guideSignIn: () => request("guideSignIn"),
  guidePlace: () => request("guidePlace"),
  guideDownload: () => request("guideDownload"),
  guideUseExisting: () => request("guideUseExisting"),
  guideCancel: () => request("guideCancel"),
  guideOpen: (...a) => request("guideOpen", ...a),
};
contextBridge.exposeInMainWorld("launcher", bridge);
