import React from "react";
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
import { Actions, Empty } from "./ui";
import type { Launch, Layout } from "../shared/schema";
import { shortcutTitle, titleInitials } from "../shared/shortcut-title";
import {
  findGroup,
  groupKey,
  groupName,
  newGroupName,
  pruneGroupState,
  renameGroupState,
} from "../shared/launch-groups";
import { assignColors, groupStyle } from "./group-palette";
import {
  CARD_WIDTH,
  GAP,
  HOME_VIEW,
  MIN_ZOOM,
  byName,
  dropTarget,
  gridGeometry,
  moveCard,
  orderFromPositions,
  positionsFor,
  reconcile,
  renameGroup,
  rows,
  type Grid,
  type MyOrder,
  type View,
} from "./launch-layout";
type BoardProps = Common & {
  query: string;
  edit: (entry?: Launch) => void;
  onGuide: () => void;
  commitLayout: (layout: Layout) => void;
};
type CardData = {
  entry: Launch;
  title: string;
  target: string;
  exists: boolean;
  color: string | undefined;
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
  toggle: () => void;
  startRename: () => void;
  rename: (typed: string | null) => void;
};
type CardNode = Node<CardData, "repo">;
type HeaderNode = Node<HeaderData, "groupHeader">;
type ZoneNode = Node<Record<string, never>, "newGroup">;
type BoardNode = CardNode | HeaderNode | ZoneNode;
function RepoCard({ data }: NodeProps<CardNode>) {
  return (
    <article
      className={"repo-card " + (!data.exists ? "broken" : "")}
      style={groupStyle(data.color)}
    >
      <div className="drag-handle">
        <span className="repo-symbol" aria-hidden="true">
          {titleInitials(data.title)}
        </span>
        <span className="grow">
          <strong title={data.title}>{data.title}</strong>
          <small>{data.entry.group}</small>
        </span>
        {data.entry.shellName && (
          <span
            className="jump-command"
            title={"PowerShell jump command: " + data.entry.shellName}
          >
            {data.entry.shellName}
          </span>
        )}
        <span
          className={"status-dot " + (data.exists ? "good" : "bad")}
          title={data.exists ? "Folder available" : "Folder missing"}
        />
      </div>
      <div className="card-path nodrag" title={data.target}>
        {data.target}
      </div>
      {!data.exists && (
        <div className="warning nodrag">
          Folder missing. Repair its location.
        </div>
      )}
      <Actions entry={data.entry} notify={data.notify} />
      <div className="card-foot nodrag nopan">
        <span>Folder shortcut</span>
        <button onClick={data.edit}>{data.exists ? "Edit" : "Repair"}</button>
        <button onClick={data.remove}>Remove</button>
      </div>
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
function NewGroupZone() {
  return <div className="launch-new-group">Drop here to start a new group</div>;
}
const nodeTypes = {
  repo: RepoCard,
  groupHeader: GroupHeader,
  newGroup: NewGroupZone,
};
const NEW_GROUP_ZONE = "new-group";

/** Moves every node to its place in `view`; the dragged node stays put. */
function place(
  nodes: BoardNode[],
  view: View,
  dragged?: string,
  zone = view.end,
): BoardNode[] {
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
    if (node.type === "groupHeader") {
      const band = view.headers ? bands.get(node.data.key) : undefined;
      return {
        ...node,
        position: band ? { x: 0, y: band.y } : node.position,
        hidden: !band,
      };
    }
    // The new-group zone shows only while a card is dragged.
    return { ...node, position: { x: 0, y: zone }, hidden: !dragged };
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
    reconcile(orderFromPositions(launches, state.layout.positions), launches),
  );
  const container = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const drag = React.useRef<{
    id: string;
    order: MyOrder;
    grid: Grid;
    view: View;
  } | null>(null);
  const height =
    Math.max(
      0,
      ...nodes.map((node) =>
        node.type === "repo" ? node.measured?.height || 0 : 0,
      ),
    ) || 260;
  const { columns, rowStep } = gridGeometry(width, height);
  const grid = { columns, rowStep };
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
  const shown = (current: MyOrder) =>
    layout.current.sort === "name" ? byName(current, titles) : current;
  function view(current = order.current, at = grid): View {
    const found = new Set(launches.filter(matches).map((entry) => entry.id));
    return rows(shown(current), at, {
      folded: layout.current.foldedGroups,
      headers: current.length > 1,
      match: query ? (id) => found.has(id) : undefined,
    });
  }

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
  // persist effect below writes them.
  React.useEffect(() => {
    order.current = reconcile(order.current, launches);
    if (drag.current && !launches.some((e) => e.id === drag.current!.id)) {
      drag.current = null;
      setDragging(false);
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
        data: {
          entry,
          title: titles[entry.id],
          target: state.resolved[entry.id]?.path || "",
          exists: state.resolved[entry.id]?.exists || false,
          color: colors[groupKey(entry)],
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
              notify(String(e), true);
            }
          },
        },
      })),
      ...order.current.map(({ key, ids }): HeaderNode => ({
        id: "group:" + key,
        type: "groupHeader",
        draggable: false,
        selectable: false,
        position: { x: 0, y: 0 },
        // Not draggable, so React Flow would let clicks through to the pane.
        style: {
          width: columns * (CARD_WIDTH + GAP) - GAP,
          pointerEvents: "all",
        },
        data: {
          key,
          count: ids.length,
          folded: folded.includes(key),
          color: colors[key],
          renaming: renaming === key,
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
      {
        id: NEW_GROUP_ZONE,
        type: "newGroup",
        draggable: false,
        selectable: false,
        position: { x: 0, y: 0 },
        style: { width: columns * (CARD_WIDTH + GAP) - GAP },
        data: {},
      },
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
        drag.current?.view.end,
      ),
    );
  }, [
    state.workspace,
    state.resolved,
    query,
    sort,
    state.layout.foldedGroups,
    renaming,
    columns,
    rowStep,
  ]);

  // Width/measurement changes only project the order; moving nodes never define it.
  React.useEffect(() => {
    if (!width || dragging) return;
    persist();
  }, [columns, rowStep, width > 0, dragging, state.workspace]);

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
      notify(String(e), true);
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
  function landing(position: { x: number; y: number }) {
    const starting = drag.current!;
    const start = reconcile(starting.order, launches);
    const target = dropTarget(starting.view, position, starting.grid);
    const key =
      "newGroup" in target
        ? newGroupName(start.map((section) => section.key))
        : target.key;
    return {
      key,
      created: "newGroup" in target,
      from: start.find((section) => section.ids.includes(starting.id))?.key,
      order: moveCard(
        start,
        starting.id,
        key,
        "index" in target ? target.index : 0,
        layout.current.sort,
      ),
    };
  }
  async function reorder(node: BoardNode, finish: boolean) {
    const starting = drag.current;
    if (!starting || node.id !== starting.id) return;
    const next = landing(node.position);
    if (!finish) {
      // Over the new-group zone the other cards stay where they are.
      const preview = next.created
        ? starting.view
        : view(next.order, starting.grid);
      setNodes((current) =>
        place(current, preview, node.id, starting.view.end),
      );
      return;
    }
    drag.current = null;
    setDragging(false);
    const before = { order: order.current, layout: layout.current };
    order.current = next.order;
    persist();
    setNodes((current) => place(current, view()));
    if (next.key === next.from) return;
    const saved = await regroup(before, [starting.id], next.key);
    // The name is typed on the header; one group alone has none.
    if (saved && next.created && next.order.length > 1) setRenaming(next.key);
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
  return (
    <div className="board" data-testid="launch-board" ref={container}>
      <div className="board-tools">
        <span>
          {query
            ? "Clear search to rearrange cards"
            : sort === "name"
              ? "Sorted by name · Drag a card header to move it to another group"
              : "Drag a card header to reorder or move it to another group"}
        </span>
        <select
          aria-label="Sort cards"
          value={sort}
          disabled={dragging}
          onChange={(event) =>
            persist({ sort: event.target.value as Layout["sort"] })
          }
        >
          <option value="name">Name</option>
          <option value="custom">My order</option>
        </select>
        <button onClick={() => flow.fitView(fitOptions)}>Fit all</button>
        <button disabled={!!query || dragging} onClick={() => arrange()}>
          Auto arrange
        </button>
        <button
          disabled={!!query || dragging}
          onClick={() => {
            if (!confirm("Reset My order to name order?")) return;
            order.current = byName(order.current, titles);
            arrange();
          }}
        >
          Reset layout
        </button>
      </div>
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
        onNodeDragStart={(_e, node) => {
          if (node.type !== "repo") return;
          drag.current = {
            id: node.id,
            order: order.current,
            grid,
            view: view(),
          };
          setDragging(true);
        }}
        onNodeDrag={(_e, node) => void reorder(node, false)}
        onNodeDragStop={(_e, node) => void reorder(node, true)}
        onMoveEnd={(_e, viewport: Viewport) => persist({ viewport })}
        nodesConnectable={false}
        deleteKeyCode={null}
      >
        <Background gap={22} size={1.5} color="var(--canvas-dot)" />
        <Controls showInteractive={false} fitViewOptions={fitOptions} />
      </ReactFlow>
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
