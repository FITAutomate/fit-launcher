import { spawn, execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

// The one place Launchpad runs Git. Git is started directly with an argument
// array (never a shell), cannot prompt in a terminal, and is stopped with its
// child processes when the caller cancels.

/** Where Git may be, in order: PATH, then the Git for Windows install folders. */
export function gitCandidates(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string[] {
  const names = platform === "win32" ? ["git.exe"] : ["git.exe", "git"];
  const search = (env.PATH ?? env.Path ?? "")
    .split(platform === "win32" ? ";" : path.delimiter)
    .filter(Boolean);
  // An installer's PATH change does not reach a running Launchpad, but its
  // install folder does, so Check again finds a new install without a restart.
  const installs = [env.ProgramFiles, env["ProgramFiles(x86)"]]
    .filter(Boolean)
    .map((dir) => path.join(dir!, "Git", "cmd", "git.exe"));
  if (env.LOCALAPPDATA)
    installs.push(
      path.join(env.LOCALAPPDATA, "Programs", "Git", "cmd", "git.exe"),
    );
  return [
    ...search.flatMap((dir) => names.map((name) => path.join(dir, name))),
    ...installs,
  ];
}
/** Looked up on every call; nothing is cached. "" when Git is not here. */
export async function findGit(env: NodeJS.ProcessEnv = process.env) {
  for (const exe of gitCandidates(env))
    if (
      await fs.stat(exe).then(
        (x) => x.isFile(),
        () => false,
      )
    )
      return exe;
  return "";
}

export interface GitRun {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Why Launchpad ended the run, if it did. */
  stopped: "" | "cancelled" | "timeout";
}
const limit = 64 * 1024;
export function runGit(
  exe: string,
  args: string[],
  options: {
    cwd?: string;
    interactive?: boolean;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<GitRun> {
  const { GIT_ASKPASS, SSH_ASKPASS, ...inherited } = process.env;
  // Process environment, not Git configuration: nothing is written to config.
  const env: NodeJS.ProcessEnv = { ...inherited, GIT_TERMINAL_PROMPT: "0" };
  if (options.interactive) env.GCM_GITHUB_AUTHMODES = "browser";
  else env.GCM_INTERACTIVE = "never";
  if (options.signal?.aborted)
    return Promise.resolve({
      code: null,
      stdout: "",
      stderr: "",
      stopped: "cancelled",
    });
  return new Promise((resolve) => {
    const child = spawn(exe, args, {
      cwd: options.cwd,
      env,
      shell: false,
      windowsHide: true,
      // Its own process group elsewhere, so a stop reaches Git's helpers too.
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "",
      stopped: GitRun["stopped"] = "";
    child.stdout.on("data", (d) => {
      if (stdout.length < limit) stdout += d;
    });
    child.stderr.on("data", (d) => {
      stderr = (stderr + d).slice(-limit);
    });
    const stop = (why: GitRun["stopped"]) => {
      if (stopped || child.exitCode !== null || !child.pid) return;
      stopped = why;
      killTree(child.pid);
    };
    const onAbort = () => stop("cancelled");
    options.signal?.addEventListener("abort", onAbort);
    const timer = options.timeoutMs
      ? setTimeout(() => stop("timeout"), options.timeoutMs)
      : undefined;
    const done = (code: number | null) => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve({ code, stdout, stderr, stopped });
    };
    child.once("error", (e) => {
      stderr += String(e);
      done(null);
    });
    child.once("close", (code) => done(code));
  });
}
function killTree(pid: number) {
  if (process.platform === "win32")
    execFile(
      path.join(
        process.env.SystemRoot || "C:\\Windows",
        "System32",
        "taskkill.exe",
      ),
      ["/PID", String(pid), "/T", "/F"],
      { windowsHide: true },
      () => {},
    );
  else
    try {
      process.kill(-pid, "SIGKILL");
    } catch {}
}

const offline =
  /Could not resolve host|Failed to connect|Couldn't connect|Connection (?:timed out|refused|reset)|Operation timed out|Could not resolve proxy/i;
/** GitHub answers the same for a wrong link and a private project. */
export function classifyRemote(run: GitRun): "offline" | "refused" {
  return run.stopped === "timeout" || offline.test(run.stderr)
    ? "offline"
    : "refused";
}
// What Git prints when the remote refused the project: not there, private, or
// no access. The last two are its words for a file:// or ssh remote.
const refusedByRemote =
  /Repository not found|repository '[^']*' not found|Authentication failed|could not read (?:Username|Password)|terminal prompts disabled|returned error: 40[134]\b|does not appear to be a git repository|Could not read from remote repository/i;
/**
 * The check has already found the project, so a download is refused only when
 * Git says the remote refused it. Any other failure is failed, with Details.
 */
export function classifyClone(
  run: GitRun,
): "offline" | "refused" | "disk-full" | "no-permission" | "failed" {
  if (/No space left|not enough space|disk quota/i.test(run.stderr))
    return "disk-full";
  if (/Permission denied|Access is denied/i.test(run.stderr))
    return "no-permission";
  if (classifyRemote(run) === "offline") return "offline";
  return refusedByRemote.test(run.stderr) ? "refused" : "failed";
}
export function signInCancelled(run: GitRun) {
  return /cancel/i.test(run.stderr);
}
/** Git's message without user names, passwords or tokens, for Details. */
export function redact(text: string) {
  return text
    .replace(/(\w+:\/\/)[^/\s@]+@/g, "$1")
    .replace(/\bgh[pousr]_[A-Za-z0-9]+/g, "[removed]")
    .replace(/\bgithub_pat_[A-Za-z0-9_]+/g, "[removed]")
    .trim()
    .slice(-4096);
}
/** A configured helper that can sign in to GitHub (Git Credential Manager). */
export function isSignInHelper(value: string) {
  const helper = value.trim().replace(/^"|"$/g, "");
  return (
    /^manager(?:-core)?$/.test(helper) ||
    /git-credential-manager(?:-core)?(?:\.exe)?$/i.test(helper)
  );
}
/** Reads Git's configuration; never writes it. */
export async function hasSignInHelper(exe: string) {
  const run = await runGit(exe, ["config", "--get-all", "credential.helper"], {
    timeoutMs: 10000,
  });
  return run.stdout.split(/\r?\n/).some(isSignInHelper);
}
