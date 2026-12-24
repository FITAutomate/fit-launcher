import { test, expect } from "vitest";
import fs from "node:fs";

// resources/icon.ico is committed output of scripts/generate-icons.mjs. It
// feeds the exe (forge packagerConfig.icon), the window and the tray.
test("the app icon holds one PNG for each Windows size", () => {
  const ico = fs.readFileSync("resources/icon.ico");
  expect(ico.readUInt16LE(0)).toBe(0);
  expect(ico.readUInt16LE(2)).toBe(1);
  const count = ico.readUInt16LE(4);
  const sizes: number[] = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + 16 * i;
    const size = ico[at] || 256;
    expect(ico[at + 1] || 256).toBe(size);
    expect(ico.readUInt16LE(at + 6)).toBe(32);
    const length = ico.readUInt32LE(at + 8);
    const png = ico.subarray(
      ico.readUInt32LE(at + 12),
      ico.readUInt32LE(at + 12) + length,
    );
    expect(png.length).toBe(length);
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    expect(png.toString("latin1", 12, 16)).toBe("IHDR");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
    sizes.push(size);
  }
  expect(sizes).toEqual([16, 24, 32, 48, 64, 128, 256]);
});
