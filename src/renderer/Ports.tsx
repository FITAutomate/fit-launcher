import React from "react";
import {
  isRead,
  type Assignment,
  type Listener,
  type PortAssignment,
  type PortRange,
  type PortSnapshot,
  type RegisteredAssignment,
  type ShownListener,
} from "../shared/schema";
import {
  cellAt,
  portStates,
  type PortCell,
  type PortState,
  type RangeCounts,
} from "../shared/port-view";
import { Modal, type Common } from "./ui";
import { plainError } from "./errors";
import {
  outsideRanges,
  rangeChips,
  rangeName,
  registryCell,
  registryChips,
  registryLabel,
  reloads,
  sortChips,
  TRAY_LIMIT,
  type RegistryCell,
} from "./port-cells";

export default function Ports({
  state,
  refresh,
  notify,
  query,
}: Common & { query: string }) {
  const [snapshot, setSnapshot] = React.useState<PortSnapshot | null>(null),
    [error, setError] = React.useState(""),
    [busy, setBusy] = React.useState(false),
    [lookup, setLookup] = React.useState(""),
    [selected, setSelected] = React.useState<number | null>(null),
    [editing, setEditing] = React.useState<Assignment | undefined>(),
    [adding, setAdding] = React.useState(false),
    [legendOpen, setLegendOpen] = React.useState(false),
    [open, setOpen] = React.useState<ReadonlySet<string>>(new Set());
  const legendId = React.useId();
  const mounted = React.useRef(true);
  const reload = React.useMemo(
    () =>
      reloads(
        () => window.launcher.ports(),
        (r) => {
          if (!mounted.current) return;
          if (r.ok) {
            setSnapshot(r.value);
            setError("");
          } else setError(plainError(r.error));
        },
      ),
    [],
  );
  const load = reload.load;
  React.useEffect(() => {
    mounted.current = true;
    // The registry alone answers at once; it shows until Windows has been read.
    void window.launcher
      .ports(false)
      .then(
        (data) =>
          mounted.current &&
          setSnapshot((was) => (was?.scan.state === "read" ? was : data)),
        () => {},
      )
      .finally(() => void load());
    const timer = setInterval(() => void load(), 6000);
    return () => {
      mounted.current = false;
      clearInterval(timer);
    };
  }, [load, state.registry, state.workspace.externalRegistry]);
  async function stop(owner: Listener) {
    setBusy(true);
    try {
      const stopped = await window.launcher.stop(owner);
      notify(stopped ? "Process stopped." : "Stop canceled.");
      reload.stale();
      await load();
    } catch (e) {
      notify(plainError(e), true);
      // A failed or timed-out Stop may still have changed what runs.
      reload.stale();
      await load();
    } finally {
      setBusy(false);
    }
  }
  async function remove(row: RegisteredAssignment) {
    if (!confirm(`Remove the local assignment for ${row.repo}?`)) return;
    try {
      await window.launcher.registry(
        {
          ...state.registry,
          assignments: state.registry.assignments.filter(
            (x) => x.default_port !== row.default_port,
          ),
        },
        state.revision,
      );
      await refresh();
      await load();
    } catch (e) {
      notify(plainError(e), true);
    }
  }
  const matches = (text: string) =>
    !query || text.toLowerCase().includes(query.toLowerCase());
  const inspect = (port: number) => {
    setSelected(port);
    setLookup(String(port));
  };
  const ownerRow = (owner: ShownListener) => (
    <div className="owner" key={`${owner.port}/${owner.address}/${owner.pid}`}>
      <div>
        <strong>
          {owner.name || "Unknown process"}{" "}
          <span className="muted">PID {owner.pid}</span>
        </strong>
        <small>
          {owner.address}:{owner.port}
          {owner.service ? " · " + owner.service : ""}
        </small>
      </div>
      <button onClick={() => inspect(owner.port)}>Inspect</button>
      {owner.stoppable && (
        <button className="danger" disabled={busy} onClick={() => stop(owner)}>
          Stop…
        </button>
      )}
    </div>
  );
  // The snapshot when Windows was read for it: the only one with any state,
  // count or listener. Without it the page shows the registry.
  const scanned = snapshot && isRead(snapshot) ? snapshot : null;
  const selectedOwners =
    scanned?.listeners.filter((x) => x.port === selected) || [];
  const cellFor = scanned && cellAt(scanned),
    outside = snapshot ? outsideRanges(snapshot) : [];
  const summary = scanned?.summary;
  const unassignedInRange = scanned?.unassignedInRange ?? [];
  // Each assignment with what Windows says about it, when Windows was read.
  const rows: { row: RegisteredAssignment; live: PortAssignment | null }[] =
    scanned
      ? scanned.assignments.map((x) => ({ row: x, live: x }))
      : (snapshot?.assignments ?? []).map((x) => ({ row: x, live: null }));
  const failure = snapshot?.scan.state === "failed" ? snapshot.scan : null;
  const toggle = (key: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return (
    <div className="ports-page">
      <div className="page-intro">
        <div>
          <h2>Ports</h2>
          <p className="ports-summary" role={failure ? "status" : undefined}>
            {summary
              ? `${summary.live} live · ${summary.look} to look at`
              : failure
                ? failure.message
                : "Reading Windows…"}
          </p>
        </div>
        {scanned && (
          <span className="muted">
            Updated {new Date(scanned.at).toLocaleTimeString()}
          </span>
        )}
        <button
          aria-expanded={legendOpen}
          aria-controls={legendId}
          onClick={() => setLegendOpen(!legendOpen)}
        >
          Legend
        </button>
        <button onClick={() => void load()}>Refresh</button>
      </div>
      {legendOpen && (
        <ul className="port-legend" id={legendId} aria-label="Port states">
          {Object.entries(portStates).map(([state, { mark, label }]) => (
            <li key={state}>
              <span className={"cell-mark port-state " + state} aria-hidden>
                {mark}
              </span>
              <span>{label}</span>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {snapshot?.errors.map((x) => (
        <p className="warning" key={x}>
          {x}
        </p>
      ))}
      <div className="ports-columns">
        <section className="panel">
          <div className="section-title">
            <h3>Port dashboard</h3>
            <span className="badge">
              {scanned?.listeners.length ?? "…"} listeners
            </span>
          </div>
          <form
            className="field-row"
            onSubmit={(e) => {
              e.preventDefault();
              const port = Number(lookup);
              if (Number.isInteger(port) && port > 0 && port < 65536)
                setSelected(port);
            }}
          >
            <input
              aria-label="Port number"
              type="number"
              min="1"
              max="65535"
              placeholder="Look up a port"
              value={lookup}
              onChange={(e) => setLookup(e.target.value)}
            />
            <button>Inspect port</button>
          </form>
          {selected !== null && (
            <div className="port-detail">
              <div className="section-title">
                <h3>Port {selected}</h3>
                <button
                  onClick={() => {
                    setAdding(true);
                    setEditing({
                      repo: "",
                      path: "",
                      framework: "",
                      default_port: selected,
                      status: "active",
                      source: "",
                      note: "",
                    });
                  }}
                >
                  Assign port
                </button>
              </div>
              {!scanned ? (
                <p className="muted">Windows has not been read yet.</p>
              ) : selectedOwners.length ? (
                selectedOwners.map((owner) => (
                  <div key={owner.address + owner.pid}>
                    {ownerRow(owner)}
                    <pre className="command">
                      {owner.command || "Command line unavailable"}
                    </pre>
                    <small className="muted">
                      {owner.protected
                        ? "Windows/system process: protected"
                        : owner.created
                          ? "Started " + owner.created
                          : "Process identity unavailable: stop disabled"}
                    </small>
                  </div>
                ))
              ) : (
                <p className="muted">No listener in the latest snapshot.</p>
              )}
            </div>
          )}
          {snapshot && (
            <div className="ports-ranges">
              {Object.entries(snapshot.ranges).map(([key, range]) => (
                <RangeBlock
                  key={key}
                  range={range}
                  snapshot={snapshot}
                  known={snapshot.counts[key].known}
                  scan={
                    scanned &&
                    cellFor && {
                      cellFor,
                      cells: scanned.cells,
                      counts: scanned.counts[key],
                    }
                  }
                  open={open.has(key)}
                  onToggle={() => toggle(key)}
                  selected={selected}
                  onSelect={inspect}
                />
              ))}
              {outside.length > 0 && (
                <section
                  className="ports-range"
                  aria-label="Outside declared ranges"
                >
                  <h4>Outside declared ranges</h4>
                  <Chips
                    label="Ports in use"
                    cells={
                      cellFor
                        ? sortChips(outside.map(cellFor))
                        : outside.map(registryCell(snapshot))
                    }
                    selected={selected}
                    onSelect={inspect}
                  />
                </section>
              )}
            </div>
          )}
          {scanned && (
            <>
              <details className="listener-section">
                <summary>
                  Windows and system listeners ({scanned.systems.length})
                </summary>
                {scanned.systems
                  .filter((x) =>
                    matches(x.name + " " + x.port + " " + x.service),
                  )
                  .map(ownerRow)}
              </details>
              <details
                className="listener-section"
                open={!scanned.assignments.length}
              >
                <summary>
                  Other detected listeners ({scanned.observed.length})
                </summary>
                <p className="muted">
                  Unassigned ports outside your ranges. Inspect a listener to
                  add an assignment.
                </p>
                {scanned.observed
                  .filter((x) => matches(x.name + " " + x.port))
                  .map(ownerRow)}
              </details>
            </>
          )}
        </section>
        <section className="apps-column">
          {snapshot &&
            (snapshot.review.length > 0 || unassignedInRange.length > 0) && (
              <div className="panel drift-panel">
                <div className="section-title">
                  <h3>Drift to review</h3>
                  <span className="badge warning">
                    {snapshot.review.length + unassignedInRange.length}
                  </span>
                </div>
                {snapshot.review.map((x) => (
                  <div className="drift-row" key={x.key}>
                    <strong>
                      {x.repo} · {x.port}
                    </strong>
                    <p>{x.note}</p>
                  </div>
                ))}
                {unassignedInRange.map(ownerRow)}
              </div>
            )}
          <div className="panel">
            <div className="section-title">
              <h3>App assignments</h3>
              <button
                onClick={() => {
                  setEditing(undefined);
                  setAdding(true);
                }}
              >
                Add assignment
              </button>
            </div>
            <p className="muted">
              Listening apps first. Registry expectations are kept separate from
              process evidence.
            </p>
            {!snapshot?.assignments.length && (
              <div className="inline-empty">
                No assignments yet. Add one here or connect your own registry in
                Settings.
              </div>
            )}
            {rows
              .filter(({ row }) =>
                matches(row.repo + " " + row.path + " " + row.default_port),
              )
              .map(({ row, live }) => (
                <article
                  className="assignment"
                  key={row.origin + row.default_port + row.repo}
                >
                  <div className="section-title">
                    <div>
                      <strong>{row.repo}</strong>
                      <small>
                        {row.framework || "Application"} · {row.default_port}
                      </small>
                    </div>
                    {live && (
                      <span
                        className={"badge " + (live.listening ? "live" : "")}
                      >
                        {live.listening ? "Listening" : "Stopped"}
                      </span>
                    )}
                  </div>
                  <div className="assignment-meta">
                    <span>
                      {row.readOnly
                        ? "Connected · read-only"
                        : "Local registry"}
                    </span>
                    {live && (
                      <span>
                        {
                          {
                            match: "Path verified",
                            mismatch: "Wrong app detected",
                            unknown: "Identity unverified",
                            down: "No listener",
                          }[live.verified]
                        }
                      </span>
                    )}
                  </div>
                  {row.path && (
                    <p className={"path " + (!row.pathExists ? "warning" : "")}>
                      {row.path}
                      {!row.pathExists ? " · folder missing" : ""}
                    </p>
                  )}
                  {row.note && <p>{row.note}</p>}
                  {live?.owners.map(ownerRow)}
                  <div className="card-foot">
                    <button onClick={() => inspect(row.default_port)}>
                      Inspect
                    </button>
                    {!row.readOnly && (
                      <>
                        <button
                          onClick={() => {
                            setEditing(row);
                            setAdding(true);
                          }}
                        >
                          Edit
                        </button>
                        <button onClick={() => remove(row)}>Remove</button>
                      </>
                    )}
                  </div>
                </article>
              ))}
          </div>
        </section>
      </div>
      {adding && (
        <AssignmentEditor
          initial={editing}
          onClose={() => setAdding(false)}
          onSave={async (value) => {
            const rows = state.registry.assignments.filter(
              (x) =>
                x.default_port !==
                (editing?.repo ? editing.default_port : undefined),
            );
            if (rows.some((x) => x.default_port === value.default_port))
              throw Error(
                "That local port already has an assignment. Edit it instead.",
              );
            await window.launcher.registry(
              { ...state.registry, assignments: [...rows, value] },
              state.revision,
            );
            await refresh();
            await load();
            setAdding(false);
          }}
        />
      )}
    </div>
  );
}
interface Selection {
  selected: number | null;
  onSelect: (port: number) => void;
}
function RangeBlock({
  range,
  snapshot,
  known,
  scan,
  open,
  onToggle,
  selected,
  onSelect,
}: Selection & {
  range: PortRange;
  snapshot: PortSnapshot;
  known: number;
  /** Null while Windows has not been read: the range shows its registry only. */
  scan: {
    cellFor: (port: number) => PortCell;
    cells: PortCell[];
    counts: RangeCounts;
  } | null;
  open: boolean;
  onToggle: () => void;
}) {
  const bodyId = React.useId(),
    name = rangeName(range),
    cellFor = scan?.cellFor,
    size = range.end - range.start + 1,
    chips = scan
      ? rangeChips(range, scan.cells, open)
      : registryChips(range, snapshot),
    drawn = Math.min(size, TRAY_LIMIT);
  // The name hides the key and the note it was not made from; keep them on hover.
  const hint = [
    range.name !== name && range.name,
    range.note?.trim() !== name && range.note?.trim(),
  ]
    .filter(Boolean)
    .join(" — ");
  return (
    <section className="ports-range" aria-label={name}>
      <h4 className="ports-range-head">
        <button
          aria-expanded={open}
          aria-controls={bodyId}
          title={"From " + range.origin}
          onClick={onToggle}
        >
          <span className="ports-fold" aria-hidden>
            {open ? "▾" : "▸"}
          </span>
          <span className="ports-range-name" title={hint || undefined}>
            {name}
          </span>
          <span className="ports-range-span">
            {range.start}–{range.end}
          </span>
          <span className="ports-range-counts">
            {scan
              ? `${known} known · ${scan.counts.live} live · ${scan.counts.free} free`
              : `${known} known`}
          </span>
          <span className="ports-range-registry" title={range.origin}>
            {registryLabel(range.origin)}
          </span>
        </button>
      </h4>
      <div id={bodyId}>
        {!cellFor ? (
          chips.length ? (
            <Chips
              label="Assigned ports"
              cells={chips}
              selected={selected}
              onSelect={onSelect}
            />
          ) : (
            <p className="ports-quiet">No port is assigned in this range.</p>
          )
        ) : chips.length || open ? (
          <Chips
            label={open ? "Ports in use" : "Live and notable ports"}
            cells={chips}
            selected={selected}
            onSelect={onSelect}
          />
        ) : (
          <p className="ports-quiet">
            No port is live. Open the range to see all {size.toLocaleString()}{" "}
            ports.
          </p>
        )}
        {cellFor && open && (
          <div role="group" aria-label="All ports" className="ports-tray">
            {Array.from({ length: drawn }, (_, i) => (
              <PortButton
                key={i}
                kind="ports-cell"
                cell={cellFor(range.start + i)}
                selected={selected}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
        {cellFor && open && size > drawn && (
          <p className="ports-tray-cut">
            The tray shows the first {drawn.toLocaleString()} of{" "}
            {size.toLocaleString()} ports ({range.start}–
            {range.start + drawn - 1}). The chips above list every port in use.
          </p>
        )}
      </div>
    </section>
  );
}
function Chips({
  label,
  cells,
  ...pick
}: Selection & { label: string; cells: (PortCell | RegistryCell)[] }) {
  return (
    <div role="group" aria-label={label} className="ports-chips">
      {cells.map((cell) => (
        <PortButton key={cell.port} kind="ports-chip" cell={cell} {...pick}>
          {" "}
          {cell.port}{" "}
          <span className="ports-chip-name">
            {cell.apps.join(", ") ||
              ("state" in cell ? portStates[cell.state].label : "")}
          </span>
        </PortButton>
      ))}
    </div>
  );
}
// A chip or a tray cell: its label is the tooltip and the screen-reader text,
// so the mark is never the only signal. A registry cell has no state and no mark.
function PortButton({
  kind,
  cell,
  selected,
  onSelect,
  children,
}: Selection & {
  kind: string;
  cell: PortCell | RegistryCell;
  children?: React.ReactNode;
}) {
  const state: PortState | undefined = "state" in cell ? cell.state : undefined;
  return (
    <button
      className={
        state ? `${kind} port-state ${state}` : `${kind} registry-only`
      }
      title={cell.label}
      aria-label={cell.label}
      aria-pressed={selected === cell.port}
      onClick={() => onSelect(cell.port)}
    >
      {state && (
        <span className="cell-mark" aria-hidden>
          {portStates[state].mark}
        </span>
      )}
      {children}
    </button>
  );
}
function AssignmentEditor({
  initial,
  onClose,
  onSave,
}: {
  initial?: Assignment;
  onClose: () => void;
  onSave: (value: Assignment) => Promise<void>;
}) {
  const [value, setValue] = React.useState<Assignment>(
    initial || {
      repo: "",
      path: "",
      framework: "",
      default_port: 3000,
      status: "active",
      source: "",
      note: "",
    },
  );
  const [error, setError] = React.useState(""),
    [busy, setBusy] = React.useState(false);
  return (
    <Modal
      title={initial?.repo ? "Edit assignment" : "Add assignment"}
      onClose={onClose}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onSave(value);
          } catch (e) {
            setError(plainError(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          App name
          <input
            required
            value={value.repo}
            onChange={(e) => setValue({ ...value, repo: e.target.value })}
          />
        </label>
        <label>
          Expected port
          <input
            required
            type="number"
            min="1"
            max="65535"
            value={value.default_port}
            onChange={(e) =>
              setValue({ ...value, default_port: Number(e.target.value) })
            }
          />
        </label>
        <label>
          App folder <small>optional; used to verify the process command</small>
          <div className="field-row">
            <input
              value={value.path}
              onChange={(e) => setValue({ ...value, path: e.target.value })}
            />
            <button
              type="button"
              onClick={() =>
                window.launcher
                  .pick("folder")
                  .then((p) => p && setValue({ ...value, path: p }))
              }
            >
              Browse…
            </button>
          </div>
        </label>
        <label>
          Framework
          <input
            value={value.framework}
            onChange={(e) => setValue({ ...value, framework: e.target.value })}
          />
        </label>
        <label>
          Note
          <input
            value={value.note}
            onChange={(e) => setValue({ ...value, note: e.target.value })}
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button disabled={busy} className="primary">
            Save assignment
          </button>
        </div>
      </form>
    </Modal>
  );
}
