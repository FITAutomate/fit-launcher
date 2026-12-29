import { FeedbackSchema } from "../shared/feedback";

export function feedbackIssueUrl(
  input: unknown,
  environment: { version: string; windows: string; arch: string },
): { ok: true; url: string } | { ok: false; kind: "too-long" } {
  const value = FeedbackSchema.parse(input);
  const summary = value.what.split(/\r?\n/)[0].slice(0, 70);
  const body = `**Type:** ${value.type}\n**Where were you:** ${value.where}\n**Impact:** ${value.impact}\n\n### What happened?\n${value.what}\n\n### Environment\nLaunchpad: ${environment.version}\nWindows: ${environment.windows} (${environment.arch})\n\n---\nOpened from Launchpad's feedback form. Review before submitting.`;
  const url =
    "https://github.com/FITAutomate/fit-launcher/issues/new?" +
    new URLSearchParams({ title: `[${value.type}] ${summary}`, body });
  return url.length > 7000
    ? { ok: false, kind: "too-long" }
    : { ok: true, url };
}
