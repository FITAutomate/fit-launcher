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
const render = (wizard: boolean) =>
  renderToStaticMarkup(
    React.createElement(Settings, {
      state,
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
    "Directories to scan",
    "Depth",
    "Editor executable",
    "Connected registry",
    "Local registry",
    "Import PowerShell folder shortcuts",
    "Portable profile import / export",
    "PowerShell integration",
    "Startup and storage",
  ]);
  expect(html.match(/class="root-row"/g)).toHaveLength(2);
  const buttons = [...html.matchAll(/<button[^>]*class="help-toggle"[^>]*>/g)];
  expect(buttons).toHaveLength(9);
  for (const [button] of buttons) {
    expect(button).toContain('type="button"');
    expect(button).toContain('aria-expanded="false"');
  }
  const notes = [...html.matchAll(/<div[^>]*class="help-note"[^>]*>/g)];
  expect(notes).toHaveLength(9);
  for (const [note] of notes) expect(note).toContain("hidden");
  // Depth 1 still checks the directory itself (discovery walks from depth 0).
  expect(html).toContain(
    "1 looks at each directory and the folders directly inside it.",
  );
});

test("the welcome screen shows the same Help for the items it has", () => {
  const html = render(true);
  expect(topics(html)).toEqual([
    "Directories to scan",
    "Depth",
    "Editor executable",
    "Connected registry",
  ]);
  const settings = render(false);
  for (const text of [
    "Launcher looks inside these folders for projects",
    "How many folder levels to look down.",
    "The program that opens when you press Editor on a card.",
    "A file that lists which app uses which port",
  ]) {
    expect(html).toContain(text);
    expect(settings).toContain(text);
  }
});

test("text the Help now says is gone; protective lines stay visible", () => {
  const html = render(false);
  for (const text of [
    "VS Code is detected when available",
    "optional, read-only",
    "Your editable expected ports",
    "Parse literal folder functions",
    "Export includes your roots",
    "Portable updates replace app",
    "Your profile is never modified automatically",
  ])
    expect(html).not.toContain(text);
  expect(html).toContain("Keep personal exports private.");
  expect(html).toContain("Existing command names are skipped.");
});
