import React from "react";
import { Modal, type Common } from "./ui";
import type {
  GuideFailure,
  GuideFailureKind,
  GuideReady,
} from "../shared/guide";
import { plainError } from "./errors";

const steps = [
  {
    title: "Check Git",
    purpose: "Launchpad uses Git to copy the project to this computer.",
  },
  {
    title: "Choose the project",
    purpose:
      "Paste the project's GitHub link. Launchpad checks that GitHub answers for it.",
  },
  {
    title: "Sign in, only when needed",
    purpose: "Only a private project needs you to sign in to GitHub.",
  },
  {
    title: "Choose where it goes",
    purpose: "Choose the folder that the new project folder goes in.",
  },
  {
    title: "Download",
    purpose: "Git copies the project. Nothing in the project runs.",
  },
  {
    title: "Ready",
    purpose: "Launchpad checks the folder and adds its card to Launch.",
  },
];
// One plain sentence for each failure; the step's buttons are the next action.
const sentences: Record<GuideFailureKind, string> = {
  "no-git":
    "Git is not on this computer. Git is the free tool that copies projects from GitHub to your computer. Download and install it, then press Check again.",
  "bad-link":
    "This is not a link to a GitHub project. Copy the link from the project's page; it looks like https://github.com/owner/project.",
  offline:
    "Launchpad could not reach GitHub. Check your internet connection, then try again.",
  "not-found-or-private":
    "GitHub did not find this project. The link may be wrong, or the project is private and needs you to sign in.",
  "no-helper":
    "Git on this computer has no sign-in helper, so Launchpad cannot start a sign-in. Git for Windows includes one: install it from its page, then sign in again.",
  "sign-in-cancelled":
    "The sign-in did not finish. Sign in again when you are ready, or change the link.",
  "no-access":
    "You are signed in, but this account may not have access to the project. Check the link, or ask the project's owner for access.",
  "folder-exists":
    "A folder with this name is already in that place, and Launchpad never writes into a folder that exists. Choose another place.",
  "no-permission":
    "Launchpad is not allowed to write in that place. Choose another place, such as your Documents folder.",
  "disk-full":
    "There is not enough space on the disk. Free some space, or choose a place on another drive.",
  cancelled:
    "The download was cancelled, and the unfinished folder was removed. Download again, or choose another place.",
  failed: "Something went wrong. Try again; Details shows what Git said.",
};
function Problem({ failure }: { failure: GuideFailure }) {
  return (
    <div className="error" role="alert">
      <p>{sentences[failure.kind]}</p>
      {failure.details && (
        <details>
          <summary>Details</summary>
          <pre>{failure.details}</pre>
        </details>
      )}
    </div>
  );
}
type Ready = Extract<GuideReady, { ok: true }>;

