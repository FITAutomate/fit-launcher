import { test, expect } from "vitest";
import { scanCache } from "../src/main/scan-cache";

// Each scan is a deferred promise that the test settles in the order it wants.
function harness(maxAge = 5000) {
  let clock = 1000;
  const scans: {
    resolve: (v: string[]) => void;
    reject: (e: unknown) => void;
  }[] = [];
  const cache = scanCache(
    () =>
      new Promise<string[]>((resolve, reject) =>
        scans.push({ resolve, reject }),
      ),
    maxAge,
    () => clock,
  );
  return {
    cache,
    scans,
    tick: (ms: number) => (clock += ms),
  };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test("an older scan that finishes last does not replace the newer one in the cache", async () => {
  const { cache, scans } = harness();
  const a = cache.read();
  const b = cache.read(true);
  expect(scans).toHaveLength(2);
  scans[1].resolve(["after"]);
  await expect(b).resolves.toEqual(["after"]);
  scans[0].resolve(["before"]);
  await expect(a).resolves.toEqual(["before"]);
  await expect(cache.read()).resolves.toEqual(["after"]);
  expect(scans).toHaveLength(2);
});

test("after invalidate a read neither joins nor returns a scan that began before it", async () => {
  const { cache, scans } = harness();
  const waiting = cache.read();
  cache.invalidate();
  const after = cache.read();
  expect(scans).toHaveLength(2);
  scans[0].resolve(["before"]);
  await settle();
  scans[1].resolve(["after"]);
  await expect(waiting).resolves.toEqual(["after"]);
  await expect(after).resolves.toEqual(["after"]);
  await expect(cache.read()).resolves.toEqual(["after"]);
  expect(scans).toHaveLength(2);
});

test("a scan that began before invalidate and finishes alone is not cached", async () => {
  const { cache, scans } = harness();
  void cache.read();
  cache.invalidate();
  scans[0].resolve(["before"]);
  await settle();
  const next = cache.read();
  expect(scans).toHaveLength(2);
  scans[1].resolve(["after"]);
  await expect(next).resolves.toEqual(["after"]);
});

test("an older scan that ends first does not clear the newer scan in flight", async () => {
  // maxAge 0: the cache never answers, so a read joins the scan in flight.
  const { cache, scans } = harness(0);
  void cache.read();
  const b = cache.read(true);
  scans[0].resolve(["first"]);
  await settle();
  const joined = cache.read();
  expect(scans).toHaveLength(2);
  scans[1].resolve(["second"]);
  await expect(b).resolves.toEqual(["second"]);
  await expect(joined).resolves.toEqual(["second"]);
});

test("after invalidate, cached reads share one new scan", async () => {
  const { cache, scans } = harness();
  void cache.read();
  const b = cache.read(true);
  scans[0].resolve(["first"]);
  await settle();
  cache.invalidate();
  // Both scans began before invalidate, so a read starts a new one.
  const c = cache.read();
  const d = cache.read();
  expect(scans).toHaveLength(3);
  scans[1].resolve(["second"]);
  scans[2].resolve(["third"]);
  await expect(b).resolves.toEqual(["second"]);
  await expect(c).resolves.toEqual(["third"]);
  await expect(d).resolves.toEqual(["third"]);
});

test("the cache answers within its age and scans again after invalidate", async () => {
  const { cache, scans, tick } = harness();
  const a = cache.read();
  scans[0].resolve(["one"]);
  await a;
  tick(4999);
  await expect(cache.read()).resolves.toEqual(["one"]);
  expect(scans).toHaveLength(1);
  cache.invalidate();
  const b = cache.read();
  expect(scans).toHaveLength(2);
  scans[1].resolve(["two"]);
  await expect(b).resolves.toEqual(["two"]);
  tick(5000);
  void cache.read();
  expect(scans).toHaveLength(3);
});

test("a fresh read scans even when the cache is valid", async () => {
  const { cache, scans } = harness();
  const a = cache.read();
  scans[0].resolve(["one"]);
  await a;
  const fresh = cache.read(true);
  expect(scans).toHaveLength(2);
  scans[1].resolve(["two"]);
  await expect(fresh).resolves.toEqual(["two"]);
});

test("a failed scan rejects its reader unless an invalidate came during it", async () => {
  const { cache, scans } = harness();
  const a = cache.read();
  scans[0].reject(Error("slow"));
  await expect(a).rejects.toThrow("slow");
  const b = cache.read();
  expect(scans).toHaveLength(2);
  cache.invalidate();
  scans[1].reject(Error("stale"));
  await settle();
  expect(scans).toHaveLength(3);
  scans[2].resolve(["after"]);
  await expect(b).resolves.toEqual(["after"]);
});
