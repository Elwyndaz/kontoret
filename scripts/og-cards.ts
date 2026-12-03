// Draws one 1200×627 link-preview card per archetype into public/assets/og-<slug>.png: the approved tableau, the
// intro's shade and text set in the game's own typeface. Nothing is generated or composited from other images, so the
// image rule in CONTEXT.md holds. The PNGs are committed; rerun after changing an archetype's name or title.
// Run: npm run og-cards
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { archetypes } from "../src/data/story.ts";

// Inlined as data: URIs, so the page needs no server and no file: origin.
const data = (path: string, type: string): string => `data:${type};base64,${readFileSync(path).toString("base64")}`;
const font = (weight: number): string =>
  `@font-face { font-family: "Pixelify Sans"; font-weight: ${weight}; src: url("${data(`node_modules/@fontsource/pixelify-sans/files/pixelify-sans-latin-${weight}-normal.woff2`, "font/woff2")}"); }`;

const card = (name: string, title: string): string => `<!doctype html><html lang="sv"><meta charset="utf-8"><style>
${font(400)}
${font(600)}
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 627px; overflow: hidden; background: #111522 url("${data("public/assets/office-tableau.webp", "image/webp")}") center / cover; font-family: "Pixelify Sans"; font-variant-ligatures: none; }
.shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgb(10 13 22 / 97%) 0 40%, rgb(10 13 22 / 82%) 62%, rgb(10 13 22 / 12%) 100%); }
.text { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; padding: 0 64px; }
.stamp { color: #f2b94b; font-size: 26px; letter-spacing: 0.15em; }
h1 { margin-top: 10px; color: #f2e7c7; font-size: 104px; font-weight: 600; line-height: 0.9; letter-spacing: -0.04em; text-shadow: 6px 6px 0 #253448, 10px 10px 0 rgb(0 0 0 / 28%); }
.title { margin-top: 26px; max-width: 640px; color: #f2b94b; font-size: 30px; line-height: 1.2; letter-spacing: 0.1em; text-transform: uppercase; }
.ask { margin-top: 44px; color: #f2e7c7; font-size: 34px; }
.ask b { color: #69d2c7; font-weight: 400; }
</style><div class="shade"></div><div class="text">
<p class="stamp">KONTORET · FÖRSTA DAGEN SOM CHEF</p>
<h1>${name}</h1>
<p class="title">${title}</p>
<p class="ask">Vilken chef blir du? <b>→</b></p>
</div></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 627 }, deviceScaleFactor: 1 });
for (const [slug, archetype] of Object.entries(archetypes)) {
  await page.setContent(card(archetype.name, archetype.title));
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(() => document.querySelector("h1")!.scrollWidth > document.querySelector("h1")!.clientWidth);
  if (overflow) throw new Error(`og-cards: ${archetype.name} does not fit the card`);
  await page.screenshot({ path: `public/assets/og-${slug}.png` });
  console.log(`public/assets/og-${slug}.png`);
}
await browser.close();
