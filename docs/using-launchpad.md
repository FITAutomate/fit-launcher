# How to use Launchpad

This page describes the app as the code beside it builds it. To get Launchpad and start it, see the [README](../README.md).

## The header and its icons

The header at the top of the window has two rows.

The first row holds the search of the page you are on. On Launch it also holds the board tools and + Add, with Add shortcut and Add directory.

The second row is the icon bar. On the left are Launch, Discovered, Ports and Get a project from GitHub. On the right are Keep on top, Settings and Send feedback. Point at an icon, or tab to it, to see its name.

The thin line at the bottom of the window shows the version. In a packaged copy it also shows the day the copy was built and the commit it was built from. Two copies with the same text are the same build. The properties of `FIT Launcher.exe` show the same text as the product version. [The release procedure](release.md) shows an example.

## Launch

Launch shows your cards on a board. You can pan, scroll and zoom it.

Cards are shown in their groups. Each group has a header row with its colour, its name and its number of cards. Its cards are packed under it. When all cards are in one group, there is no header. The first button of a card and the letters in its symbol have the colour of the group. The card also shows its group name.

When the board has room for one column only, the cards are short. A short card shows the symbol, the title, the folder mark and the 5 buttons. The arrow at the right of the title opens the card in place to the full card, and closes it again. The full card adds the group, the jump command, the path, Edit or Repair, and Remove. The cards below move down while it is open. A short card whose folder is missing shows Repair next to its title.

Card actions open the folder in File Explorer, in an editor, in a terminal, or open the repository page in your default browser. Edit or Repair changes the folder of a card. Remove only removes the card. The folder stays on disk.

Auto arrange fills the window with cards you can read. Scroll down to see the other rows. Fit all zooms out to show every card, and keeps the order. Reset layout asks first. Then it puts the groups and the cards back in name order, and keeps the groups, the folds and the colours. Resize the window to change the number of columns.

A card heading uses the folder name when an imported title is only its jump command. Edit the name to say what the project is for. The jump command shows apart from the title, in blue, beside the dot that shows if the folder is there.

## Sort cards

Choose A to Z or By hand on the board. A to Z is the default.

The sort applies to the cards inside each group. The groups always stay in the order you give them.

In A to Z the cards of a group are sorted by title. A card dragged into another group moves there and takes its place by title. In By hand you drag a card to change its place in its group. You can also drag it into another group, where it stays where you drop it.

## Groups

To move a group with its cards, drag it by its handle, the grip at the left of its header. Drop it before or after another group. While you drag, every group shows folded. The folds come back when you drop. With the handle focused, the Up and Down arrow keys move the group one place.

To move a card to another group, drop it among the cards of that group or on its header. A card dropped on a folded group goes to its end.

While you drag a card, "Drop here to start a new group" shows in the slim line at the top of the board, just under the header. A drop there starts "New group" as the first group, with its name ready to type over.

Rename on a header renames the group for all its cards. When the new name is the name of another group, Launchpad asks first and then joins the two groups.

The arrow on a header folds the group. A folded group still shows its name and count. Fold all folds every group, and Open all opens them again. A group with no cards left disappears.

The Group field in Edit or Add also moves a card or starts a group, from the keyboard. A name that matches another group apart from capitals puts the card in that group. A new group starts first, as from the strip at the top.

## Search

Search shows only the groups with matches. It finds matches inside folded groups too, and does not change which groups are folded. Clear the search before you rearrange cards or groups.

## Discovered

Discovered is a grid of the folders found under your scan directories, grouped by directory. You can search it. By default it shows Git repositories only. Uncheck Git repos only to see other project folders too.

A scan stops at the first repository it finds, including a worktree, and does not list the projects inside it. Ordinary folders are searched down to the depth you set. A scan runs no scripts and does not need Git.

## Ports

Ports shows the TCP ports Windows is listening on, next to the ports you expect each project to use.

The left panel has lookup, ranges and system listeners. Each range starts folded to its live and notable ports. Open it to see every port in use and a tray of all its ports. The right panel shows drift when there is some, and the assignments, with listening apps first.

Listening does not mean that the app is healthy or that it serves HTTP. While Windows is being read, or after a read fails, the page says so. It then shows the ranges and assignments of the registry without live state. An entry in a connected registry that cannot be read is left out and named, and the rest of the file still shows.

## Get a project from GitHub

New to GitHub? Press Get a project from GitHub. It is the fourth icon in the icon bar, and it is also on the empty Launch view and in the welcome screen.

