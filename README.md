# Launchpad

A portable Windows home for quick repository tasks. Keep Launchpad open, jump into Explorer, your editor, a terminal or GitHub from a project card, finish the task, then close that external window yourself.

## Run the preview

1. Open [Releases](https://github.com/FITAutomate/fit-launcher/releases) and download **FIT-Launcher-0.1.0-preview.7-windows-x64.zip**. GitHub's automatic “Source code” ZIP is for developers and does not contain the runnable app.
2. Extract the **whole** `FIT Launcher` folder to a writable location.
3. Open **`FIT Launcher/app/FIT Launcher.exe`**.
4. Choose directories in the welcome screen. Open **Discovered**, then add projects to **Launch**. Ordinary folders can be bookmarked with **Add shortcut**.

The app is called Launchpad; the download, the folder and the program keep their `FIT Launcher` file names.

Windows x64 only. Node, npm, an app installer and administrator installation are not required to run the ZIP. Git is needed only for the **Get a project from GitHub** guide. The preview is **unsigned**. Windows may show a reputation warning, and managed devices may block it; follow your organization's policy. Test evidence is from Windows 11 x64 and Windows CI, not a pristine Windows VM. See [validation](docs/validation.md).

## Try it as a new user on another PC

Copy the portable ZIP to the laptop and extract the whole `FIT Launcher` folder into a writable location, such as Documents. Run `app/FIT Launcher.exe`; the welcome wizard creates a new empty `data` folder. Choose directories that exist on that laptop. Do not copy the desktop installation's `data` folder or import its profile for this test.

Published release assets contain the code from their tag. To test newer work before a release, use the clean ZIP under `out/` from a tested build, rather than zipping an existing installation containing personal data. No registry, shell profile or Node installation is required for a first run, and Git only for the guide below.

## Three views

The header at the top of the window has two rows. The first holds the search of the page you are on, the board tools of Launch and **+ Add** (Add shortcut or Add directory). The second is the icon bar: Launch, Discovered, Ports and Get a project from GitHub on the left, Keep on top, Settings and Send feedback on the right. Point at the bar or tab into it to see each icon's name. The version shows in the thin line at the bottom of the window. In a packaged copy it is followed by the day the copy was built and the commit it was built from, for example `0.1.0-preview.7+2026-12-27-3b878d3`, so two copies with the same text are the same build. The properties of `FIT Launcher.exe` show the same text as the product version. The window can be made narrow, to about a third of a Full HD screen, so Launchpad can sit at the side of the screen next to another program; it still shows a group header and two cards. When the first row is too narrow, the Launchpad name hides (the rocket mark stays) and the board tools move behind **More**.

- **Launch:** your cards on a board you can pan, scroll and zoom. Cards are shown in their groups: each group has a header row with its colour, name and number of cards, and its cards are packed under it. When all cards are in one group there is no header. The first button of a card and the letters in its symbol have the group's colour; the card still shows its group name. When the board has room for one column only, the cards are short: the symbol, the title, the folder mark and the five buttons. The arrow button at the right of the title opens a card in place to the full card (group, jump command, path, Edit or Repair, Remove) and closes it again; the cards below move down while it is open. A short card whose folder is missing shows **Repair** next to its title.
  - **Sort cards:** choose **A to Z** (the default) or **By hand** on the board. The sort is for the cards inside each group only; the groups always stay in the order you give them. In A to Z the cards of a group are sorted by their title, and a card dragged into another group moves there and takes its place by title. In By hand you drag a card to reorder its group, or into another group where it stays where you drop it.
  - **Groups:** drag a group by its handle (the grip at the left of its header) to move it, with its cards, before or after another group; while you drag, every group shows folded, and the folds come back when you drop. With the handle focused, the Up and Down arrow keys move the group one place. Drop a card among the cards of another group, or on its header, to move it. A card dropped on a folded group goes to its end. While you drag a card, **Drop here to start a new group** shows in the slim line at the top of the board, directly under the header; a drop there starts "New group" as the first group, with its name ready to type over. **Rename** on a header renames the group for all its cards; renaming to the name of another group asks first and then joins the two. The arrow on a header folds the group, which still shows its name and count; **Fold all** folds every group, and **Open all** opens them again. A group with no cards left disappears. The **Group** field in Edit or Add also moves a card or starts a group, from the keyboard; a name that matches another group apart from capitals puts the card in that group, and a new group starts first, as from the strip.
  - **Search** shows only the groups with matches, including matches inside folded groups, and does not change which groups are folded. Clear search before rearranging.
  - Auto arrange fills the window with readable cards; scroll vertically to browse the remaining rows. Fit all zooms out to an overview without changing the order. **Reset layout** asks first, then puts the groups and the cards back in name order and keeps the groups, folds and colours. Resize the window to change the number of columns. Card actions open Explorer, an editor, a terminal or the repository page in your default browser. Edit/Repair changes the target; Remove only removes the shortcut.
- **Discovered:** a searchable grid grouped by scan directory, defaulting to Git repositories. Uncheck Git repos only to include other project folders. Scanning stops at the first repository root, including a worktree, and does not list its subprojects separately. Ordinary container folders are traversed up to the configured depth, without running scripts or requiring Git.
- **Ports:** live Windows TCP listeners alongside your expected assignments. The left panel has lookup, ranges and system listeners; each range starts folded to its live and notable ports, and opens to show every port in use and a tray of all its ports; the right has drift when present and assignments with listening apps first. “Listening” does not mean healthy or HTTP. While Windows is being read, or after a read fails, the page says so and shows the ranges and assignments of the registry without live state. A connected-registry entry that cannot be read is left out and named, and the rest of the file still shows.

## Get a project from GitHub

New to GitHub? Press **Get a project from GitHub** in the icon bar at the top of the window (the fourth icon), on the empty Launch view or in the welcome screen. The guide checks that [Git for Windows](https://git-scm.com/downloads/win) is installed (install it, then press Check again; no restart needed), checks the GitHub link you paste, and shows the full path of the new folder before it downloads. At the end the project folder is on your computer and has a card on Launch. Git is needed for this guide only; the rest of Launchpad works without it.

A public project needs no sign-in. For a private project, **Sign in to GitHub** opens the sign-in that comes with Git for Windows (Git Credential Manager) in your browser. Git keeps the result; Launchpad never asks for, sees or stores a password or token, and does not change your Git settings. Launchpad never writes into a folder that already exists, and Cancel removes only the unfinished folder. Nothing in the project runs: no install, build, scripts or submodules.

Card headings use the folder name when an imported title is just its jump command. Edit the Name to describe its purpose. The jump command appears separately in blue beside the availability dot.

Launchpad stays open after actions. Closing its window hides it to the tray; click the tray icon to restore it. **Quit** in the tray exits Launchpad and leaves your projects running. Start with Windows is optional and off by default.

Launchpad opens again at the size and place you left it, maximized if it was. It remembers them when you change them, also by snapping or moving the window with the keyboard; a window you did not touch keeps what was saved. If that place is on a screen that is no longer connected, it opens on the main screen; if the window is larger than the screen it opens on, it is made to fit. The size and place are kept in `window.json` in the data folder; they belong to this computer and are not part of a profile export or import. The **Keep on top** pin (**On top** in the open bar) at the right of the icon bar keeps Launchpad above other windows until you press it again; it is off each time Launchpad starts.

Use **Appearance** in Settings to choose **System**, **Light** or **Dark**. System is the initial setting and follows Windows app appearance changes while Launchpad is open. Light and Dark override Windows. Your choice is saved at once, also if you close Settings with Cancel, with the portable profile, and restored when you reopen Launchpad.

Use **Send feedback** in the icon bar to report a problem, idea, question or something that worked well. Choose the app area and impact, then describe it. Launchpad opens a pre-filled issue in this repository; review and submit it in your browser using your own GitHub account. It includes only the form fields plus app/Windows version, with no automatic workspace, paths or logs. Oversized messages remain editable so you can shorten the summary and add details on GitHub.

## Your data

```text
FIT Launcher/
  app/                    # replace this folder when updating
    FIT Launcher.exe
  data/                   # created on first run; keep this folder
    workspace.json
    layout.json
    registry.yaml
    window.json           # size and place of the window on this computer
    backups/
    logs/
    session/
```

Move the complete portable folder to retain your workspace. Project locations are explicit: edit a scan root in Settings to repoint its relative shortcuts, or Repair an individual card. Removing a root that has cards asks whether to keep them as ordinary folder bookmarks or remove them from Launch; folders and files on disk are never touched, and nothing changes until you save Settings. A card that reaches the root's folder by another name, such as a junction or a `subst` drive, counts as one of its cards. Add directory refuses a folder that is already a scan directory under another name, and says which one. For a separate data location, launch `"path\app\FIT Launcher.exe" --data-dir "path\my-data"`. Use a writable location; the app reports storage errors rather than silently switching profiles.

Settings provides versioned profile export/import with preview and backups. Exports contain personal paths: share them deliberately. Imports replace the profile, retain card IDs/layout, and disable startup, shell integration and connected registry. Review the imported roots before scanning.

## Settings help

Each setting in Settings and on the welcome screen has a **?** button beside its name. It opens a short explanation in place, in plain words: what the setting is for, who needs it and what happens when it changes. Reading it does not open the section, change a setting or lose unsaved edits.

## Tools and discovery

VS Code is detected in its normal user/system installation locations. Configure another editor `.exe` in Settings. Terminal opens an independent, visible Windows PowerShell session in the selected folder using the console host configured in Windows (Windows Terminal or Console Host). The shell stays open until you close it, even if you quit Launchpad. Missing tools or remotes produce an error on the card action. GitHub HTTPS and SSH remotes are normalized to the repository page; no account or API token is needed.

Directory scan depth defaults to 4 (editable up to 12); scans are cancellable and capped at 50,000 visited directories. Dependency/build folders and hidden subdirectories are skipped, and real paths prevent junction loops. Hints use `package.json`, `pyproject.toml`, `.csproj`, `compose.yaml` and `docker-compose.yml`. Manifests are never executed.

## Port registry

The local registry starts empty and is editable in Ports and Settings. [This fictional example](resources/examples/registry.yaml) shows the schema. An optional selected external YAML file is **read-only**; disconnect it anytime. Source `status`, listening state and process verification are separate facts. Unknown identities remain unverified, and conflicting assignments are visible. An unavailable registry does not prevent live listener inspection.

Stop is available only for a registered port or configured range, with a known current process identity. It explicitly confirms **forceful process termination** and all observed affected ports, then rechecks ownership/creation time. System and Launchpad processes are protected. There is no automatic elevation, graceful service shutdown or process-tree supervision.

## Optional PowerShell shortcuts

Settings can preview/import literal folder functions from a selected `.ps1` file. It parses the AST without executing or rewriting that source. Command wrappers stay in the original file, and missing folders can be repaired in Launch.

Saving a PowerShell shortcut name on a card does not enable it in your shell. Enable Settings → PowerShell integration, save Settings, and add the displayed setup line to the profile for the PowerShell edition you use. Then open a new shell (or load that file in the current shell).

Opting into PowerShell integration generates `data/integrations/shortcuts.ps1`. Settings shows the line you can add to your own profile. The app never edits the profile. Existing command names are skipped with a warning; remove an old generated function before reloading a changed definition in an existing session. New sessions read the current generated file.

## Build and contribute

See [CONTRIBUTING](CONTRIBUTING.md), [release procedure](docs/release.md) and [validation/demo route](docs/validation.md). The source is [MIT licensed](LICENSE).
A portable Windows home for quick repository tasks.
