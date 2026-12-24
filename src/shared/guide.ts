// Results of the "Get a project from GitHub" guide. Every failure is a kind
// the renderer turns into a sentence; `details` is Git's own message with
// user names and secrets removed, shown only behind a Details control.
export type GuideFailureKind =
  | "no-git"
  | "bad-link"
  | "offline"
  | "not-found-or-private"
  | "no-helper"
  | "sign-in-cancelled"
  | "no-access"
  | "folder-exists"
  | "no-permission"
  | "disk-full"
  | "cancelled"
  | "failed";
export interface GuideFailure {
  ok: false;
  kind: GuideFailureKind;
  details?: string;
}
export type GuideGit = { ok: true; version: string } | GuideFailure;
/** `project` is the link in the form Launchpad will use. */
export type GuideCheck = { ok: true; project: string } | GuideFailure;
export type GuideSignIn = { ok: true } | GuideFailure;
/** `null` when the person closed the folder picker without choosing. */
export type GuidePlace =
  | { ok: true; target: string }
  | { ok: false; kind: "folder-exists"; target: string; sameProject: boolean }
  | GuideFailure
  | null;
export type GuideReady =
  | {
      ok: true;
      cardId: string;
      name: string;
      path: string;
      empty: boolean;
      added: boolean;
    }
  | GuideFailure;
export type GuidePage = "git-download" | "git-for-windows";
