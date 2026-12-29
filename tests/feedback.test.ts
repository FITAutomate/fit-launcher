import { test, expect } from "vitest";
import { feedbackIssueUrl } from "../src/main/feedback";
import { feedbackError, feedbackErrors } from "../src/renderer/Feedback";

const environment = {
  version: "0.1.0-preview.3",
  windows: "10.0.26300",
  arch: "x64",
};
const urlOf = (input: unknown) => {
  const issue = feedbackIssueUrl(input, environment);
  if (!issue.ok) throw Error(issue.kind);
  return new URL(issue.url);
};
const feedback = {
  type: "Problem",
  where: "Ports",
  impact: "can continue",
  what: "Refresh stalled & the list did not update.\nExpected a fresh snapshot.",
};
test("feedback opens this repository with encoded typed fields and limited environment data", () => {
  const url = urlOf(feedback);
  expect(url.origin + url.pathname).toBe(
    "https://github.com/FITAutomate/fit-launcher/issues/new",
  );
  expect(url.searchParams.get("title")).toBe(
    "[Problem] Refresh stalled & the list did not update.",
  );
  expect(url.searchParams.get("body")).toContain("**Where were you:** Ports");
  expect(url.searchParams.get("body")).toContain(feedback.what);
  expect(url.searchParams.get("body")).toContain("Launchpad: 0.1.0-preview.3");
  expect(url.searchParams.get("body")).toContain("Windows: 10.0.26300 (x64)");
  expect([...url.searchParams.keys()]).toEqual(["title", "body"]);
});
test("invalid fields, empty text and extra machine data are rejected", () => {
  for (const input of [
    { ...feedback, type: "Execute" },
    { ...feedback, where: "private path" },
    { ...feedback, what: "  " },
    { ...feedback, logs: "private log contents" },
  ])
    expect(() => feedbackIssueUrl(input, environment)).toThrow();
});
test("long and Unicode feedback cannot create an oversized URL or silently lose text", () => {
  expect(
    feedbackIssueUrl({ ...feedback, what: "界".repeat(6000) }, environment),
  ).toEqual({ ok: false, kind: "too-long" });
  const input = { ...feedback, what: "A".repeat(6000) };
  const url = urlOf(input);
  expect(url.href.length).toBeLessThanOrEqual(7000);
  expect(url.searchParams.get("body")).toContain(input.what);
});
test("the form picks its sentence by the case it gets back, never by the words of an error", async () => {
  const tooLong =
    "Feedback is too long for a GitHub link. Use a shorter summary; you can add more details on GitHub before submitting.";
  const browser =
    "Could not open your browser. Your feedback is still here; please try again.";
  const long = feedbackIssueUrl(
    { ...feedback, what: "界".repeat(6000) },
    environment,
  );
  expect(await feedbackError(async () => long)).toBe(tooLong);
  expect(
    await feedbackError(async () => ({ ok: false, kind: "too-long" })),
  ).toBe(feedbackErrors["too-long"]);
  expect(await feedbackError(async () => ({ ok: true }))).toBe("");
  for (const rejection of [
    "Feedback is too long for a GitHub link.",
    Error("Feedback is too long for a GitHub link."),
    Error("Could not open the default browser."),
  ])
    expect(await feedbackError(() => Promise.reject(rejection))).toBe(browser);
});
