import { test, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// scripts/build-label.cjs is what forge.config.cjs asks for the label of a
// packaged build. These tests run it as the build does, against a fixture
// repository with two commits.
const script = path.resolve("scripts/build-label.cjs");
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
let repo: string;
const git = (...args: string[]) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.com",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd: repo, encoding: "utf8" },
  ).trim();
const commit = (text: string) => {
  fs.writeFileSync(path.join(repo, "file.txt"), text);
  git("add", "file.txt");
  git("commit", "--quiet", "-m", text);
  return git("rev-parse", "HEAD");
};
/** The label a build in the fixture repository gets. */
const label = (env: Record<string, string> = {}) => {
  const clean = { ...process.env, ...env };
  // The pull request check sets BUILD_COMMIT for the whole job.
  if (!("BUILD_COMMIT" in env)) delete clean.BUILD_COMMIT;
  return execFileSync(process.execPath, [script], {
    cwd: repo,
    env: clean,
    encoding: "utf8",
  }).trim();
};
const today = () => new Date().toISOString().slice(0, 10);

beforeAll(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), "fit-label-"));
  git("init", "--quiet");
});
afterAll(() => fs.rmSync(repo, { recursive: true, force: true }));

test("two builds of different commits never get the same label", () => {
  const day = today();
  const first = commit("one");
  const firstLabel = label();
  const second = commit("two");
  const secondLabel = label();
  expect(second).not.toBe(first);
  expect(secondLabel).not.toBe(firstLabel);
  // Skip the exact text when the day changed while the test ran.
  if (day !== today()) return;
  expect(firstLabel).toBe(`${version}+${day}-${first.slice(0, 7)}`);
  expect(secondLabel).toBe(`${version}+${day}-${second.slice(0, 7)}`);
});

test("BUILD_COMMIT names the commit when the checkout is not it", () => {
  commit("three");
  const named = "0123456789abcdef0123456789abcdef01234567";
  expect(label({ BUILD_COMMIT: named })).toMatch(/-0123456$/);
});
