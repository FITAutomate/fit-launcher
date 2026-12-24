import { test, expect } from "vitest";
import { reloads, type Read } from "../src/renderer/port-cells";

// Each page read is a deferred promise that the test settles itself.
function harness() {
  const reads: {
    resolve: (v: string) => void;
    reject: (e: unknown) => void;
  }[] = [];
  const shown: Read<string>[] = [];
  const page = reloads(
    () =>
      new Promise<string>((resolve, reject) => reads.push({ resolve, reject })),
    (r) => shown.push(r),
  );
  return { page, reads, shown };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test("a load asked for during a read runs after it and settles only then", async () => {
  const { page, reads, shown } = harness();
  void page.load();
  let done = false;
  const second = page.load().then(() => (done = true));
  reads[0].resolve("one");
  await settle();
  expect(reads).toHaveLength(2);
  expect(done).toBe(false);
  reads[1].resolve("two");
  await second;
  expect(shown).toEqual([
    { ok: true, value: "one" },
    { ok: true, value: "two" },
  ]);
});

test("after Stop, a read that began before it is not shown and the reload is not dropped", async () => {
  const { page, reads, shown } = harness();
  void page.load(); // the timer's read, in flight while Stop runs
  page.stale(); // Stop settled
  const afterStop = page.load();
  reads[0].resolve("before");
  await settle();
  expect(shown).toEqual([]);
  expect(reads).toHaveLength(2);
  reads[1].resolve("after");
  await afterStop;
  expect(shown).toEqual([{ ok: true, value: "after" }]);
});

test("several loads during one read coalesce into one more read", async () => {
  const { page, reads, shown } = harness();
  const all = [page.load(), page.load(), page.load()];
  reads[0].resolve("one");
  await settle();
  reads[1].resolve("two");
  await Promise.all(all);
  expect(reads).toHaveLength(2);
  expect(shown).toHaveLength(2);
});

test("a failed read in the current epoch is shown as a failure", async () => {
  const { page, reads, shown } = harness();
  const load = page.load();
  const error = Error("unreadable");
  reads[0].reject(error);
  await load;
  expect(shown).toEqual([{ ok: false, error }]);
});
