import React from "react";
import { createRoot } from "react-dom/client";
import "../shared/bridge";
import type {
  AppState,
  Launch,
  Discovery,
  Workspace,
  Layout,
} from "../shared/schema";
import LaunchBoard from "./Launch";
import Discovered from "./Discovered";
import Ports from "./Ports";
import Settings from "./Settings";
import Feedback from "./Feedback";
import ProjectGuide from "./ProjectGuide";
import Header, { type Page } from "./Header";
import { ShortcutEditor } from "./ui";
import { FRAME } from "../shared/board-size";
import { plainError } from "./errors";
import "./styles.css";
function App() {
  const [state, setState] = React.useState<AppState | null>(null),
    [tab, setTab] = React.useState<Page>("Launch"),
    [feedback, setFeedback] = React.useState(false),
    [guide, setGuide] = React.useState(false),
    [query, setQuery] = React.useState(""),
    [settings, setSettings] = React.useState(false),
    [wizard, setWizard] = React.useState(false),
    // Not stored: the window is not kept on top at start.
    [pinned, setPinned] = React.useState(false),
    [editing, setEditing] = React.useState<{
      entry?: Launch;
      discovery?: Discovery;
    } | null>(null),
    [message, setMessage] = React.useState<{
      text: string;
      error: boolean;
    } | null>(null),
    [failure, setFailure] = React.useState(""),
    // Header renders the element; Launch paints its board tools into it.
    [toolsSlot, setToolsSlot] = React.useState<HTMLDivElement | null>(null);
  const toastTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const notify = React.useCallback((text: string, error = false) => {
    setMessage({ text, error });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(
      () => setMessage(null),
      error ? 15000 : 5000,
    );
  }, []);
  const [layoutEpoch, setLayoutEpoch] = React.useState(0);
  // Committed renderer layout remains authoritative until an explicit profile
  // replacement. A slow state/save response must not undo a newer drag or pan.
  const acceptState = React.useCallback(
    (next: AppState, replaceLayout = false) => {
      setState((current) => {
        if (!current || replaceLayout) return next;
        const ids = new Set(next.workspace.launches.map((entry) => entry.id));
        return {
          ...next,
          layout: {
            ...current.layout,
            positions: Object.fromEntries(
              Object.entries(current.layout.positions).filter(([id]) =>
                ids.has(id),
              ),
            ),
          },
        };
      });
      if (replaceLayout) setLayoutEpoch((epoch) => epoch + 1);
    },
    [],
  );
  const commitLayout = React.useCallback(
    (layout: Layout) => {
      setState((current) => (current ? { ...current, layout } : current));
      void window.launcher
        .layout(layout)
        .catch((error) =>
          notify(`Could not save layout: ${plainError(error)}`, true),
        );
    },
    [notify],
  );
  const refresh = React.useCallback(async (replaceLayout = false) => {
    acceptState(await window.launcher.state(), replaceLayout);
  }, []);
  React.useEffect(() => {
    window.launcher
      .state()
      .then((s) => {
        setState(s);
        if (!s.workspace.setupComplete) {
          setWizard(true);
          setSettings(true);
        }
      })
      .catch((e) => setFailure(plainError(e)));
  }, []);
  async function save(workspace: Workspace) {
    if (!state) return;
    acceptState(await window.launcher.save(workspace, state.revision));
  }
  if (!state)
    return (
      <main className="loading">
        <h1>Launchpad</h1>
        <p>{failure || "Opening your workspace…"}</p>
      </main>
    );
  const common = { state, save, refresh, notify };
  const openSettings = () => {
    setWizard(false);
    setSettings(true);
  };
  return (
    <div
      className="app-shell"
      style={
        {
          "--header-row": `${FRAME.headerRow}px`,
          "--icon-bar": `${FRAME.iconBar}px`,
          "--board-head": `${FRAME.boardHead}px`,
          "--footer": `${FRAME.footer}px`,
        } as React.CSSProperties
      }
    >
      <Header
        page={tab}
        onPage={(name) => {
          setTab(name);
          setQuery("");
        }}
        count={state.workspace.launches.length}
        query={query}
        onQuery={setQuery}
        onAddShortcut={() => setEditing({})}
        onAddDirectory={openSettings}
        onGuide={() => setGuide(true)}
        onSettings={openSettings}
        onFeedback={() => setFeedback(true)}
        pinned={pinned}
        onPin={() => void window.launcher.keepOnTop(!pinned).then(setPinned)}
        toolsSlot={setToolsSlot}
      />
      {state.warnings.map((x) => (
        <div className="warning banner" role="alert" key={x}>
          {x}
        </div>
      ))}
      <main className={"content " + (tab === "Launch" ? "canvas-content" : "")}>
        {tab === "Launch" ? (
          <LaunchBoard
            key={layoutEpoch}
            {...common}
            commitLayout={commitLayout}
            toolsSlot={toolsSlot}
            query={query}
            edit={(entry) => setEditing({ entry })}
            onGuide={() => setGuide(true)}
          />
        ) : tab === "Discovered" ? (
          <Discovered
            {...common}
            query={query}
            add={(discovery) => setEditing({ discovery })}
          />
        ) : (
          <Ports {...common} query={query} />
        )}
      </main>
      <footer className="app-footer">
        <span>
          <i className="status-dot good" />
          Workspace saved locally
        </span>
        <span className="footer-hint">
          Closing this window keeps Launchpad in the tray
        </span>
        <span>Windows · {state.version}</span>
      </footer>
      {settings && (
        <Settings
          {...common}
          wizard={wizard}
          onClose={() => setSettings(false)}
          onGuide={() => {
            setSettings(false);
            setGuide(true);
          }}
        />
      )}
      {guide && (
        <ProjectGuide
          refresh={refresh}
          onClose={() => setGuide(false)}
          onShowLaunch={() => {
            setGuide(false);
            setTab("Launch");
            setQuery("");
          }}
        />
      )}
      {feedback && (
        <Feedback
          where={tab}
          version={state.version}
          onClose={() => setFeedback(false)}
        />
      )}
      {editing && (
        <ShortcutEditor
          state={state}
          save={save}
          {...editing}
          onClose={() => setEditing(null)}
        />
      )}
      {message && (
        <div
          className={"toast " + (message.error ? "error" : "")}
          role={message.error ? "alert" : "status"}
        >
          <span>{message.text}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setMessage(null)}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
