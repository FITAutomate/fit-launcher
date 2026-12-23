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

type Card = { id: string; label: string; group: string };
const CARDS: Card[] = [
  { id: "a", label: "Example project", group: "Alpha" },
  { id: "b", label: "Alpha two", group: "Alpha" },
  { id: "c", label: "Beta one", group: "Beta" },
  { id: "d", label: "Beta two", group: "Beta" },
  { id: "e", label: "Gamma one", group: "Gamma" },
];

async function profile(
  name: string,
  cards = CARDS,
  extra: { layout?: unknown; theme?: string } = {},
) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `fit-groups-${name}-`));
  await fs.writeFile(
    path.join(dir, "workspace.json"),
    JSON.stringify({
      schemaVersion: 1,
      setupComplete: true,
      theme: extra.theme ?? "system",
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
  await expect(page.locator(".repo-card").first()).toBeVisible();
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
const onZone = (page: Page) => async () => {
  const zone = page.getByText("Drop here to start a new group", {
    exact: true,
  });
  await expect(zone).toBeVisible();
  const box = await zone.boundingBox();
  return { x: box!.x + 100, y: box!.y + box!.height / 2 };
};
async function myOrder(page: Page) {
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
    await myOrder(page);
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
    await myOrder(page);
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

test("the drop zone starts a new group that is named at once; the emptied group is forgotten", async () => {
  const dir = await profile("new-group");
  let { app, page } = await open(dir);
  try {
    await page
      .getByRole("button", { name: "Auto arrange", exact: true })
      .click();
    expect((await savedLayout(dir)).groupColors.Gamma).toBeTruthy();
    await drag(page, "e", onZone(page));
    const name = page.getByLabel("Group name", { exact: true });
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("New group");
    await expect.poll(() => groupOf(page, "e")).toBe("New group");
    await page.keyboard.type("Fresh");
    await page.keyboard.press("Enter");
    await expect.poll(() => groupOf(page, "e")).toBe("Fresh");
    await expect(header(page, "Fresh")).toBeVisible();
    await expect(header(page, "Gamma")).toHaveCount(0);
    await expect(
      page.getByText("Drop here to start a new group", { exact: true }),
    ).toHaveCount(0);
    ({ app, page } = await restart(app, dir));
    await expect(page.locator(".launch-group-header")).toHaveCount(3);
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
    await expect(page.getByLabel("Sort cards")).toHaveValue("name");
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
    await myOrder(page);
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

test("an order saved before groups shows sorted by name, and as it was under My order", async () => {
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
    // Name order: Alpha (Alpha two, Example project), Beta, Gamma.
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["b", "a", "c", "d", "e"]);
    // The board has written layout.json under Name; the earlier order must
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
      .toEqual(["b", "a", "c", "d", "e"]);
    await page.getByLabel("Sort cards").selectOption("custom");
    // Groups come in by their first card: Beta (c), Alpha (a), Gamma (e).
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

test("Reset layout sets My order back to name order and keeps groups, folds and colours", async () => {
  const dir = await profile("reset");
  const dialogs: string[] = [];
  const { app, page } = await open(dir, dialogs);
  try {
    await myOrder(page);
    await drag(page, "d", onCard(page, "c"));
    await expect
      .poll(() => shownOrder(page))
      .toEqual(["a", "b", "d", "c", "e"]);
    await fold(page, "Gamma").click();
    const before = (await state(page)).layout;
    await page
      .getByRole("button", { name: "Reset layout", exact: true })
      .click();
    expect(dialogs).toEqual(["Reset My order to name order?"]);
    // Name order inside Alpha puts "Alpha two" before "Example project".
    await expect.poll(() => shownOrder(page)).toEqual(["b", "a", "c", "d"]);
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
      await expect(first).toHaveCSS("color", "rgb(255, 255, 255)");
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
