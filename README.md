# Launchpad

Launchpad puts your project folders on one board in a Windows window. A card opens its folder in File Explorer, your editor, a PowerShell window or its GitHub page. It is for people who work in many project folders, whether or not they write code.

<img src="docs/launchpad.png" width="520" alt="Launchpad with project cards in coloured groups">

## Get it and start it

1. Open the [Releases page](https://github.com/FITAutomate/fit-launcher/releases). In the newest release, download the file whose name starts with `FIT-Launcher-` and ends with `-windows-x64.zip`. Do not take the "Source code" ZIP.
2. Extract the whole folder to a place you can write to, such as Documents. The download, the folder and the program keep the older name `FIT Launcher`.
3. Open `FIT Launcher\app\FIT Launcher.exe`.
4. Choose the folders that hold your projects, then add the projects you want to the board.

It needs Windows x64 and nothing else: no install and no administrator rights. Git is needed only to get a project from GitHub.

The preview is not signed, so Windows may warn before it starts, and a managed computer may block it. If Windows shows the window "Windows protected your PC", click "More info", then "Run anyway".

[How to use Launchpad](docs/using-launchpad.md) · [Build or contribute](#build-or-contribute)

## What the preview cannot do yet

- It runs on Windows x64 only.
- It is not signed.
- It does not close or track the windows it opens. You close them yourself.
- Stop on the Ports page ends a process by force only. It cannot shut a service down gracefully.
- Guided setup for a task is planned and not built yet.

## Build or contribute

[CONTRIBUTING](CONTRIBUTING.md) says how to build and test Launchpad and where each kind of change goes. See also the [release procedure](docs/release.md) and the [validation route](docs/validation.md). The source is under the [MIT license](LICENSE).

Launchpad is built by a software factory that turns GitHub issues into reviewed pull requests, and a person approves each one.
