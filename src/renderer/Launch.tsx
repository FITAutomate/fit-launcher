import React from "react";
import { createPortal } from "react-dom";
import {
  ReactFlow,
  Background,
  Controls,
  useNodesState,
  useReactFlow,
  ReactFlowProvider,
  PanOnScrollMode,
  type Node,
  type NodeProps,
  type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { Common } from "./ui";
import { Actions, Empty, hidePopover } from "./ui";
import type { Launch, Layout } from "../shared/schema";
import { shortcutTitle, titleInitials } from "../shared/shortcut-title";
import {
  findGroup,
  groupKey,
  groupName,
  newGroupName,
  pruneGroupState,
  recasedGroups,
  renameGroupState,
} from "../shared/launch-groups";
import { assignColors, groupStyle } from "./group-palette";
import { SHORT_CARD_HEIGHT } from "../shared/board-size";
import {
  CARD_WIDTH,
  GAP,
  HEADER_STEP,
  HOME_VIEW,
  MIN_ZOOM,
  byName,
  cardsByTitle,
  dropTarget,
  gridGeometry,
  groupIndexAt,
  moveCard,
  moveGroup,
  orderFromPositions,
  positionsFor,
  reconcile,
  renameGroup,
  rows,
  type Grid,
  type MyOrder,
  type View,
} from "./launch-layout";
import { plainError } from "./errors";
type BoardProps = Common & {
  query: string;
  edit: (entry?: Launch) => void;
  onGuide: () => void;
  commitLayout: (layout: Layout) => void;
  /** The header's place for the board tools; Board still owns them. */
  toolsSlot: HTMLElement | null;
};
type CardData = {
  entry: Launch;
  title: string;
  target: string;
  exists: boolean;
  color: string | undefined;
  /** The board has one column; the card is short unless it is open. */
  short: boolean;
  open: boolean;
  toggle: () => void;
  edit: () => void;
  remove: () => void;
  notify: Common["notify"];
};
type HeaderData = {
  key: string;
  count: number;
  folded: boolean;
  color: string | undefined;
  renaming: boolean;
  locked: boolean;
  move: (step: -1 | 1) => void;
  toggle: () => void;
  startRename: () => void;
  rename: (typed: string | null) => void;
};
type CardNode = Node<CardData, "repo">;
type HeaderNode = Node<HeaderData, "groupHeader">;
type BoardNode = CardNode | HeaderNode;
const headerId = (key: string) => "group:" + key;
/**
 * A card. On a board of one column it is short (symbol, title, folder mark
 * and the five buttons) until its toggle opens it to the full card in place.
 */
function RepoCard({ data }: NodeProps<CardNode>) {
  const full = !data.short || data.open;
  return (
    <article
      className={
        "repo-card " +
        (!data.exists ? "broken " : "") +
        (data.short ? "short" : "")
      }
      style={{
        ...groupStyle(data.color),
        height: full ? undefined : SHORT_CARD_HEIGHT,
      }}
    >
      <div className="drag-handle">
        <span className="repo-symbol" aria-hidden="true">
          {titleInitials(data.title)}
        </span>
        <span className="grow">
          <strong title={data.title}>{data.title}</strong>
          {full && <small>{data.entry.group}</small>}
        </span>
        {full && data.entry.shellName && (
          <span
            className="jump-command"
            title={"PowerShell jump command: " + data.entry.shellName}
          >
            {data.entry.shellName}
          </span>
        )}
        {full || data.exists ? (
          <span
            className={"status-dot " + (data.exists ? "good" : "bad")}
            title={data.exists ? "Folder available" : "Folder missing"}
          />
        ) : (
          <button
            className="missing-repair nodrag nopan"
            aria-label="Folder missing. Repair"
            title="Folder missing. Repair its location."
            onClick={data.edit}
          >
            <span aria-hidden="true">⚠</span> Repair
          </button>
        )}
        {data.short && (
          <button
            className="card-toggle nodrag nopan"
            aria-expanded={data.open}
            aria-label={`Details for ${data.title}`}
            title={data.open ? "Show less" : "Show details"}
            onClick={data.toggle}
          >
            <span className="fold-mark" aria-hidden="true" />
          </button>
        )}
      </div>
      {full && (
        <div className="card-path nodrag" title={data.target}>
          {data.target}
        </div>
      )}
      {full && !data.exists && (
        <div className="warning nodrag">
          Folder missing. Repair its location.
        </div>
      )}
      <Actions entry={data.entry} notify={data.notify} />
      {full && (
        <div className="card-foot nodrag nopan">
          <span>Folder shortcut</span>
          <button onClick={data.edit}>{data.exists ? "Edit" : "Repair"}</button>
          <button onClick={data.remove}>Remove</button>
        </div>
      )}
    </article>
  );
}
function GroupName({
  value,
  ready,
  done,
}: {
  value: string;
  ready: boolean;
  done: (typed: string | null) => void;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  const finished = React.useRef(false);
  const finish = (typed: string | null) => {
    if (finished.current) return;
    finished.current = true;
    done(typed);
  };
  // React Flow keeps a new node hidden until it is measured; it cannot take
  // focus before that.
  React.useEffect(() => {
    if (!ready) return;
    input.current?.focus();
    input.current?.select();
  }, [ready]);
  return (
    <input
      ref={input}
      className="group-name-input nodrag nopan"
      aria-label="Group name"
      placeholder={groupName("")}
      defaultValue={value}
      maxLength={80}
      onKeyDown={(event) => {
        if (event.key === "Enter") finish(event.currentTarget.value);
        if (event.key === "Escape") finish(null);
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  );
}
function GroupHeader({ data, height }: NodeProps<HeaderNode>) {
  const name = groupName(data.key);
  const cards = `${data.count} ${data.count === 1 ? "card" : "cards"}`;
  return (
    <div className="launch-group-header" style={groupStyle(data.color)}>
      {!data.renaming && (
        // Not `nodrag`: React Flow drags the header by this handle.
        <button
          className="group-handle nopan"
          aria-label={`Move group ${name}`}
          title="Drag to move the group. Up or Down arrow moves it one place."
          disabled={data.locked}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            data.move(event.key === "ArrowUp" ? -1 : 1);
          }}
        >
          <span aria-hidden="true">⠿</span>
        </button>
      )}
      <span className="group-swatch" aria-hidden="true" />
      {data.renaming ? (
        <GroupName value={data.key} ready={!!height} done={data.rename} />
      ) : (
        <>
          <button
            className="group-fold nodrag nopan"
            aria-expanded={!data.folded}
            aria-label={`${name}, ${cards}`}
            onClick={data.toggle}
          >
            <span className="fold-mark" aria-hidden="true" />
            <strong>{name}</strong>
            <span className="group-count">{data.count}</span>
          </button>
          <button
            className="group-rename nodrag nopan"
            aria-label={`Rename group ${name}`}
            onClick={data.startRename}
          >
            Rename
          </button>
        </>
      )}
    </div>
  );
}
const nodeTypes = {
  repo: RepoCard,
  groupHeader: GroupHeader,
};

/** Moves every node to its place in `view`; the dragged node stays put. */
function place(nodes: BoardNode[], view: View, dragged?: string): BoardNode[] {
  const bands = new Map(view.bands.map((band) => [band.key, band]));
  return nodes.map((node): BoardNode => {
    if (node.id === dragged) return node;
    if (node.type === "repo") {
      const position = view.positions[node.id];
      return {
        ...node,
        position: position ?? node.position,
        hidden: !position,
      };
    }
    const band = view.headers ? bands.get(node.data.key) : undefined;
    return {
      ...node,
      position: band ? { x: 0, y: band.y } : node.position,
      hidden: !band,
    };
  });
}

function Board(props: BoardProps) {
  const { state, notify, edit, query, commitLayout } = props;
  const launches = state.workspace.launches;
  const [nodes, setNodes, onNodesChange] = useNodesState<BoardNode>([]);
  const flow = useReactFlow<BoardNode>();
  const layout = React.useRef(state.layout);
  // My order. layout.json keeps it as `positions` (see positionsFor).
  const order = React.useRef<MyOrder>(
    orderFromPositions(launches, state.layout.positions),
  );
  const container = React.useRef<HTMLDivElement>(null);
  const strip = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(0);
  const [dragging, setDragging] = React.useState<null | "card" | "group">(null);
  const [renaming, setRenaming] = React.useState<string | null>(null);
  // The short cards that are open. Never stored.
  const [open, setOpen] = React.useState<ReadonlySet<string>>(new Set());
  // React Flow scrolls the board while a dragged node is near its edge. It
  // must stop where scrolling shows nothing more: over the strip, or past the
  // first or last folded group.
  const [autoPan, setAutoPan] = React.useState(true);
  const [announcement, setAnnouncement] = React.useState("");
  // A card drag keeps the view it started on. A group drag shows every group
  // folded from `top`, so the dragged header does not move when it starts.
  const drag = React.useRef<
    | { kind: "card"; id: string; order: MyOrder; grid: Grid; view: View }
    | { kind: "group"; id: string; key: string; order: MyOrder; top: number }
    | null
  >(null);
  const height =
    Math.max(
      0,
      ...nodes.map((node) =>
        node.type === "repo" ? node.measured?.height || 0 : 0,
      ),
    ) || 260;
  const grid = gridGeometry(
    width,
    height,
    Object.fromEntries(
      nodes
        .filter((node) => node.type === "repo" && open.has(node.id))
        .map((node) => [node.id, node.measured?.height || 0]),
    ),
  );
  // Changes when an open card makes its row taller or shorter.
  const tallKey = Object.entries(grid.tall ?? {})
    .map(([id, extra]) => `${id}:${extra}`)
    .sort()
    .join(",");
  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const sort = state.layout.sort;
  const titles = Object.fromEntries(
    launches.map((entry) => [
      entry.id,
      shortcutTitle(entry, state.resolved[entry.id]?.path || ""),
    ]),
  );
  const matches = (entry: Launch) =>
    (
      entry.label +
      " " +
      (entry.shellName || "") +
      " " +
      entry.group +
      " " +
      state.resolved[entry.id]?.path
    )
      .toLowerCase()
      .includes(query.toLowerCase());
  // The sort orders the cards inside each group; groups keep My order.
  const shown = (current: MyOrder) =>
    layout.current.sort === "name" ? cardsByTitle(current, titles) : current;
  function view(current = order.current, at = grid): View {
    const found = new Set(launches.filter(matches).map((entry) => entry.id));
    const moving = drag.current?.kind === "group" ? drag.current : null;
    return rows(shown(current), at, {
      folded: moving
        ? current.map((section) => section.key)
        : layout.current.foldedGroups,
      headers: current.length > 1,
      match: query ? (id) => found.has(id) : undefined,
      top: moving?.top,
    });
  }
  const bandY = (shownView: View, key: string) =>
    shownView.bands.find((band) => band.key === key)?.y ?? 0;

  React.useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [launches.length > 0]);

  // Every write stores My order as positions, never what the board shows,
  // and keeps the values it does not change.
  function persist(changes: Partial<Layout> = {}) {
    const next = {
      ...layout.current,
      viewport: flow.getViewport(),
      ...changes,
      positions: positionsFor(order.current, grid),
    };
    layout.current = next;
    commitLayout(next);
  }

  // The cards changed: bring My order, folds and colours up to date. The
  // persist effect below writes them. A group its cards renamed only in case
  // (Add/Edit) keeps its place, fold and colour, as a header rename does.
  React.useEffect(() => {
    for (const [from, to] of recasedGroups(
      order.current.map((section) => section.key),
      launches.map(groupKey),
    )) {
      order.current = renameGroup(order.current, from, to);
      layout.current = renameGroupState(layout.current, from, to, false);
    }
    order.current = reconcile(order.current, launches);
    // React Flow ends a drag without a stop when the dragged node goes.
    const present = new Set([
      ...launches.map((entry) => entry.id),
      ...order.current.map((section) => headerId(section.key)),
    ]);
    if (drag.current && !present.has(drag.current.id)) {
      drag.current = null;
      setDragging(null);
    }
    const pruned = pruneGroupState(layout.current, launches);
    layout.current = {
      ...pruned,
      groupColors: assignColors(
        order.current.map((section) => section.key),
        pruned.groupColors,
      ),
    };
  }, [state.workspace]);

  React.useEffect(() => {
    const colors = layout.current.groupColors;
    const folded = layout.current.foldedGroups;
    const built: BoardNode[] = [
      ...launches.map((entry): CardNode => ({
        id: entry.id,
        type: "repo",
        dragHandle: ".drag-handle",
        position: { x: 0, y: 0 },
        // Its buttons work during a search too, when the node is not
        // draggable and React Flow would let clicks through to the pane.
        style: { pointerEvents: "all" },
        data: {
          entry,
          title: titles[entry.id],
          target: state.resolved[entry.id]?.path || "",
          exists: state.resolved[entry.id]?.exists || false,
          color: colors[groupKey(entry)],
          short: grid.short,
          open: open.has(entry.id),
          toggle: () => toggle(entry.id),
          notify,
          edit: () => edit(entry),
          remove: async () => {
            if (
              !confirm(
                `Remove ${entry.label} from Launch? Its folder stays on disk.`,
              )
            )
              return;
            try {
              await props.save({
                ...state.workspace,
                launches: launches.filter((x) => x.id !== entry.id),
              });
            } catch (e) {
              notify(plainError(e), true);
            }
          },
        },
      })),
      ...order.current.map(({ key, ids }): HeaderNode => ({
        id: headerId(key),
        type: "groupHeader",
        dragHandle: ".group-handle",
        selectable: false,
        position: { x: 0, y: 0 },
        // Not draggable during a search, when React Flow would let clicks
        // through to the pane.
        style: {
          width: grid.columns * (CARD_WIDTH + GAP) - GAP,
          pointerEvents: "all",
        },
        data: {
          key,
          count: ids.length,
          folded: folded.includes(key),
          color: colors[key],
          renaming: renaming === key,
          locked: !!query,
          move: (step) => moveBy(key, step),
          toggle: () =>
            persist({
              foldedGroups: layout.current.foldedGroups.includes(key)
                ? layout.current.foldedGroups.filter((item) => item !== key)
                : [...layout.current.foldedGroups, key],
            }),
          startRename: () => setRenaming(key),
          rename: (typed) => {
            setRenaming(null);
            if (typed !== null) void rename(key, typed);
          },
        },
      })),
    ];
    setNodes((previous) =>
      place(
        built.map((node) => {
          const before = previous.find((item) => item.id === node.id);
          return {
            ...before,
            ...node,
            position: before?.position ?? node.position,
          } as BoardNode;
        }),
        view(),
        drag.current?.id,
      ),
    );
  }, [
    state.workspace,
    state.resolved,
    query,
    sort,
    state.layout.foldedGroups,
    renaming,
    grid.columns,
    grid.rowStep,
    grid.short,
    open,
    tallKey,
  ]);

  // Width/measurement changes only project the order; moving nodes never
  // define it. An open card changes no position that is stored.
  React.useEffect(() => {
    if (!width || dragging) return;
    persist();
  }, [grid.columns, grid.rowStep, width > 0, dragging, state.workspace]);

  // A move or a rename writes the layout first and the cards second.
  // saveLayout keeps the fold and colour of a name no card has yet, and the
  // card arrives already in its new place in My order; the workspace save then
  // forgets the state of a group it empties. A failed save puts both back.
  async function regroup(
    before: { order: MyOrder; layout: Layout },
    ids: string[],
    to: string,
  ) {
    try {
      await props.save({
        ...state.workspace,
        launches: launches.map((entry) =>
          ids.includes(entry.id) ? { ...entry, group: to } : entry,
        ),
      });
      return true;
    } catch (e) {
      order.current = before.order;
      persist({
        foldedGroups: before.layout.foldedGroups,
        groupColors: before.layout.groupColors,
      });
      setNodes((current) => place(current, view()));
      notify(plainError(e), true);
      return false;
    }
  }

  async function rename(from: string, typed: string) {
    const to = typed.trim();
    if (!to || to === from) return;
    const existing = findGroup(
      order.current.map((section) => section.key).filter((key) => key !== from),
      to,
    );
    if (
      existing !== undefined &&
      !confirm(`"${groupName(existing)}" already exists. Join the two groups?`)
    )
      return;
    const target = existing ?? to;
    const before = { order: order.current, layout: layout.current };
    const ids = order.current.find((section) => section.key === from)!.ids;
    order.current = renameGroup(order.current, from, target);
    const next = renameGroupState(
      layout.current,
      from,
      target,
      existing !== undefined,
    );
    persist({ foldedGroups: next.foldedGroups, groupColors: next.groupColors });
    await regroup(before, ids, target);
  }

  function arrange() {
    setNodes((current) => place(current, view()));
    persist({ viewport: HOME_VIEW });
    void flow.setViewport(HOME_VIEW);
  }
  /**
   * Shows My order after a group moved: the moved header stays where it was
   * on screen (at `fromY` before the move), and a screen reader hears its
   * new place.
   */
  function settleGroup(key: string, fromY: number) {
    const shownView = view();
    const vp = flow.getViewport();
    const next = {
      ...vp,
      y: vp.y + (fromY - bandY(shownView, key)) * vp.zoom,
    };
    void flow.setViewport(next);
    persist({ viewport: next });
    setNodes((current) => place(current, shownView));
    const index = order.current.findIndex((section) => section.key === key);
    setAnnouncement(
      `${groupName(key)} moved to place ${index + 1} of ${order.current.length}`,
    );
  }
  function moveBy(key: string, step: -1 | 1) {
    const index = order.current.findIndex((section) => section.key === key);
    if (query || index < 0) return;
    const fromY = bandY(view(), key);
    order.current = moveGroup(order.current, key, index + step);
    settleGroup(key, fromY);
  }
  function moveHeader(node: HeaderNode, finish: boolean) {
    const starting = drag.current;
    if (starting?.kind !== "group" || node.id !== starting.id) return;
    const y = node.position.y - starting.top;
    const slot = groupIndexAt(y, starting.order.length);
    // Past the first or last folded group the slot no longer changes.
    setAutoPan(Math.abs(y - slot * HEADER_STEP) <= HEADER_STEP / 2);
    const next = moveGroup(
      reconcile(starting.order, launches),
      starting.key,
      slot,
    );
    if (!finish) {
      setNodes((current) => place(current, view(next), node.id));
      return;
    }
    drag.current = null;
    setDragging(null);
    order.current = next;
    settleGroup(starting.key, starting.top + slot * HEADER_STEP);
  }

  const overStrip = (event: MouseEvent | TouchEvent) => {
    const box = strip.current?.getBoundingClientRect();
    const at = "changedTouches" in event ? event.changedTouches[0] : event;
    return (
      !!box &&
      !!at &&
      at.clientX >= box.left &&
      at.clientX <= box.right &&
      at.clientY >= box.top &&
      at.clientY <= box.bottom
    );
  };
  function landing(
    starting: { id: string; order: MyOrder; grid: Grid; view: View },
    position: { x: number; y: number },
    toStrip: boolean,
  ) {
    const start = reconcile(starting.order, launches);
    const target = toStrip
      ? { key: newGroupName(start.map((section) => section.key)), index: 0 }
      : dropTarget(starting.view, position, starting.grid);
    return {
      key: target.key,
      created: toStrip,
      from: start.find((section) => section.ids.includes(starting.id))?.key,
      order: moveCard(
        start,
        starting.id,
        target.key,
        target.index,
        layout.current.sort,
      ),
    };
  }
  async function reorder(
    node: BoardNode,
    finish: boolean,
    event: MouseEvent | TouchEvent,
  ) {
    const starting = drag.current;
    if (starting?.kind !== "card" || node.id !== starting.id) return;
    const next = landing(starting, node.position, overStrip(event));
    setAutoPan(!next.created);
    if (!finish) {
      // Over the new-group strip the other cards stay where they are.
      const preview = next.created
        ? starting.view
        : view(next.order, starting.grid);
      setNodes((current) => place(current, preview, node.id));
      return;
    }
    drag.current = null;
    setDragging(null);
    const before = { order: order.current, layout: layout.current };
    order.current = next.order;
    persist();
    setNodes((current) => place(current, view()));
    if (next.key === next.from) return;
    const saved = await regroup(before, [starting.id], next.key);
    if (!saved || !next.created) return;
    // The new group is first; its name is typed on its header, at the top.
    setRenaming(next.key);
    const top = { ...flow.getViewport(), y: HOME_VIEW.y };
    void flow.setViewport(top);
    persist({ viewport: top });
  }
  const fitOptions = { padding: 0.15, minZoom: MIN_ZOOM, maxZoom: 1 };
  if (!launches.length)
    return (
      <Empty title="Your projects, one home">
        <p>Add a shortcut or discover repositories in your scan roots.</p>
        <div className="guide-actions">
          <button className="primary" onClick={() => edit()}>
            Add your first shortcut
          </button>
          <button onClick={props.onGuide}>Get a project from GitHub</button>
        </div>
      </Empty>
    );
  const byId = new Map(launches.map((entry) => [entry.id, entry]));
  const allFolded = order.current.every((section) =>
    layout.current.foldedGroups.includes(section.key),
  );
  return (
    <div className="board" data-testid="launch-board" ref={container}>
      {props.toolsSlot &&
        createPortal(
          <>
            <select
              aria-label="Sort cards"
              value={sort}
              disabled={!!dragging}
              onChange={(event) => {
                persist({ sort: event.target.value as Layout["sort"] });
                hidePopover(event);
              }}
            >
              <option value="name">A to Z</option>
              <option value="custom">By hand</option>
            </select>
            {order.current.length > 1 && (
              <button
                disabled={!!query || !!dragging}
                onClick={(event) => {
                  hidePopover(event);
                  persist({
                    foldedGroups: allFolded
                      ? []
                      : order.current.map((section) => section.key),
                  });
                }}
              >
                {allFolded ? "Open all" : "Fold all"}
              </button>
            )}
            <button
              onClick={(event) => {
                hidePopover(event);
                void flow.fitView(fitOptions);
              }}
            >
              Fit all
            </button>
            <button
              disabled={!!query || !!dragging}
              onClick={(event) => {
                hidePopover(event);
                arrange();
              }}
            >
              Auto arrange
            </button>
            <button
              disabled={!!query || !!dragging}
              onClick={(event) => {
                hidePopover(event);
                if (!confirm("Reset the groups and the cards to name order?"))
                  return;
                order.current = byName(order.current, titles);
                arrange();
              }}
            >
              Reset layout
            </button>
          </>,
          props.toolsSlot,
        )}
      {/* The one band for the strip: above every card, under the header. */}
      <div className="board-head">
        {dragging === "card" && launches.length > 1 ? (
          <div ref={strip} className="launch-new-group">
            Drop here to start a new group
          </div>
        ) : (
          <span>
            {query
              ? "Clear search to rearrange cards"
              : [
                  sort === "name"
                    ? "Cards A to Z"
                    : "Cards by hand · Drag a card to reorder it",
                  // One group has no header, so no handle.
                  ...(order.current.length > 1
                    ? [
                        "Drag a card to another group",
                        "Drag a group by its handle",
                      ]
                    : []),
                ].join(" · ")}
          </span>
        )}
      </div>
      <div className="board-canvas">
        <ReactFlow
          nodes={nodes}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          minZoom={MIN_ZOOM}
          maxZoom={2}
          defaultViewport={state.layout.viewport}
          panOnScroll
          panOnScrollMode={PanOnScrollMode.Vertical}
          zoomOnScroll={false}
          zoomOnDoubleClick={false}
          nodesDraggable={!query}
          nodesFocusable={false}
          elementsSelectable={false}
          autoPanOnNodeDrag={autoPan}
          onNodeDragStart={(_e, node) => {
            setAutoPan(true);
            if (node.type === "groupHeader") {
              const index = order.current.findIndex(
                (section) => section.key === node.data.key,
              );
              // Every group folds from `top`, so the header stays put.
              drag.current = {
                kind: "group",
                id: node.id,
                key: node.data.key,
                order: order.current,
                top: node.position.y - index * HEADER_STEP,
              };
              setDragging("group");
              const folded = view();
              setNodes((current) => place(current, folded, node.id));
              return;
            }
            drag.current = {
              kind: "card",
              id: node.id,
              order: order.current,
              grid,
              view: view(),
            };
            setDragging("card");
          }}
          onNodeDrag={(e, node) =>
            node.type === "groupHeader"
              ? moveHeader(node, false)
              : void reorder(node, false, e)
          }
          onNodeDragStop={(e, node) =>
            node.type === "groupHeader"
              ? moveHeader(node, true)
              : void reorder(node, true, e)
          }
          onMoveEnd={(_e, viewport: Viewport) => persist({ viewport })}
          nodesConnectable={false}
          deleteKeyCode={null}
        >
          <Background gap={22} size={1.5} color="var(--canvas-dot)" />
          <Controls showInteractive={false} fitViewOptions={fitOptions} />
        </ReactFlow>
      </div>
      <p className="sr-only launch-announce" role="status" aria-live="polite">
        {announcement}
      </p>
      <details className="accessible-list">
        <summary>Project list</summary>
        {shown(order.current)
          .flatMap((section) => section.ids)
          .map((id) => byId.get(id))
          .filter((entry): entry is Launch => !!entry)
          .map((e) => (
            <div key={e.id}>
              <strong>{e.label}</strong>{" "}
              <span>Group: {groupName(groupKey(e))}</span>
              <Actions entry={e} notify={notify} />
            </div>
          ))}
      </details>
    </div>
  );
}
export default function LaunchBoard(props: BoardProps) {
  return (
    <ReactFlowProvider>
      <Board {...props} />
    </ReactFlowProvider>
  );
}
