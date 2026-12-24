import { test, expect } from "vitest";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Settings from "../src/renderer/Settings";
import {
  newLayout,
  newRegistry,
  newWorkspace,
  type AppState,
} from "../src/shared/schema";

const base = path.join(os.tmpdir(), "fit-help");
const state: AppState = {
  version: "0.0.0-test",
  workspace: {
    ...newWorkspace(),
    roots: [
      { id: "alpha", path: path.join(base, "Alpha"), depth: 2 },
      { id: "beta", path: path.join(base, "Beta"), depth: 3 },
    ],
  },
  layout: newLayout(),
  registry: newRegistry(),
  revision: "r1",
  dataDir: path.join(base, "data"),
  startup: false,
  startupPath: path.join(base, "app", "FIT Launcher.exe"),
  warnings: [],
  editorDetected: "",
  resolved: {},
};
const render = (wizard: boolean, roots = state.workspace.roots) =>
  renderToStaticMarkup(
    React.createElement(Settings, {
      state: { ...state, workspace: { ...state.workspace, roots } },
      save: async () => {},
      refresh: async () => {},
      notify: () => {},
      onClose: () => {},
      wizard,
    }),
  );
const topics = (html: string) =>
  [...html.matchAll(/aria-label="Help: ([^"]+)"/g)].map((m) =>
    m[1].replaceAll("&amp;", "&"),
  );

test("every setting has one closed Help named for its item, Depth once for many directories", () => {
  const html = render(false);
  expect(topics(html)).toEqual([
    "Appearance",
    "Directories to scan",
    "Depth",
    "Tools and registry connection",
    "Editor executable",
    "Connected registry",
    "Local registry",
    "Import PowerShell folder shortcuts",
    "Portable profile import / export",
    "PowerShell integration",
    "Startup and storage",
  ]);
  // Depth help sits once, in the first directory row beside its Depth field.
  const rows = html.split('class="root-row"').slice(1);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toContain('aria-label="Help: Depth"');
  const buttons = [...html.matchAll(/<button[^>]*class="help-toggle"[^>]*>/g)];
  expect(buttons).toHaveLength(11);
  for (const [button] of buttons) {
    expect(button).toContain('type="button"');
    expect(button).toContain('aria-expanded="false"');
  }
  const notes = [...html.matchAll(/<div[^>]*class="help-note"[^>]*>/g)];
  expect(notes).toHaveLength(11);
  for (const [note] of notes) expect(note).toContain("hidden");
});

test("the welcome screen shows the same Help for the items it has", () => {
  const html = render(true);
  expect(topics(html)).toEqual([
    "Directories to scan",
    "Depth",
    "Tools and registry connection",
    "Editor executable",
    "Connected registry",
  ]);
  const settings = render(false);
  for (const text of [
    "Launchpad looks inside these folders for projects",
    "How many folder levels to look down.",
    "Choose the program that opens your projects",
    "The program that opens when you press Editor on a card.",
    "A file that lists which app uses which port",
  ]) {
    expect(html).toContain(text);
    expect(settings).toContain(text);
  }
});

test("with no directory in the list there is no Depth help", () => {
  for (const wizard of [false, true])
    expect(topics(render(wizard, []))).not.toContain("Depth");
});
