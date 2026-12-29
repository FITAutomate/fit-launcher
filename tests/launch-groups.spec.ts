import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MIN_WINDOW } from "../src/shared/board-size";

type Card = { id: string; label: string; group: string };
const CARDS: Card[] = [
  { id: "a", label: "Example project", group: "Alpha" },
  { id: "b", label: "Alpha two", group: "Alpha" },
  { id: "c", label: "Beta one", group: "Beta" },
  { id: "d", label: "Beta two", group: "Beta" },
  { id: "e", label: "Gamma one", group: "Gamma" },
];
// Longer than the window: four groups of ten cards and a short last group.
const LONG: Card[] = [
  ...["Alpha", "Beta", "Gamma", "Delta"].flatMap((group) =>
    Array.from({ length: 10 }, (_, i) => ({
      id: `${group.toLowerCase()}-${i}`,
      label: `${group} ${i}`,
      group,
    })),
  ),
  { id: "epsilon-0", label: "Epsilon 0", group: "Epsilon" },
  { id: "epsilon-1", label: "Epsilon 1", group: "Epsilon" },
];

async function profile(
  name: string,
  cards = CARDS,
  extra: { layout?: unknown; theme?: string; shellIntegration?: boolean } = {},
) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `fit-groups-${name}-`));
  await fs.writeFile(
    path.join(dir, "workspace.json"),
    JSON.stringify({
      schemaVersion: 1,
      setupComplete: true,
      theme: extra.theme ?? "system",
      shellIntegration: extra.shellIntegration ?? false,
      launches: cards.map((card) => ({ ...card, absolutePath: dir })),
    }),
  );
  if (extra.layout)
    await fs.writeFile(
      path.join(dir, "layout.json"),
      JSON.stringify(extra.layout),
    );
  return dir;
}
async function open(dir: string, dialogs: string[] = []) {
  const app = await electron.launch({
    args: [".", "--data-dir", dir],
    colorScheme: null,
  });
  const page = await app.firstWindow();
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.accept();
  });
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1400, 1000),
  );
  // A card or, when every group is folded, a group header.
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  return { app, page };
}
async function restart(app: ElectronApplication, dir: string) {
  await app.close();
  return open(dir);
}
const state = (page: Page) => page.evaluate(() => window.launcher.state());
const groupOf = async (page: Page, id: string) =>
  (await state(page)).workspace.launches.find((card) => card.id === id)!.group;
const savedLayout = async (dir: string) =>
  JSON.parse(await fs.readFile(path.join(dir, "layout.json"), "utf8"));
/** Card ids on screen, by row and column. */
async function shownOrder(page: Page) {
  const nodes = await page
    .locator(".react-flow__node-repo")
    .evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        return {
          id: (element as HTMLElement).dataset.id!,
          x: box.left,
          y: box.top,
        };
      }),
    );
  return nodes.sort((a, b) => a.y - b.y || a.x - b.x).map((node) => node.id);
}
/** Group keys on screen, top to bottom. */
async function headerOrder(page: Page) {
  const headers = await page
    .locator(".react-flow__node-groupHeader")
    .evaluateAll((elements) =>
      elements.map((element) => ({
        key: (element as HTMLElement).dataset.id!.slice("group:".length),
        y: element.getBoundingClientRect().top,
      })),
    );
  return headers.sort((a, b) => a.y - b.y).map((item) => item.key);
}
const header = (page: Page, key: string) =>
  page.locator(`.react-flow__node-groupHeader[data-id="group:${key}"]`);
