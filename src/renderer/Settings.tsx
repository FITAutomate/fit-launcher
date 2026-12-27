import React from "react";
import YAML from "yaml";
import {
  RegistrySchema,
  ThemeSchema,
  type Workspace,
  type Launch,
  type Root,
} from "../shared/schema";
import {
  removeRoot,
  rootCardPaths,
  rootCards,
  type FolderKeys,
} from "../shared/root-cards";
import { Help, Modal, type Common } from "./ui";
import { placeCards } from "../shared/launch-groups";
import { plainError } from "./errors";
/** A settings section whose head, and its Help, stay visible while it is closed. */
function Section({
  title,
  help,
  children,
}: {
  title: string;
  help?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  return (
    <section className="setting-section">
      <div className="setting-head">
        <button
          type="button"
          className="disclosure"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {title}
        </button>
        {help && <Help topic={title}>{help}</Help>}
      </div>
      <div id={id} hidden={!open}>
        {children}
      </div>
    </section>
  );
}
/**
 * Saves at once, outside the draft, also when Settings closes with Cancel. A
 * failure shows in Settings, where the person is: a toast lies under the dialog.
 */
function Appearance({
  state,
  save,
  onError,
}: Pick<Common, "state" | "save"> & { onError: (text: string) => void }) {
  const [saving, setSaving] = React.useState(false);
  return (
    <div className="setting-head">
      <label className="theme-switcher">
        Appearance
        <select
          value={state.workspace.theme}
          disabled={saving}
          onChange={async (event) => {
            const theme = ThemeSchema.parse(event.target.value);
            setSaving(true);
            onError("");
            try {
              await save({ ...state.workspace, theme });
            } catch (error) {
              onError(`Could not save appearance: ${plainError(error)}`);
            } finally {
              setSaving(false);
            }
          }}
        >
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
      <Help topic="Appearance">
        <p>
          Choose System, Light or Dark. System follows Windows while Launchpad
          is open. Your choice is saved at once, also if you close Settings with
          Cancel.
        </p>
      </Help>
    </div>
  );
}
export default function Settings({
  state,
  save,
  refresh,
  notify,
  onClose,
  wizard = false,
  onGuide,
}: Common & { onClose: () => void; wizard?: boolean; onGuide?: () => void }) {
  const [draft, setDraft] = React.useState<Workspace>(
    structuredClone(state.workspace),
  );
  const [registry, setRegistry] = React.useState(
    YAML.stringify(state.registry),
  );
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [preview, setPreview] = React.useState<Awaited<
    ReturnType<typeof window.launcher.importShortcuts>
  > | null>(null);
  const [transfer, setTransfer] = React.useState("");
  const [removing, setRemoving] = React.useState<Root | null>(null);
  const [removingKeys, setRemovingKeys] = React.useState<FolderKeys>(new Map());
  const editorId = React.useId();
  const connectedId = React.useId();
  const removingCards = removing
    ? rootCards(draft, removing.id, removingKeys)
    : [];
  function finishRemove(cards: "keep" | "remove") {
    if (removing) setDraft(removeRoot(draft, removing.id, cards, removingKeys));
    setRemoving(null);
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(false);
    }
  }
  async function addRoot() {
    const folder = await window.launcher.pick("folder");
    if (!folder) return;
    // One folder key for every path to a folder, so a second name is refused.
    const keys = new Map(
      await window.launcher.folderKeys([
        folder,
        ...draft.roots.map((r) => r.path),
      ]),
    );
    const existing = draft.roots.find(
      (r) => keys.get(r.path) === keys.get(folder),
    );
    if (existing) {
      setError(
        `${folder} is already a directory to scan, as ${existing.path}.`,
      );
      return;
    }
    setDraft({
      ...draft,
      roots: [
        ...draft.roots,
        { id: crypto.randomUUID(), path: folder, depth: 4 },
      ],
    });
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => {
      // Appearance saved at once, outside the draft: keep what it saved.
      await save({
        ...draft,
        theme: state.workspace.theme,
        setupComplete: true,
      });
      onClose();
    });
  }
  return (
    <Modal
      title={wizard ? "Welcome to Launchpad" : "Settings"}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <p className="muted">
          {wizard
            ? "Choose where your projects live. You can change these settings anytime."
            : "App files and your personal workspace data stay separate."}
        </p>
        {!wizard && <Appearance state={state} save={save} onError={setError} />}
        {wizard && onGuide && (
          <button type="button" onClick={onGuide}>
            Get a project from GitHub
          </button>
        )}
        <div className="setting-head">
          <h3>Directories to scan</h3>
          <Help topic="Directories to scan">
            <p>
              Launchpad looks inside these folders for projects and lists them
              in Discovered. Nothing goes on Launch until you add it. Looking
              does not run or change anything.
            </p>
          </Help>
        </div>
        {draft.roots.map((root, i) => (
          <div className="root-row" key={root.id}>
            <input
              aria-label="Scan root"
              value={root.path}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  roots: draft.roots.map((r) =>
                    r.id === root.id ? { ...r, path: e.target.value } : r,
                  ),
                })
              }
            />
            <label>
              Depth
              <input
                type="number"
                min="1"
                max="12"
                value={root.depth}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    roots: draft.roots.map((r) =>
                      r.id === root.id
                        ? { ...r, depth: Number(e.target.value) }
                        : r,
                    ),
                  })
                }
              />
            </label>
            {/* Once, on the first row's Depth column: it is the same for every row. */}
            {i === 0 && (
              <Help topic="Depth">
                <p>
                  How many folder levels to look down. 1 looks at each directory
                  and the folders directly inside it. Use a higher number if
                  your projects are grouped in subfolders.
                </p>
              </Help>
            )}
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  // Folder keys count a card that reaches this folder by another path.
                  const keys = new Map(
                    await window.launcher.folderKeys(rootCardPaths(draft)),
                  );
                  if (rootCards(draft, root.id, keys).length) {
                    setRemovingKeys(keys);
                    setRemoving(root);
                  } else setDraft(removeRoot(draft, root.id, "keep"));
                })
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button type="button" onClick={() => run(addRoot)}>
          Add directory
        </button>
        <Section
          title="Tools and registry connection"
          help={
            <p>
              Choose the program that opens your projects, and connect a port
              list if your team shares one. Most people can leave both as they
              are.
            </p>
          }
        >
          <div className="setting-head">
            <label htmlFor={editorId}>Editor executable</label>
            <Help topic="Editor executable">
              <p>
                The program that opens when you press Editor on a card. If
                Launchpad found VS Code, you can leave this empty.
              </p>
            </Help>
          </div>
          <div className="field-row">
            <input
              id={editorId}
              value={draft.editor}
              placeholder={state.editorDetected || "Choose an editor .exe"}
              onChange={(e) => setDraft({ ...draft, editor: e.target.value })}
            />
            <button
              type="button"
              onClick={() =>
                window.launcher
                  .pick("editor")
                  .then((p) => p && setDraft({ ...draft, editor: p }))
              }
            >
              Browse…
            </button>
          </div>
          <div className="setting-head">
            <label htmlFor={connectedId}>Connected registry</label>
            <Help topic="Connected registry">
              <p>
                A file that lists which app uses which port, usually one your
                team shares. Launchpad reads it and never changes it. Most
                people leave this empty.
              </p>
            </Help>
          </div>
          <div className="field-row">
            <input
              id={connectedId}
              value={draft.externalRegistry}
              onChange={(e) =>
                setDraft({ ...draft, externalRegistry: e.target.value })
              }
              placeholder="Choose your own YAML registry"
            />
            <button
              type="button"
              onClick={() =>
                window.launcher
                  .pick("registry")
                  .then((p) => p && setDraft({ ...draft, externalRegistry: p }))
              }
            >
              Connect…
            </button>
            <button
              type="button"
              onClick={() => setDraft({ ...draft, externalRegistry: "" })}
            >
              Disconnect
            </button>
          </div>
        </Section>
        {!wizard && (
          <>
            <Section
              title="Local registry"
              help={
                <p>
                  Your own list of which app should use which port. The Ports
                  page compares it with what is running. You can also add apps
                  on the Ports page. Save registry saves this list right away.
                  Save settings does not save it.
                </p>
              }
            >
              <textarea
                aria-label="Local registry YAML"
                className="code-input"
                rows={12}
                value={registry}
                onChange={(e) => setRegistry(e.target.value)}
              />
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    await window.launcher.registry(
                      RegistrySchema.parse(YAML.parse(registry)),
                      state.revision,
                    );
                    await refresh();
                    notify("Local registry saved.");
                  })
                }
              >
                Save registry
              </button>
            </Section>
            <Section
              title="Import PowerShell folder shortcuts"
              help={
                <p>
                  If you have a PowerShell file with functions that jump to
                  folders, Launchpad can make a card for each one. It reads the
                  file. It does not run it or change it. The cards are added
                  when you save settings.
                </p>
              }
            >
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    const source = await window.launcher.pick("shortcuts");
                    if (source)
                      setPreview(await window.launcher.importShortcuts(source));
                  })
                }
              >
                Choose functions file…
              </button>
              {preview && (
                <>
                  <p>
                    {preview.rows.length} folder shortcuts ·{" "}
                    {preview.skipped.length} skipped commands
                  </p>
                  <div className="import-list">
                    {preview.rows.map((r) => (
                      <div key={r.shellName}>
                        <strong>{r.label}</strong>
                        <small>{r.path}</small>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const labels = new Set(
                        draft.launches.map((x) => x.shellName?.toLowerCase()),
                      );
                      const additions: Launch[] = preview.rows
                        .filter((x) => !labels.has(x.shellName.toLowerCase()))
                        .map((x) => ({
                          id: crypto.randomUUID(),
                          label: x.label,
                          shellName: /^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(
                            x.shellName,
                          )
                            ? x.shellName
                            : undefined,
                          group: x.group,
                          absolutePath: x.path,
                        }));
                      setDraft({
                        ...draft,
                        launches: placeCards(draft.launches, additions),
                      });
                      setPreview(null);
                      notify(
                        `Added ${additions.length} shortcuts to the form. Save settings to apply.`,
                      );
                    }}
                  >
                    Use these shortcuts
                  </button>
                  <details>
                    <summary>Skipped commands</summary>
                    {preview.skipped.map((x) => (
                      <p key={x}>{x}</p>
                    ))}
                  </details>
                </>
              )}
            </Section>
            <Section
              title="Portable profile import / export"
              help={
                <p>
                  Export saves your directories, cards, layout and port list in
                  one file. Use it to move to another computer. Import replaces
                  what you have now, and Launchpad makes a backup first. The
                  file contains your folder paths, so share it with care.
                </p>
              }
            >
              <p className="muted">Keep personal exports private.</p>
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    if (await window.launcher.exportConfig())
                      notify("Profile exported.");
                  })
                }
              >
                Export profile…
              </button>
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    const value = await window.launcher.importConfig();
                    setTransfer(value?.summary || "");
                  })
                }
              >
                Preview import…
              </button>
              {transfer && (
                <div className="warning">
                  <p>{transfer}</p>
                  <button
                    type="button"
                    onClick={() =>
                      run(async () => {
                        if (!confirm(transfer)) return;
                        await window.launcher.applyImport();
                        await refresh(true);
                        onClose();
                      })
                    }
                  >
                    Confirm replacement
                  </button>
                </div>
              )}
            </Section>
            <Section
              title="PowerShell integration"
              help={
                <p>
                  Lets you type a card's shortcut name in PowerShell to go to
                  its folder. Launchpad writes the commands to a file. You add
                  one line to your PowerShell profile yourself, because
                  Launchpad never edits it. If you do not use PowerShell, leave
                  this off.
                </p>
              }
            >
              <label className="check">
                <input
                  type="checkbox"
                  checked={draft.shellIntegration}
                  onChange={(e) =>
                    setDraft({ ...draft, shellIntegration: e.target.checked })
                  }
                />
                Generate optional PowerShell shortcuts
              </label>
              <p className="muted">
                After saving, explicitly add this line to your own profile:
              </p>
              <code>
                . '{state.dataDir.replaceAll("'", "''")}
                \integrations\shortcuts.ps1'
              </code>
              <p className="muted">
                Existing command names are skipped. To update a loaded shortcut,
                remove its old function and reload.
              </p>
            </Section>
            <Section
              title="Startup and storage"
              help={
                <p>
                  Start with Windows opens Launchpad when you sign in. It
                  changes right away, without Save settings. If you moved the
                  Launchpad folder and it no longer starts, use Repair startup
                  target. The folder shown here holds your cards and settings.
                  Keep it when you update Launchpad.
                </p>
              }
            >
              <p data-testid="data-dir" className="path">
                {state.dataDir}
              </p>
              <p className="muted">
                Repoint scan roots here after moving projects.
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={state.startup}
                  onChange={(e) =>
                    run(async () => {
                      await window.launcher.startup(e.target.checked);
                      await refresh();
                    })
                  }
                />
                Start with Windows
              </label>
              <p className="path">Startup target: {state.startupPath}</p>
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    await window.launcher.startup(true);
                    await refresh();
                  })
                }
              >
                Repair startup target
              </button>
            </Section>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            {wizard ? "Skip for now" : "Cancel"}
          </button>
          <button className="primary" disabled={busy}>
            {wizard ? "Open my workspace" : "Save settings"}
          </button>
        </div>
      </form>
      {removing && (
        <Modal title="Remove this directory?" onClose={() => setRemoving(null)}>
          <p>
            <span className="path">{removing.path}</span> has{" "}
            {removingCards.length}{" "}
            {removingCards.length === 1 ? "card" : "cards"} on Launch.
          </p>
          <p>Folders and files on disk are not touched.</p>
          {draft.shellIntegration && removingCards.some((l) => l.shellName) && (
            <p>
              Removing the cards also removes their PowerShell jump commands.
            </p>
          )}
          <div className="modal-actions">
            <button type="button" onClick={() => setRemoving(null)}>
              Cancel
            </button>
            <button type="button" onClick={() => finishRemove("keep")}>
              Keep cards
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => finishRemove("remove")}
            >
              Remove cards too
            </button>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
