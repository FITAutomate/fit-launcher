// Regenerates resources/icon.ico from resources/identity/app-icon.svg.
// Run by hand when the SVG changes, after `npx playwright install chromium`:
//   node scripts/generate-icons.mjs
// Chromium renders the SVG at each exact size; the ICO holds the PNGs as they are.
import fs from "node:fs/promises";
import { chromium } from "@playwright/test";

const sizes = [16, 24, 32, 48, 64, 128, 256];
const svg = await fs.readFile("resources/identity/app-icon.svg");
const src = "data:image/svg+xml;base64," + svg.toString("base64");
const browser = await chromium.launch();
const pngs = [];
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const size of sizes) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}img{display:block}</style>` +
        `<img src="${src}" width="${size}" height="${size}">`,
    );
    await page.locator("img").evaluate((img) => img.decode());
    pngs.push(
      await page.screenshot({
        omitBackground: true,
        clip: { x: 0, y: 0, width: size, height: size },
      }),
    );
  }
} finally {
  await browser.close();
}
// ICONDIR, one 16-byte ICONDIRENTRY per image, then the PNG payloads.
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  header[at] = size % 256; // 0 means 256
  header[at + 1] = size % 256;
  header.writeUInt16LE(1, at + 4);
  header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(pngs[i].length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += pngs[i].length;
});
await fs.writeFile("resources/icon.ico", Buffer.concat([header, ...pngs]));
console.log("resources/icon.ico: " + sizes.join(", "));