const fold = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}, \\d+ cards?$`) });
/** Drags a card by its header so that its header lands at `to`. */
async function drag(
  page: Page,
  id: string,
  to: () => Promise<{ x: number; y: number }>,
) {
  const from = await page
    .locator(`[data-id="${id}"] .drag-handle`)
    .boundingBox();
  if (!from) throw Error("Missing drag handle");
  await page.mouse.move(from.x + 80, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 90, from.y + 30, { steps: 3 });
  const target = await to();
  await page.mouse.move(target.x, target.y, { steps: 15 });
  await page.mouse.up();
}
/**
 * Drags a group by its handle so that the pointer ends at `to`, and holds it
 * there for `hold` ms before the drop.
 */
async function dragGroup(
  page: Page,
  key: string,
  to: () => Promise<{ x: number; y: number }>,
  hold = 0,
) {
  const from = await header(page, key).locator(".group-handle").boundingBox();
  if (!from) throw Error("Missing group handle");
  const x = from.x + from.width / 2,
    y = from.y + from.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 5, y - 5, { steps: 3 });
  const target = await to();
  await page.mouse.move(target.x, target.y, { steps: 15 });
  // React Flow scrolls the board while the pointer is held near its edge.
  if (hold) await page.waitForTimeout(hold);
  await page.mouse.up();
}
/** Scrolls the board down until the card `id` at its end is in view. */
async function toEnd(page: Page, id: string) {
  const board = (await page.locator(".react-flow").boundingBox())!;
  await page.mouse.move(board.x + board.width - 40, board.y + 200);
  for (let i = 0; i < 80; i++) {
    const box = await page.locator(`[data-id="${id}"]`).boundingBox();
    if (box && box.y + box.height < board.y + board.height - 20) return;
    await page.mouse.wheel(0, 200);
  }
  throw Error("The board did not reach its end");
}
const onCard = (page: Page, id: string) => async () => {
  const box = await page
    .locator(`[data-id="${id}"] .drag-handle`)
    .boundingBox();
  return { x: box!.x + 80, y: box!.y + 20 };
};
const onHeader = (page: Page, key: string) => async () => {
  const box = await header(page, key).boundingBox();
  return { x: box!.x + 100, y: box!.y + 20 };
};
const strip = (page: Page) =>
  page.getByText("Drop here to start a new group", { exact: true });
const onStrip = (page: Page) => async () => {
  await expect(strip(page)).toBeVisible();
  const box = await strip(page).boundingBox();
  return { x: box!.x + 100, y: box!.y + box!.height / 2 };
};
async function byHand(page: Page) {
  await page.getByLabel("Sort cards").selectOption("custom");
  await page.getByRole("button", { name: "Auto arrange", exact: true }).click();
}

test("a card dragged among the cards of another group joins it, also after a restart", async () => {
  const dir = await profile("move");
  let { app, page } = await open(dir);
  try {
    await expect(page.locator(".launch-group-header")).toHaveCount(3);
    await expect(header(page, "Alpha")).toContainText("Alpha");
    await expect(header(page, "Alpha").locator(".group-count")).toHaveText("2");
    await byHand(page);
    await drag(page, "a", onCard(page, "d"));
    await expect.poll(() => groupOf(page, "a")).toBe("Beta");
    await expect(header(page, "Alpha").locator(".group-count")).toHaveText("1");
    await expect(header(page, "Beta").locator(".group-count")).toHaveText("3");
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["b", "c", "a", "d", "e"]);
    ({ app, page } = await restart(app, dir));
    expect(await groupOf(page, "a")).toBe("Beta");
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["b", "c", "a", "d", "e"]);
    await page.getByText("Project list", { exact: true }).click();
    await expect(page.locator(".accessible-list")).toContainText(
      "Example project Group: Beta",
    );
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a card dropped on a folded header goes to the end of that group", async () => {
  const dir = await profile("folded-drop");
  let { app, page } = await open(dir);
  try {
    await byHand(page);
    await fold(page, "Gamma").click();
    await expect(fold(page, "Gamma")).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator('[data-id="e"]')).toHaveCount(0);
    await drag(page, "a", onHeader(page, "Gamma"));
    await expect.poll(() => groupOf(page, "a")).toBe("Gamma");
    await expect(fold(page, "Gamma")).toHaveAccessibleName("Gamma, 2 cards");
    await expect(page.locator('[data-id="a"]')).toHaveCount(0);
    ({ app, page } = await restart(app, dir));
    expect(await groupOf(page, "a")).toBe("Gamma");
    await fold(page, "Gamma").click();
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["b", "c", "d", "e", "a"]);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("the strip starts a new group, placed first and named at once; the emptied group is forgotten", async () => {
  const dir = await profile("new-group");
  let { app, page } = await open(dir);
  try {
    await page
      .getByRole("button", { name: "Auto arrange", exact: true })
      .click();
    expect((await savedLayout(dir)).groupColors.Gamma).toBeTruthy();
    await drag(page, "e", onStrip(page));
    const name = page.getByLabel("Group name", { exact: true });
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("New group");
    await expect.poll(() => groupOf(page, "e")).toBe("New group");
    await page.keyboard.type("Fresh");
    await page.keyboard.press("Enter");
    await expect.poll(() => groupOf(page, "e")).toBe("Fresh");
    await expect(header(page, "Fresh")).toBeVisible();
    await expect(header(page, "Gamma")).toHaveCount(0);
    await expect(strip(page)).toHaveCount(0);
    ({ app, page } = await restart(app, dir));
    await expect(page.locator(".launch-group-header")).toHaveCount(3);
    expect(await headerOrder(page)).toEqual(["Fresh", "Alpha", "Beta"]);
    const layout = await savedLayout(dir);
    expect(Object.keys(layout.groupColors).sort()).toEqual([
      "Alpha",
      "Beta",
      "Fresh",
    ]);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

/** Saves card `id` with `group` through the Edit dialog. */
async function editGroup(page: Page, id: string, group: string) {
  await page
    .locator(`[data-id="${id}"]`)
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await page.getByLabel("Group", { exact: true }).fill(group);
  await page
    .getByRole("button", { name: "Save shortcut", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
/** The id of the card saved first, top to bottom. */
const savedFirstGroup = async (dir: string) => {
  const positions: Record<string, { x: number; y: number }> = (
    await savedLayout(dir)
  ).positions;
  const [first] = Object.entries(positions).sort(
    ([, p], [, q]) => p.y - q.y || p.x - q.x,
  );
  return first?.[0];
};

test("a new group typed in Edit starts first, also after a restart; an existing group typed in Edit keeps the group order", async () => {
  const dir = await profile("edit-group");
  let { app, page } = await open(dir);
  try {
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Beta", "Gamma"]);
    await editGroup(page, "c", "Alpha");
    await expect.poll(() => groupOf(page, "c")).toBe("Alpha");
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Beta", "Gamma"]);
    await editGroup(page, "e", "Fresh");
    await expect.poll(() => groupOf(page, "e")).toBe("Fresh");
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Fresh", "Alpha", "Beta"]);
    // The layout is written after the workspace; restart once it has.
    await expect.poll(() => savedFirstGroup(dir)).toBe("e");
    ({ app, page } = await restart(app, dir));
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Fresh", "Alpha", "Beta"]);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("an existing group typed in Edit in another case joins that group with no new header, also after a restart", async () => {
  const dir = await profile("edit-group-case");
  let { app, page } = await open(dir);
  try {
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Beta", "Gamma"]);
    await editGroup(page, "c", "alpha");
    await expect.poll(() => groupOf(page, "c")).toBe("Alpha");
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Beta", "Gamma"]);
    await expect(header(page, "alpha")).toHaveCount(0);
    // Restart once the workspace file holds the joined group.
    await expect
      .poll(async () => {
        const saved = JSON.parse(
          await fs.readFile(path.join(dir, "workspace.json"), "utf8"),
        );
        return saved.launches.find((card: Card) => card.id === "c").group;
      })
      .toBe("Alpha");
    ({ app, page } = await restart(app, dir));
    expect(await groupOf(page, "c")).toBe("Alpha");
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Beta", "Gamma"]);
    await expect(header(page, "alpha")).toHaveCount(0);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("editing a group's only card to its name in other capitals keeps the group's place, fold and colour, also after a restart", async () => {
  // Purple is not the colour a new group would get (Alpha blue, Beta teal).
  const dir = await profile("edit-group-recase", CARDS, {
    layout: { schemaVersion: 1, groupColors: { Gamma: "purple" } },
  });
  let { app, page } = await open(dir);
  const same = async () => {
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Beta", "GAMMA"]);
    await expect(header(page, "Gamma")).toHaveCount(0);
    await expect(fold(page, "GAMMA")).toHaveAttribute("aria-expanded", "false");
    const { groupColors } = (await state(page)).layout;
    expect(groupColors.GAMMA).toBe("purple");
    expect(groupColors).not.toHaveProperty("Gamma");
  };
  try {
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Beta", "Gamma"]);
    await fold(page, "Gamma").click();
    await expect(fold(page, "Gamma")).toHaveAttribute("aria-expanded", "false");
    expect((await state(page)).layout.groupColors.Gamma).toBe("purple");
    // The folded group's card shows through a search, as for a user.
    await page.getByLabel("Search", { exact: true }).fill("Gamma one");
    await editGroup(page, "e", "GAMMA");
    await page.getByLabel("Search", { exact: true }).fill("");
    await expect.poll(() => groupOf(page, "e")).toBe("GAMMA");
    await same();
    // The layout is written after the workspace; restart once it has.
    await expect
      .poll(async () => {
        const { foldedGroups, groupColors } = await savedLayout(dir);
        return { foldedGroups, groupColors };
      })
      .toEqual({
        foldedGroups: ["GAMMA"],
        groupColors: { Alpha: "blue", Beta: "teal", GAMMA: "purple" },
      });
    ({ app, page } = await restart(app, dir));
    expect(await groupOf(page, "e")).toBe("GAMMA");
    await same();
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("six cards in one group show no header and pack as before", async () => {
  const cards = Array.from({ length: 6 }, (_, i) => ({
    id: `card-${i}`,
    label: `Project ${i}`,
    group: "Example projects",
  }));
  const dir = await profile("one-group", cards);
  const { app, page } = await open(dir);
  try {
    await expect(page.locator(".repo-card")).toHaveCount(6);
    await page
      .getByRole("button", { name: "Auto arrange", exact: true })
      .click();
    await expect(page.locator(".launch-group-header")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Fold all", exact: true }),
    ).toHaveCount(0);
    const sort = page.getByLabel("Sort cards");
    await expect(sort).toHaveValue("name");
    await expect(sort.locator("option:checked")).toHaveText("A to Z");
    await expect(sort.locator("option")).toHaveText(["A to Z", "By hand"]);
    await expect
      .poll(() => shownOrder(page))
      .toEqual(cards.map((card) => card.id));
    const positions = (await state(page)).layout.positions;
    // Columns from x = 0 and rows from y = 0, as the grid without groups.
    expect(positions["card-0"]).toEqual({ x: 0, y: 0 });
    expect(positions["card-1"]).toEqual({ x: 340, y: 0 });
    const boxes = await page
      .locator(".repo-card")
      .evaluateAll((elements) =>
        elements.map((element) => element.getBoundingClientRect().toJSON()),
      );
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        expect(
          a.right <= b.left + 0.1 ||
            b.right <= a.left + 0.1 ||
            a.bottom <= b.top + 0.1 ||
            b.bottom <= a.top + 0.1,
        ).toBe(true);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a fold, the sort, the colours and the order inside a folded group survive a pan, zoom, drag and restart", async () => {
  const dir = await profile("fold");
  let { app, page } = await open(dir);
  try {
    await byHand(page);
    await drag(page, "d", onCard(page, "c"));
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["a", "b", "d", "c", "e"]);
    await fold(page, "Beta").click();
    await expect(fold(page, "Beta")).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator('[data-id="c"]')).toHaveCount(0);
    const colors = (await state(page)).layout.groupColors;
    expect(Object.keys(colors).sort()).toEqual(["Alpha", "Beta", "Gamma"]);
    const board = (await page.locator(".react-flow").boundingBox())!;
    await page.mouse.move(board.x + board.width - 40, board.y + 200);
    await page.mouse.wheel(0, 300);
    await page.locator(".react-flow__controls-zoomout").click();
    await drag(page, "b", onCard(page, "a"));
    await expect.poll(() => shownOrder(page)).toEqual(["b", "a", "e"]);
    await expect
      .poll(async () => (await savedLayout(dir)).viewport.zoom)
      .toBeLessThan(1);
    const saved = await savedLayout(dir);
    expect(saved).toMatchObject({
      schemaVersion: 1,
      sort: "custom",
      foldedGroups: ["Beta"],
      groupColors: colors,
    });
    ({ app, page } = await restart(app, dir));
    await expect(fold(page, "Beta")).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByLabel("Sort cards")).toHaveValue("custom");
    await expect(
      page.getByLabel("Sort cards").locator("option:checked"),
    ).toHaveText("By hand");
    expect((await state(page)).layout.groupColors).toEqual(colors);
    expect((await state(page)).layout.viewport).toEqual(saved.viewport);
    await fold(page, "Beta").click();
    await expect(fold(page, "Beta")).toHaveAttribute("aria-expanded", "true");
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["b", "a", "d", "c", "e"]);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("an order saved before groups keeps its group order in both sorts, with the cards A to Z or as they were", async () => {
  // Row-major order from an earlier build: c, a, e, d, b with groups mixed.
  const dir = await profile("earlier", CARDS, {
    layout: {
      schemaVersion: 1,
      positions: {
        c: { x: 0, y: 0 },
        a: { x: 340, y: 0 },
        e: { x: 680, y: 0 },
        d: { x: 0, y: 300 },
        b: { x: 340, y: 300 },
      },
      viewport: { x: 20, y: 20, zoom: 1 },
    },
  });
  let { app, page } = await open(dir);
  try {
    await expect(page.getByLabel("Sort cards")).toHaveValue("name");
    // Groups come in by their first card: Beta (c), Alpha (a), Gamma (e).
    // A to Z puts "Alpha two" before "Example project".
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["c", "d", "b", "a", "e"]);
    // The board has written layout.json under A to Z; the earlier order must
    // survive that write and a restart.
    await expect
      .poll(async () => {
        const saved = await savedLayout(dir);
        return [saved.sort, Object.keys(saved.groupColors ?? {}).length];
      })
      .toEqual(["name", 3]);
    expect(Object.keys((await savedLayout(dir)).positions).sort()).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
    ({ app, page } = await restart(app, dir));
    await expect(page.getByLabel("Sort cards")).toHaveValue("name");
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["c", "d", "b", "a", "e"]);
    await page.getByLabel("Sort cards").selectOption("custom");
    // By hand the cards are as they were saved.
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["c", "d", "a", "b", "e"]);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a rename changes every card of the group, and the name of another group joins them after asking", async () => {
  const dir = await profile("rename");
  const dialogs: string[] = [];
  const { app, page } = await open(dir, dialogs);
  try {
    // Rename works from the keyboard.
    await page.getByRole("button", { name: "Rename group Alpha" }).focus();
    await page.keyboard.press("Enter");
    const name = page.getByLabel("Group name", { exact: true });
    await expect(name).toBeFocused();
    await name.fill("Delta");
    await name.press("Enter");
    await expect
      .poll(async () =>
        (await state(page)).workspace.launches.map((card) => card.group),
      )
      .toEqual(["Delta", "Delta", "Beta", "Beta", "Gamma"]);
    expect(dialogs).toEqual([]);
    const color = (await state(page)).layout.groupColors.Beta;
    await page.getByRole("button", { name: "Rename group Delta" }).click();
    await name.fill("beta");
    await name.press("Enter");
    await expect
      .poll(async () =>
        (await state(page)).workspace.launches.map((card) => card.group),
      )
      .toEqual(["Beta", "Beta", "Beta", "Beta", "Gamma"]);
    expect(dialogs).toEqual(['"Beta" already exists. Join the two groups?']);
    await expect(page.locator(".launch-group-header")).toHaveCount(2);
    await expect(fold(page, "Beta")).toHaveAccessibleName("Beta, 4 cards");
    expect((await state(page)).layout.groupColors).toEqual({
      Beta: color,
      Gamma: expect.any(String),
    });
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a folded, coloured group renamed on its header keeps its place, fold and colour, also after a restart", async () => {
  // Purple is not the colour a new group would get (Alpha blue, Gamma teal).
  const dir = await profile("rename-folded", CARDS, {
    layout: { schemaVersion: 1, groupColors: { Beta: "purple" } },
  });
  const dialogs: string[] = [];
  let { app, page } = await open(dir, dialogs);
  const same = async () => {
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Delta", "Gamma"]);
    await expect(header(page, "Beta")).toHaveCount(0);
    await expect(fold(page, "Delta")).toHaveAttribute("aria-expanded", "false");
    const { groupColors } = (await state(page)).layout;
    expect(groupColors.Delta).toBe("purple");
    expect(groupColors).not.toHaveProperty("Beta");
  };
  try {
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Beta", "Gamma"]);
    await fold(page, "Beta").click();
    await expect(fold(page, "Beta")).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: "Rename group Beta" }).click();
    const name = page.getByLabel("Group name", { exact: true });
    await name.fill("Delta");
    await name.press("Enter");
    await expect.poll(() => groupOf(page, "c")).toBe("Delta");
    expect(dialogs).toEqual([]);
    await same();
    // The cards are written after the layout; restart once both are.
    await expect
      .poll(async () => {
        const { foldedGroups, groupColors } = await savedLayout(dir);
        return {
          foldedGroups,
          Delta: groupColors.Delta,
          Beta: groupColors.Beta,
        };
      })
      .toEqual({ foldedGroups: ["Delta"], Delta: "purple", Beta: undefined });
    ({ app, page } = await restart(app, dir));
    expect(await groupOf(page, "d")).toBe("Delta");
    await same();
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

// A folder where the shell shortcuts go makes the third write of the save
// fail, after workspace.json and layout.json were replaced.
test("a rename whose shell shortcuts cannot be written keeps the group's name, place, fold and colour on screen and on disk, also after a restart, and saves once the cause is gone", async () => {
  const dir = await profile("rename-fails", CARDS, {
    layout: { schemaVersion: 1, groupColors: { Beta: "purple" } },
    shellIntegration: true,
  });
  const shortcuts = path.join(dir, "integrations", "shortcuts.ps1");
  await fs.mkdir(shortcuts, { recursive: true });
  const leftovers = async () =>
    [
      ...(await fs.readdir(dir)),
      ...(await fs.readdir(path.join(dir, "integrations"))),
    ].filter((file) => file.endsWith(".tmp"));
  const backups = () => fs.readdir(path.join(dir, "backups"));
  let { app, page } = await open(dir);
  const rename = async (to: string) => {
    await page.getByRole("button", { name: "Rename group Beta" }).click();
    const name = page.getByLabel("Group name", { exact: true });
    await name.fill(to);
    await name.press("Enter");
  };
  const same = async () => {
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Beta", "Gamma"]);
    await expect(header(page, "Delta")).toHaveCount(0);
    await expect(fold(page, "Beta")).toHaveAttribute("aria-expanded", "false");
    expect((await state(page)).layout.groupColors.Beta).toBe("purple");
    expect(await groupOf(page, "c")).toBe("Beta");
    expect(await groupOf(page, "d")).toBe("Beta");
  };
  try {
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Beta", "Gamma"]);
    await fold(page, "Beta").click();
    await expect(fold(page, "Beta")).toHaveAttribute("aria-expanded", "false");
    await expect
      .poll(async () => (await savedLayout(dir)).foldedGroups)
      .toEqual(["Beta"]);
    const before = await backups();
    await rename("Delta");
    await expect(page.locator(".toast.error span")).toBeVisible();
    await same();
    // The board writes the layout back after the failed save; wait for it.
    await expect
      .poll(async () => {
        const workspace = JSON.parse(
          await fs.readFile(path.join(dir, "workspace.json"), "utf8"),
        );
        const { foldedGroups, groupColors } = await savedLayout(dir);
        return {
          groups: workspace.launches.map((card: Card) => card.group),
          foldedGroups,
          Beta: groupColors.Beta,
          Delta: groupColors.Delta,
        };
      })
      .toEqual({
        groups: ["Alpha", "Alpha", "Beta", "Beta", "Gamma"],
        foldedGroups: ["Beta"],
        Beta: "purple",
        Delta: undefined,
      });
    expect(await leftovers()).toEqual([]);
    expect(await backups()).toEqual(before);
    ({ app, page } = await restart(app, dir));
    await same();
    await fs.rm(shortcuts, { recursive: true });
    await rename("Delta");
    await expect.poll(() => groupOf(page, "c")).toBe("Delta");
    await expect(fold(page, "Delta")).toHaveAttribute("aria-expanded", "false");
    expect((await state(page)).layout.groupColors.Delta).toBe("purple");
    expect((await fs.stat(shortcuts)).isFile()).toBe(true);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

// The import reads the file with the PowerShell helper, so this runs on
// Windows only, like every Electron test here.
test("a PowerShell import whose category matches a group apart from case joins that group, also after a restart", async () => {
  const dir = await profile("import-group");
  const file = path.join(dir, "functions.ps1");
  await fs.writeFile(
    file,
    [
      "# -- alpha --",
      `function sample-new { Set-Location -LiteralPath '${dir.replaceAll("'", "''")}' }`,
      "",
    ].join("\n"),
  );
  let { app, page } = await open(dir);
  const added = async () =>
    (await state(page)).workspace.launches.find(
      (card) => card.shellName === "sample-new",
    );
  const same = async () => {
    expect((await added())?.group).toBe("Alpha");
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Beta", "Gamma"]);
    await expect(header(page, "alpha")).toHaveCount(0);
    await expect(fold(page, "Alpha")).toHaveAccessibleName("Alpha, 3 cards");
  };
  try {
    await app.evaluate(({ dialog }, value) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [value],
      });
    }, file);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await page
      .getByRole("button", {
        name: "Import PowerShell folder shortcuts",
        exact: true,
      })
      .click();
    await page.getByRole("button", { name: "Choose functions file…" }).click();
    await page.getByRole("button", { name: "Use these shortcuts" }).click();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.locator("dialog")).toHaveCount(0);
    await expect.poll(async () => (await added())?.group).toBe("Alpha");
    await same();
    // The layout is written after the workspace; restart once it has.
    const id = (await added())!.id;
    await expect
      .poll(async () => Object.keys((await savedLayout(dir)).positions))
      .toContain(id);
    ({ app, page } = await restart(app, dir));
    await same();
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a search shows matches inside a folded group and leaves the folds alone", async () => {
  const dir = await profile("search");
  const { app, page } = await open(dir);
  try {
    // The fold control works from the keyboard.
    await fold(page, "Beta").focus();
    await page.keyboard.press("Enter");
    await expect(fold(page, "Beta")).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator('[data-id="d"]')).toHaveCount(0);
    await page.getByLabel("Search", { exact: true }).fill("Beta two");
    await expect(page.locator('[data-id="d"]')).toBeVisible();
    await expect(page.locator('[data-id="c"]')).toHaveCount(0);
    await expect(header(page, "Alpha")).toHaveCount(0);
    await expect(header(page, "Gamma")).toHaveCount(0);
    await expect(header(page, "Beta")).toBeVisible();
    expect((await state(page)).layout.foldedGroups).toEqual(["Beta"]);
    await page.getByLabel("Search", { exact: true }).fill("");
    await expect(page.locator('[data-id="d"]')).toHaveCount(0);
    await expect(fold(page, "Beta")).toHaveAttribute("aria-expanded", "false");
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("Reset layout puts the groups and the cards back in name order and keeps groups, folds and colours", async () => {
  const dir = await profile("reset");
  const dialogs: string[] = [];
  const { app, page } = await open(dir, dialogs);
  try {
    await byHand(page);
    await drag(page, "d", onCard(page, "c"));
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["a", "b", "d", "c", "e"]);
    await fold(page, "Gamma").click();
    await page.getByRole("button", { name: "Move group Gamma" }).focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Gamma", "Alpha", "Beta"]);
    const before = (await state(page)).layout;
    await page
      .getByRole("button", { name: "Reset layout", exact: true })
      .click();
    expect(dialogs).toEqual(["Reset the groups and the cards to name order?"]);
    // Name order inside Alpha puts "Alpha two" before "Example project".
    await expect.poll(() => shownOrder(page)).toEqual(["b", "a", "c", "d"]);
    expect(await headerOrder(page)).toEqual(["Alpha", "Beta", "Gamma"]);
    const after = (await state(page)).layout;
    expect(after.sort).toBe("custom");
    expect(after.foldedGroups).toEqual(["Gamma"]);
    expect(after.groupColors).toEqual(before.groupColors);
    expect(
      (await state(page)).workspace.launches.map((card) => card.group),
    ).toEqual(CARDS.map((card) => card.group));
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a group dragged by its handle from the end of a long board goes to the top with its cards, also folded, and keeps its place after a restart in both sorts", async () => {
  const dir = await profile("group-drag", LONG);
  let { app, page } = await open(dir);
  try {
    await expect(page.locator(".launch-group-header")).toHaveCount(5);
    await toEnd(page, "epsilon-1");
    // The board is longer than the window: the first group is out of view.
    await expect(header(page, "Alpha")).not.toBeInViewport();
    // Held at the top edge, the board scrolls no further than the first
    // group, and the dropped group and the board under it stay in view.
    const topEdge = async () => {
      const board = (await page.locator(".react-flow").boundingBox())!;
      return { x: board.x + 300, y: board.y + 10 };
    };
    await dragGroup(page, "Epsilon", topEdge, 1500);
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Epsilon", "Alpha", "Beta", "Gamma", "Delta"]);
    await expect(header(page, "Epsilon")).toBeInViewport();
    await expect(page.locator('[data-id="epsilon-0"]')).toBeInViewport();
    await page
      .getByRole("button", { name: "Auto arrange", exact: true })
      .click();
    await expect
      .poll(async () => (await shownOrder(page)).slice(0, 3))
      .toEqual(["epsilon-0", "epsilon-1", "alpha-0"]);
    // A folded group moves the same way.
    await fold(page, "Alpha").click();
    await expect(fold(page, "Alpha")).toHaveAttribute("aria-expanded", "false");
    await dragGroup(page, "Alpha", onHeader(page, "Epsilon"));
    const moved = ["Alpha", "Epsilon", "Beta", "Gamma", "Delta"];
    await expect.poll(() => headerOrder(page)).toEqual(moved);
    await expect(fold(page, "Alpha")).toHaveAttribute("aria-expanded", "false");
    await expect(fold(page, "Epsilon")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    ({ app, page } = await restart(app, dir));
    await expect.poll(() => headerOrder(page)).toEqual(moved);
    await expect(fold(page, "Alpha")).toHaveAttribute("aria-expanded", "false");
    await page.getByLabel("Sort cards").selectOption("custom");
    await expect.poll(() => headerOrder(page)).toEqual(moved);
    await page.getByLabel("Sort cards").selectOption("name");
    await expect.poll(() => headerOrder(page)).toEqual(moved);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a group moves one place with the arrow keys on its handle, a screen reader hears its place, and it keeps it after a restart", async () => {
  const dir = await profile("group-keys");
  let { app, page } = await open(dir);
  try {
    const handle = page.getByRole("button", { name: "Move group Gamma" });
    await handle.focus();
    await page.keyboard.press("ArrowUp");
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Gamma", "Beta"]);
    await expect(page.locator(".launch-announce")).toHaveText(
      "Gamma moved to place 2 of 3",
    );
    await expect(handle).toBeFocused();
    // The cards come with their group, A to Z inside it.
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["b", "a", "e", "c", "d"]);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await expect(page.locator(".launch-announce")).toHaveText(
      "Gamma moved to place 2 of 3",
    );
    ({ app, page } = await restart(app, dir));
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["Alpha", "Gamma", "Beta"]);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("while a card is dragged the strip is at the top of the board, also at its end, and its new group is first", async () => {
  const dir = await profile("strip", LONG);
  const { app, page } = await open(dir);
  try {
    await toEnd(page, "epsilon-1");
    await expect(strip(page)).toHaveCount(0);
    const from = (await page
      .locator('[data-id="epsilon-1"] .drag-handle')
      .boundingBox())!;
    await page.mouse.move(from.x + 80, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(from.x + 90, from.y + 30, { steps: 3 });
    await expect(strip(page)).toHaveCount(1);
    await expect(strip(page)).toBeInViewport();
    const box = (await strip(page).boundingBox())!;
    const board = (await page.getByTestId("launch-board").boundingBox())!;
    const flow = (await page.locator(".react-flow").boundingBox())!;
    // In the board head: the top of the board, above every card.
    expect(Math.abs(box.y - board.y)).toBeLessThan(2);
    expect(Math.abs(box.y + box.height - flow.y)).toBeLessThan(2);
    await page.mouse.move(box.x + 100, box.y + box.height / 2, { steps: 15 });
    await page.mouse.up();
    const name = page.getByLabel("Group name", { exact: true });
    await expect(name).toBeFocused();
    await expect(name).toBeInViewport();
    await expect
      .poll(() => headerOrder(page))
      .toEqual(["New group", "Alpha", "Beta", "Gamma", "Delta", "Epsilon"]);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

for (const [width, height] of [
  [1400, 1000],
  [MIN_WINDOW.width, MIN_WINDOW.height],
])
  test(`at ${width} by ${height}, while a card is dragged the strip's box overlaps neither the header, nor a card, nor a group header, and a drop on it starts a group`, async () => {
    const dir = await profile("strip-boxes");
    const { app, page } = await open(dir);
    try {
      await app.evaluate(
        ({ BrowserWindow }, [w, h]) =>
          BrowserWindow.getAllWindows()[0].setContentSize(w, h),
        [width, height],
      );
      await expect
        .poll(() =>
          page.evaluate(() => [window.innerWidth, window.innerHeight]),
        )
        .toEqual([width, height]);
      await expect(page.locator(".launch-group-header")).toHaveCount(3);
      // Wide, the last card, whose group the drag empties; at the smallest
      // size, the second card on screen.
      const narrow = width === MIN_WINDOW.width;
      if (narrow)
        await expect(page.locator(".repo-card.short").first()).toBeVisible();
      const id = narrow ? (await shownOrder(page))[1] : "e";
      const from = (await page
        .locator(`[data-id="${id}"] .drag-handle`)
        .boundingBox())!;
      await page.mouse.move(from.x + 80, from.y + 20);
      await page.mouse.down();
      await page.mouse.move(from.x + 90, from.y + 30, { steps: 3 });
      await expect(strip(page)).toBeVisible();
      const box = (await strip(page).boundingBox())!;
      const banner = (await page.getByRole("banner").boundingBox())!;
      // What shows of each node: the part inside the board's pane.
      const nodes = await page.evaluate(() => {
        const pane = document
          .querySelector(".react-flow")!
          .getBoundingClientRect();
        return Array.from(
          document.querySelectorAll(
            ".react-flow__node-repo, .react-flow__node-groupHeader",
          ),
        )
          .map((node) => {
            const r = node.getBoundingClientRect();
            const x = Math.max(r.left, pane.left),
              y = Math.max(r.top, pane.top);
            return {
              id: (node as HTMLElement).dataset.id!,
              x,
              y,
              width: Math.min(r.right, pane.right) - x,
              height: Math.min(r.bottom, pane.bottom) - y,
            };
          })
          .filter((r) => r.width > 0 && r.height > 0);
      });
      expect(nodes.length).toBeGreaterThan(3);
      const overlap = (
        a: { x: number; y: number; width: number; height: number },
        b: { x: number; y: number; width: number; height: number },
      ) =>
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height;
      expect(overlap(box, banner)).toBe(false);
      for (const node of nodes) expect(overlap(box, node), node.id).toBe(false);
      // Nothing lies over it where the drop lands. The strip lets the pointer
      // through to the band it fills.
      const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      expect(
        await page.evaluate(
          ({ x, y }) =>
            !!document.elementFromPoint(x, y)?.closest(".board-head"),
          center,
        ),
      ).toBe(true);
      await page.mouse.move(center.x, center.y, { steps: 15 });
      await page.mouse.up();
      await expect
        .poll(() => headerOrder(page))
        .toEqual(
          narrow
            ? ["New group", "Alpha", "Beta", "Gamma"]
            : ["New group", "Alpha", "Beta"],
        );
      await expect.poll(() => groupOf(page, id)).toBe("New group");
    } finally {
      await app.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

test("no strip shows when the dragged card is the only card", async () => {
  const dir = await profile("solo", [
    { id: "solo", label: "Solo project", group: "Alpha" },
  ]);
  const { app, page } = await open(dir);
  try {
    const from = (await page
      .locator('[data-id="solo"] .drag-handle')
      .boundingBox())!;
    await page.mouse.move(from.x + 80, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(from.x + 90, from.y + 60, { steps: 5 });
    // The drag is on: the sort cannot change while a card is dragged.
    await expect(page.getByLabel("Sort cards")).toBeDisabled();
    await expect(strip(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(page.getByLabel("Sort cards")).toBeEnabled();
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("Fold all folds every group and Open all opens them, also after a restart", async () => {
  const dir = await profile("fold-all");
  let { app, page } = await open(dir);
  try {
    const names = ["Alpha", "Beta", "Gamma"];
    await page.getByRole("button", { name: "Fold all", exact: true }).click();
    for (const name of names)
      await expect(fold(page, name)).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator(".repo-card")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Open all", exact: true }),
    ).toBeVisible();
    ({ app, page } = await restart(app, dir));
    for (const name of names)
      await expect(fold(page, name)).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: "Open all", exact: true }).click();
    for (const name of names)
      await expect(fold(page, name)).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(".repo-card")).toHaveCount(5);
    await expect(
      page.getByRole("button", { name: "Fold all", exact: true }),
    ).toBeVisible();
    ({ app, page } = await restart(app, dir));
    await expect(page.locator(".repo-card")).toHaveCount(5);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

for (const [theme, fill] of [
  ["light", "rgb(29, 78, 216)"],
  ["dark", "rgb(37, 99, 235)"],
] as const)
  test(`in ${theme}, the first card button has its group's colour and the symbol shows the title's letters`, async () => {
    const dir = await profile(theme, CARDS, { theme });
    const { app, page } = await open(dir);
    try {
      const card = page.locator('[data-id="a"]');
      await expect(card.locator(".repo-symbol")).toHaveText("EP");
      await expect(page.locator('[data-id="b"] .repo-symbol')).toHaveText("AT");
      const first = card.locator(".actions button").first();
      await expect(first).toHaveText("Explorer");
      await expect(first).toHaveCSS("background-color", fill);
      await expect(first).toHaveCSS("color", "rgb(248, 250, 252)");
      await expect(header(page, "Alpha").locator(".group-swatch")).toHaveCSS(
        "background-color",
        fill,
      );
      // The other groups have other colours.
      await expect(
        page.locator('[data-id="c"] .actions button').first(),
      ).not.toHaveCSS("background-color", fill);
      await page.screenshot({
        path: `test-results/launch-groups-${theme}.png`,
      });
    } finally {
      await app.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