The guide checks that [Git for Windows](https://git-scm.com/downloads/win) is installed. If it is not, install it and press Check again. No restart is needed. The guide checks the GitHub link you paste, and shows the full path of the new folder before it downloads. At the end the project folder is on your computer and has a card on Launch. Git is needed for this guide only. The rest of Launchpad works without it.

A public project needs no sign-in. For a private project, Sign in to GitHub opens the sign-in that comes with Git for Windows (Git Credential Manager) in your browser. Git keeps the result. Launchpad never asks for, sees or stores a password or token, and does not change your Git settings.

Launchpad never writes into a folder that already exists. Cancel removes only the unfinished folder. Nothing in the project runs: no install, no build, no scripts and no submodules.

## The window

Launchpad stays open after an action. Closing its window hides it to the tray. Click the tray icon to show it again. Quit in the tray closes Launchpad and leaves your projects running. Start with Windows is optional and off by default.

Launchpad opens again at the size and place you left it, and maximized if it was. It remembers them when you change them, also when you snap the window or move it with the keyboard. A window you did not touch keeps what was saved. If that place is on a screen that is no longer connected, it opens on the main screen. If the window is larger than the screen it opens on, it is made to fit. The size and place are kept in `window.json` in the data folder. They belong to this computer and are not part of a profile export or import.

The window can be made narrow, to about a third of a Full HD screen. Then Launchpad can sit at the side of the screen next to another program, and it still shows a group header and two cards. When the first row of the header is too narrow, the Launchpad name hides and the rocket mark stays. The board tools move behind More.

The Keep on top pin at the right of the icon bar keeps Launchpad above other windows until you press it again. In the open bar it is named On top. It is off each time Launchpad starts.

## Appearance

Use Appearance in Settings to choose System, Light or Dark. System is the first setting. It follows the app appearance of Windows, also when that changes while Launchpad is open. Light and Dark override Windows. Your choice is saved at once, also if you close Settings with Cancel. It is saved with the profile and comes back when you open Launchpad again.

## Send feedback

Use Send feedback in the icon bar to report a problem, an idea, a question or something that worked well. Choose the part of the app and how much it matters, then describe it.

Launchpad opens a filled-in issue in this repository in your browser. You check it and submit it with your own GitHub account. It holds only the fields of the form and the versions of the app and of Windows. It holds no workspace, paths or logs. A message that is too long stays open for editing, so you can shorten the summary and add the details on GitHub.

## Help in Settings

Each setting in Settings and on the welcome screen has a ? button beside its name. It opens a short explanation in place, in plain words: what the setting is for, who needs it and what happens when it changes. Reading it does not open the section, change a setting or lose edits you have not saved.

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

Move the whole folder to keep your workspace with it.

Project locations are stored as they are. Edit a scan directory in Settings to point its cards to the new place, or Repair one card. When you remove a scan directory that has cards, Launchpad asks whether to keep them as ordinary folder cards or to remove them from Launch. Folders and files on disk are never touched, and nothing changes until you save Settings. A card that reaches the folder of a scan directory by another name, such as a junction or a `subst` drive, counts as one of its cards. Add directory refuses a folder that is already a scan directory under another name, and says which one.

To keep the data in another place, start Launchpad with `"path\app\FIT Launcher.exe" --data-dir "path\my-data"`. Use a place you can write to. If Launchpad cannot write there, it says so and does not start with another profile.

When `workspace.json`, `layout.json` or `registry.yaml` cannot be read, Launchpad starts with a new one. It keeps a copy of the file it could not read in `data\backups`, and the message at the top of the window says where the copy is. When a file cannot be opened at all, Launchpad starts with a new one, leaves the file as it is and saves nothing over it while it cannot open it.

Settings can export and import the profile, with a preview and backups. An export holds the paths of your folders, so share it with care. An import replaces the profile and keeps the card IDs and the layout. It turns off Start with Windows, PowerShell integration and the connected registry. Check the scan directories of an imported profile before you scan.

## Tools and discovery

VS Code is found where its user and system installs normally put it. Choose another editor `.exe` in Settings.

Terminal opens a separate Windows PowerShell window in the folder of the card. It uses the console host set in Windows, Windows Terminal or Console Host. The window stays open until you close it, also if you quit Launchpad. A missing tool or remote shows an error on the card action. GitHub HTTPS and SSH remotes open the repository page. No account or API token is needed.

A scan goes 4 folders deep by default, and you can set up to 12. You can cancel a scan, and it stops after 50,000 folders. It skips folders of dependencies and builds, and hidden folders. It follows real paths, so a junction cannot make it loop. It reads `package.json`, `pyproject.toml`, `.csproj`, `compose.yaml` and `docker-compose.yml` for hints, and never runs them.

## Port registry

The local registry starts empty. You edit it in Ports and in Settings. [This fictional example](../resources/examples/registry.yaml) shows its format.

You can also connect an external YAML file. Launchpad only reads it and never writes to it. You can disconnect it at any time.

The `status` in the file, whether a port is listening and whether the process is checked are separate facts. A process Launchpad cannot identify stays unchecked, and assignments that conflict are shown. When the registry cannot be read, Launchpad still shows the live listeners.

## Stop

Stop is shown only for a port in the registry or in a range you set, when Launchpad knows which process holds it now. It asks you to confirm that it ends the process by force, and names every port that process holds. Then it checks again that the same process still holds the port before it ends it. System processes and Launchpad itself are protected.

Stop does not ask for administrator rights. It does not shut a service down gracefully and does not watch child processes.

## PowerShell shortcuts

Settings can preview and import plain folder functions from a `.ps1` file you choose. It reads the file without running it and does not change it. Functions that run commands stay in the original file. Missing folders can be repaired in Launch.

A PowerShell shortcut name on a card does not work in your shell on its own. Turn on PowerShell integration in Settings, save Settings, and add the line it shows to the profile of the PowerShell edition you use. Then open a new shell, or load that file in the shell you have open.

PowerShell integration writes `data/integrations/shortcuts.ps1`. Launchpad never edits your profile. A name that is already a command is skipped, with a warning. In a shell that is already open, remove an old function before you load a changed one. A new shell reads the current file.

## Try it as a new user on another PC

Copy the release ZIP to the other PC. Extract the whole `FIT Launcher` folder to a place you can write to, such as Documents. Open `app\FIT Launcher.exe`. The welcome screen makes a new, empty `data` folder. Choose folders that exist on that PC.

Do not copy the `data` folder of another copy, and do not import its profile for this test. A first start needs no registry, no shell profile and no Node. Git is needed only for the guide that gets a project from GitHub.

## Where it was tested

Test evidence is from Windows 11 x64 and the Windows checks on GitHub, not from a fresh Windows machine. See [validation](validation.md). What the preview cannot do yet is listed in the [README](../README.md#what-the-preview-cannot-do-yet).
