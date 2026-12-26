import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Store } from "./store";
import {
  folderKey,
  gitRemote,
  launchedFolders,
  pastedProjectLink,
} from "./discovery";
import {
  findGit,
  runGit,
  classifyRemote,
  classifyClone,
  signInCancelled,
  redact,
  hasSignInHelper,
  type GitRun,
} from "./git";
import { launchFor } from "../shared/root-cards";
import { typedGroup } from "../shared/launch-groups";
import type {
  GuideFailure,
  GuideFailureKind,
  GuideGit,
  GuideCheck,
  GuideSignIn,
  GuidePlace,
  GuideReady,
} from "../shared/guide";

// "Get a project from GitHub": one fixed guide. The main process keeps the
// link, the chosen folder and the running Git process; the renderer only asks
// for the next step and never sends a command or a path.

const fail = (kind: GuideFailureKind, run?: GitRun): GuideFailure => ({
  ok: false,
  kind,
  ...(run && redact(run.stderr) ? { details: redact(run.stderr) } : {}),
});
const sameLink = (a: string, b: string) =>
  !!a && a.toLowerCase() === b.toLowerCase();
const projectName = (url: string) => url.slice(url.lastIndexOf("/") + 1);

export function createGuide({
  store,
  chooseFolder,
}: {
  store: Pick<Store, "workspace" | "refresh" | "revision" | "save">;
  chooseFolder: () => Promise<string | null>;
}) {
  let session: {
    url: string;
    signedIn: boolean;
    target: string;
    /** The target already holds this project (place found it). */
    existing: boolean;
  } = { url: "", signedIn: false, target: "", existing: false };
  let running:
    { controller: AbortController; done: Promise<unknown> } | undefined;
  // Sign-in and download can be stopped; one runs at a time.
  async function track<T>(work: (signal: AbortSignal) => Promise<T>) {
    running?.controller.abort();
    await running?.done;
    const controller = new AbortController();
    const done = work(controller.signal);
    const current = (running = { controller, done: done.catch(() => {}) });
    try {
      return await done;
    } finally {
      if (running === current) running = undefined;
    }
  }
  async function checkRemote(
    exe: string,
    url: string,
    options: { interactive?: boolean; timeoutMs: number; signal?: AbortSignal },
  ) {
    return runGit(exe, ["ls-remote", "--heads", "--", url], options);
  }
  async function finish(url: string, target: string): Promise<GuideReady> {
    if (!sameLink(await gitRemote(target), url)) return fail("failed");
    const empty = (await fs.readdir(target)).every((name) => name === ".git");
    // The revision is read before the workspace it guards, so a change made
    // in between makes the save refuse rather than overwrite that change.
    const revision = await store.revision();
    await store.refresh();
    const workspace = store.workspace;
    const name = projectName(url);
    const known = (await launchedFolders(workspace)).get(
      await folderKey(target),
    );
    if (known)
      return {
        ok: true,
        cardId: known,
        name,
        path: target,
        empty,
        added: false,
      };
    const card = launchFor(workspace.roots, target, {
      id: randomUUID(),
      label: name,
      group: typedGroup(workspace.launches, "My projects"),
      githubUrl: url,
    });
    await store.save(
      { ...workspace, launches: [...workspace.launches, card] },
      revision,
    );
    return {
      ok: true,
      cardId: card.id,
      name,
      path: target,
      empty,
      added: true,
    };
  }

  const operations = {
    /** Starts the guide over and looks for Git. */
    async git(): Promise<GuideGit> {
      running?.controller.abort();
      session = { url: "", signedIn: false, target: "", existing: false };
      const exe = await findGit();
      if (!exe) return fail("no-git");
      const run = await runGit(exe, ["--version"], { timeoutMs: 10000 });
      if (run.code !== 0) return fail("no-git", run);
      return {
        ok: true,
        version: run.stdout.trim().replace(/^git version /, ""),
      };
    },
    async check(input: unknown): Promise<GuideCheck> {
      const url = pastedProjectLink(z.string().max(2000).parse(input));
      session = { ...session, url, target: "", existing: false };
      if (!url) return fail("bad-link");
      const exe = await findGit();
      if (!exe) return fail("no-git");
      // Never opens a sign-in window or waits for typed input.
      const run = await checkRemote(exe, url, { timeoutMs: 30000 });
      if (run.code === 0) return { ok: true, project: url };
      if (classifyRemote(run) === "offline") return fail("offline", run);
      return fail(session.signedIn ? "no-access" : "not-found-or-private", run);
    },
    async signIn(): Promise<GuideSignIn> {
      const { url } = session;
      if (!url) return fail("failed");
      const exe = await findGit();
      if (!exe) return fail("no-git");
      if (!(await hasSignInHelper(exe))) return fail("no-helper");
      const run = await track((signal) =>
        checkRemote(exe, url, {
          interactive: true,
          timeoutMs: 5 * 60000,
          signal,
        }),
      );
      if (run.code === 0) {
        session.signedIn = true;
        return { ok: true };
      }
      if (run.stopped === "cancelled" || signInCancelled(run))
        return fail("sign-in-cancelled", run);
      if (classifyRemote(run) === "offline") return fail("offline", run);
      session.signedIn = true;
      return fail("no-access", run);
    },
    async place(): Promise<GuidePlace> {
      const { url } = session;
      if (!url) return fail("failed");
      const parent = await chooseFolder();
      if (!parent) return null;
      const target = path.join(parent, projectName(url));
      const exists = await fs.lstat(target).then(
        () => true,
        () => false,
      );
      const existing = exists && sameLink(await gitRemote(target), url);
      session = { ...session, target, existing };
      if (exists)
        return {
          ok: false,
          kind: "folder-exists",
          target,
          sameProject: existing,
        };
      return { ok: true, target };
    },
    async download(): Promise<GuideReady> {
      const { url, target } = session;
      if (!url || !target) return fail("failed");
      const exe = await findGit();
      if (!exe) return fail("no-git");
      try {
        // Not recursive: Launchpad never writes into a folder that exists.
        await fs.mkdir(target);
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        return fail(
          code === "EEXIST"
            ? "folder-exists"
            : code === "EACCES" || code === "EPERM"
              ? "no-permission"
              : code === "ENOSPC"
                ? "disk-full"
                : "failed",
        );
      }
      const run = await track(async (signal) => {
        const run = await runGit(
          exe,
          ["clone", "--no-recurse-submodules", "--", url, target],
          { signal },
        );
        // On failure or cancel, remove only the folder this download made.
        if (run.code !== 0)
          await fs.rm(target, {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 200,
          });
        return run;
      });
      if (run.code !== 0) {
        if (run.stopped === "cancelled") return fail("cancelled", run);
        const kind = classifyClone(run);
        return fail(
          kind === "refused"
            ? session.signedIn
              ? "no-access"
              : "not-found-or-private"
            : kind,
          run,
        );
      }
      return finish(url, target);
    },
    /** Adds the folder place found already holding this project. */
    async useExisting(): Promise<GuideReady> {
      const { url, target, existing } = session;
      if (!existing) return fail("failed");
      return finish(url, target);
    },
    /**
     * Stops the running sign-in or download. Resolves when Git has ended and
     * an unfinished folder is removed; undefined when nothing is running.
     */
    cancel(): Promise<unknown> | undefined {
      if (!running) return undefined;
      running.controller.abort();
      return running.done;
    },
  };
  // Nothing that leaves the guide carries a path, a link or Git output, so
  // the generic operation log can never record one.
  const guarded =
    <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
    async (...args: A) => {
      try {
        return await fn(...args);
      } catch {
        throw Error("The guide stopped unexpectedly.");
      }
    };
  return {
    git: guarded(operations.git),
    check: guarded(operations.check),
    signIn: guarded(operations.signIn),
    place: guarded(operations.place),
    download: guarded(operations.download),
    useExisting: guarded(operations.useExisting),
    cancel: operations.cancel,
  };
}
