Portable Windows x64 preview of Launchpad.

Launchpad puts your project folders on one board in a Windows window. A card opens its folder in File Explorer, your editor, a PowerShell window or its GitHub page.

Launchpad is the new name of FIT Launcher. The download, the folder and the program keep the older name `FIT Launcher`.

## New since preview.7

- Name and look: the app is named Launchpad. It has a rocket icon and the FIT Automate colours, in light and dark.
- Header: a header with two rows replaces the side menu, so the board gets the rest of the window. The icons in its second row open Launch, Discovered, Ports and Settings.
- Groups: Launch shows your cards in groups. Each group has a header with its colour, its name and its number of cards. Fold a group, rename it or drag it to a new place. Drag a card to move it to another group.
- Sort: choose A to Z or By hand for the cards inside each group.
- Copy path: a card has a button that copies the path of its folder.
- Get a project from GitHub: a guide takes you from a GitHub link to a card on Launch. It needs Git for Windows. A public project needs no sign-in, and nothing in the project runs.
- The window: Launchpad opens again at the size and place you left it. A pin keeps it on top of other windows. Make the window narrow to put it at the side of the screen, where it shows short cards.
- Settings: Appearance moved here. Each setting has a ? button that says what the setting is for. When you remove a scan directory, Launchpad asks whether to keep its cards.
- Discovered: a project that already has a card is left out.
- Ports: each range starts folded to its live and notable ports, and shows the state of each port. While Windows is being read, or after a read fails, the page says so and still shows your ranges.
- Messages: an error message no longer starts with a technical prefix. An action on a card whose folder is missing says "Repair this shortcut: its folder is missing."
- Your data: when a save of your cards or settings fails, Launchpad says so and saves nothing of that change. When Launchpad cannot read one of your profile files at start, it keeps a copy in `data\backups` and the message at the top of the window says where. Moving cards no longer fills `data\backups` with copies.
- The build: the line at the bottom of the window names the version, the day of the build and the commit.

## What this preview cannot do yet

- It runs on Windows x64 only.
- It is not signed. Windows may warn before it starts, and a managed computer may block it.
- It does not close or track the windows it opens. You close them yourself.
- Stop on the Ports page ends a process by force only. It cannot shut a service down gracefully.
- Guided setup for a task is planned and not built yet.

It was tested on Windows 11 x64 and in the Windows checks on GitHub, not on a fresh Windows machine.

## Get it and start it

Download `FIT-Launcher-0.1.0-preview.8-windows-x64.zip` below. Do not take the "Source code" archives. Extract the whole folder to a place you can write to, such as Documents, then open `FIT Launcher\app\FIT Launcher.exe`. It needs no install and no administrator rights.

[How to use Launchpad](https://github.com/FITAutomate/fit-launcher/blob/v0.1.0-preview.8/docs/using-launchpad.md) describes each page.

## Update from an older preview

Quit the app from its tray icon. Keep the `data` folder and replace only the `app` folder with the new one. Then open `FIT Launcher\app\FIT Launcher.exe`.

At the first start your cards stand in their groups. Inside each group they are sorted A to Z. A card that had no group is in "My projects". The places you gave the cards on the old board are not kept. Copy the `data` folder before you update if you want a way back to them.

To go back, put the old `app` folder back. The older build opens the same `data` folder. It does not keep the sort, the folds and the group colours.