export default function ProjectGuide({
  refresh,
  onClose,
  onShowLaunch,
}: Pick<Common, "refresh"> & {
  onClose: () => void;
  onShowLaunch: () => void;
}) {
  const [current, setCurrent] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<GuideFailure | null>(null);
  const [announce, setAnnounce] = React.useState("");
  const [version, setVersion] = React.useState("");
  const [link, setLink] = React.useState("");
  const [project, setProject] = React.useState("");
  const [signIn, setSignIn] = React.useState<"not-needed" | "needed" | "done">(
    "not-needed",
  );
  const [place, setPlace] = React.useState<{
    target: string;
    exists: boolean;
    sameProject: boolean;
  } | null>(null);
  const [ready, setReady] = React.useState<Ready | null>(null);
  const [openError, setOpenError] = React.useState("");
  const [stopping, setStopping] = React.useState(false);
  // The step that is running now, and whether the guide has reached Ready.
  const pending = React.useRef<Promise<unknown>>(Promise.resolve());
  const reached = React.useRef(false);
  const headings = React.useRef<(HTMLHeadingElement | null)[]>([]);
  const items = React.useRef<(HTMLLIElement | null)[]>([]);
  React.useEffect(() => {
    headings.current[current]?.focus({ preventScroll: true });
  }, [current]);
  // Keep the current step, with its buttons, in view. When it is taller than
  // the dialog, its end (the buttons) wins over its heading.
  React.useEffect(() => {
    items.current[current]?.scrollIntoView({ block: "end" });
  }, [current, problem, busy, stopping, place, ready]);

  function run(work: () => Promise<unknown>) {
    setBusy(true);
    setProblem(null);
    const step = work()
      .catch(() => setProblem({ ok: false, kind: "failed" }))
      .finally(() => {
        setBusy(false);
        setStopping(false);
      });
    pending.current = step;
    return step;
  }
  function advance(to: number, message: string) {
    setCurrent(to);
    setProblem(null);
    setAnnounce(message);
  }
  const refused = (r: GuideFailure) =>
    r.kind === "not-found-or-private" || r.kind === "no-access";
  // GitHub refused the project: step 3 is where a sign-in starts. The folder
  // is chosen again after it, because a new check starts a new download.
  function toSignIn() {
    setSignIn("needed");
    setPlace(null);
    setCurrent(2);
  }
  const checkGit = () =>
    run(async () => {
      const r = await window.launcher.guideGit();
      if (!r.ok) return setProblem(r);
      setVersion(r.version);
      advance(1, `Step 1 done: Git ${r.version} is installed.`);
    });
  React.useEffect(() => {
    void checkGit();
  }, []);
  const checkProject = () =>
    run(async () => {
      setProject("");
      setPlace(null);
      setSignIn("not-needed");
      const r = await window.launcher.guideCheck(link);
      if (r.ok) {
        setProject(r.project);
        return advance(
          3,
          `Step 2 done: GitHub found ${r.project}. Step 3 is not needed: Git can already reach the project.`,
        );
      }
      if (r.kind === "no-git") {
        setVersion("");
        setCurrent(0);
      }
      if (refused(r)) toSignIn();
      setProblem(r);
    });
  const startSignIn = () =>
    run(async () => {
      const r = await window.launcher.guideSignIn();
      if (!r.ok) return setProblem(r);
      setSignIn("done");
      // Then the same check as step 2, which now uses the sign-in.
      const c = await window.launcher.guideCheck(link);
      if (!c.ok) return setProblem(c);
      setProject(c.project);
      advance(
        3,
        `Step 3 done: you are signed in, and GitHub found ${c.project}.`,
      );
    });
  const choosePlace = () =>
    run(async () => {
      setCurrent(3);
      const r = await window.launcher.guidePlace();
      if (!r) return;
      if (r.ok)
        return setPlace({
          target: r.target,
          exists: false,
          sameProject: false,
        });
      if (r.kind !== "folder-exists" || !("target" in r)) return setProblem(r);
      setPlace({ target: r.target, exists: true, sameProject: r.sameProject });
      // The same project already there is a choice to offer, not a failure.
      if (!r.sameProject) setProblem(r);
    });
  async function finished(r: GuideReady, done: string) {
    if (!r.ok) return setProblem(r);
    reached.current = true;
    setReady(r);
    advance(5, `${done} Step 6 done: ${r.name} is ready.`);
    if (r.added) await refresh();
  }
  const download = () =>
    run(async () => {
      setCurrent(4);
      setAnnounce("Step 4 done. Downloading.");
      const r = await window.launcher.guideDownload();
      if (!r.ok && refused(r)) {
        toSignIn();
        return setProblem(r);
      }
      await finished(r, "Step 5 done.");
    });
  const useExisting = () =>
    run(async () =>
      finished(
        await window.launcher.guideUseExisting(),
        "Step 4 done: the project is already in this folder.",
      ),
    );
  function back() {
    if (current === 3 && signIn !== "not-needed") return advance(2, "");
    advance(1, "");
  }
  /**
   * Stops the running sign-in or download. The screen says so at once; Git
   * can take a while to stop. A download that finished first shows Ready.
   */
  async function stop(thenClose: boolean) {
    setStopping(true);
    setAnnounce(
      current === 4
        ? "Stopping the download. The unfinished folder is being removed."
        : "Stopping the sign-in.",
    );
    await window.launcher.guideCancel();
    await pending.current;
    if (thenClose && !reached.current) onClose();
  }
  const confirmStop = () =>
    confirm("Stop the download? The unfinished folder will be removed.");
  function close() {
    if (stopping) return;
    if (busy && current === 4) {
      if (confirmStop()) void stop(true);
    } else if (busy && current === 2) void stop(true);
    else onClose();
  }
  function open(action: "explorer" | "editor") {
    if (!ready) return;
    setOpenError("");
    window.launcher
      .launch(ready.cardId, action)
      .catch((e) => setOpenError(plainError(e)));
  }

  const found = [
    version
      ? `Git ${version} is installed.`
      : busy && current === 0
        ? "Looking for Git…"
        : problem && current === 0
          ? "Git was not found."
          : "",
    current > 1 && project ? `GitHub found ${project}.` : "",
    current > 2 && signIn === "not-needed"
      ? "Not needed: Git can already reach this project."
      : current > 2 && signIn === "done"
        ? "You are signed in."
        : "",
    !place || current < 3
      ? ""
      : place.sameProject
        ? `This project is already in ${place.target}. Use this folder, or choose another place.`
        : place.exists
          ? `A folder is already at ${place.target}.`
          : `The project will be saved in: ${place.target}`,
    current === 4 && busy
      ? stopping
        ? "Stopping. The unfinished folder is being removed…"
        : "Downloading…"
      : ready
        ? place?.exists
          ? "Not needed: the project is already in this folder."
          : "Downloaded."
        : "",
    ready
      ? ready.added
        ? `Ready. ${ready.name} is on this computer in ${ready.path} and has a card on Launch.`
        : `Ready. ${ready.name} is on this computer in ${ready.path}. It was already on Launch, so no second card was added.`
      : "",
  ];
  function status(i: number) {
    // Choosing the project is done only once GitHub has answered for it.
    // Not a failure: step 3 may be all that is missing.
    if (i === 1 && current > 1 && !project) return "Not found yet";
    if (i < current || (i === 5 && ready))
      return i === 2 && signIn === "not-needed" ? "Not needed" : "Done";
    if (i > current) return "Waiting";
    if (busy) return stopping ? "Stopping…" : "Working…";
    return problem && problem.kind !== "not-found-or-private"
      ? "Problem"
      : "Your turn";
  }
  function controls(i: number) {
    if (i === 0)
      return (
        problem && (
          <div className="guide-actions">
            <button
              className="primary"
              onClick={() => void window.launcher.guideOpen("git-download")}
            >
              Download Git
            </button>
            <button onClick={checkGit}>Check again</button>
          </div>
        )
      );
    if (i === 1)
      return (
        <form
          className="field-row"
          onSubmit={(e) => {
            e.preventDefault();
            void checkProject();
          }}
        >
          <input
            aria-label="GitHub link"
            value={link}
            maxLength={2000}
            placeholder="https://github.com/owner/project"
            onChange={(e) => setLink(e.target.value)}
          />
          <button className="primary" disabled={busy || !link.trim()}>
            Check project
          </button>
        </form>
      );
    if (i === 2)
      return busy ? (
        <div className="guide-actions">
          <span>
            {stopping
              ? "Stopping the sign-in…"
              : "Finish signing in, in your browser…"}
          </span>
          <button disabled={stopping} onClick={() => void stop(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="guide-actions">
          {problem?.kind === "no-helper" && (
            <button
              className="primary"
              onClick={() => void window.launcher.guideOpen("git-for-windows")}
            >
              Open Git for Windows page
            </button>
          )}
          <button
            className={problem?.kind === "no-helper" ? "" : "primary"}
            onClick={startSignIn}
          >
            {problem?.kind === "not-found-or-private"
              ? "Sign in to GitHub"
              : "Sign in again"}
          </button>
          <button onClick={back}>Change link</button>
        </div>
      );
    if (i === 3)
      return (
        <div className="guide-actions">
          <button
            className={place ? "" : "primary"}
            disabled={busy}
            onClick={choosePlace}
          >
            {place?.exists ? "Choose another folder" : "Choose folder…"}
          </button>
          {place && !place.exists && (
            <button className="primary" onClick={download}>
              Download
            </button>
          )}
          {place?.sameProject && (
            <button className="primary" disabled={busy} onClick={useExisting}>
              Use this folder
            </button>
          )}
          <button disabled={busy} onClick={back}>
            Back
          </button>
        </div>
      );
    if (i === 4)
      return busy ? (
        <div className="guide-actions">
          <progress aria-label="Downloading" />
          <button
            disabled={stopping}
            onClick={() => {
              if (confirmStop()) void stop(false);
            }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <div className="guide-actions">
          <button className="primary" onClick={download}>
            Download again
          </button>
          <button onClick={choosePlace}>Choose another folder</button>
        </div>
      );
    return (
      ready && (
        <>
          {ready.empty && (
            <p>
              The project is empty: it has no files yet. This is normal for a
              new project.
            </p>
          )}
          <div className="guide-actions">
            <button className="primary" onClick={() => open("explorer")}>
              Open folder
            </button>
            <button onClick={() => open("editor")}>Open in editor</button>
            <button onClick={onShowLaunch}>Show on Launch</button>
          </div>
          {openError && (
            <p className="error" role="alert">
              {openError}
            </p>
          )}
        </>
      )
    );
  }
  return (
    <Modal title="Get a project from GitHub" onClose={close}>
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
      <ol className="guide-steps">
        {steps.map((step, i) => (
          <li
            key={step.title}
            className={i === current ? "current" : ""}
            aria-current={i === current ? "step" : undefined}
            ref={(node) => {
              items.current[i] = node;
            }}
          >
            <div className="guide-step-head">
              <h3
                tabIndex={-1}
                ref={(node) => {
                  headings.current[i] = node;
                }}
              >
                {i + 1}. {step.title}
              </h3>
              <span className="guide-status">{status(i)}</span>
            </div>
            <p className="muted">{step.purpose}</p>
            {found[i] && <p className="guide-found">{found[i]}</p>}
            {i === current && problem && <Problem failure={problem} />}
            {i === current && controls(i)}
          </li>
        ))}
      </ol>
    </Modal>
  );
}
