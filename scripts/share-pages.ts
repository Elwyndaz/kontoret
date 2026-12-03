// Runs after `vite build`: one copy of dist/index.html per archetype (dist/dirigenten/index.html and so on) with its
// own Open Graph tags, which is what LinkedIn reads to draw the link preview. The copy is the same game from the start;
// only the preview differs. Everything else in the head, noindex included, follows along untouched.
// Run: node scripts/share-pages.ts  (Node 24 strips the types itself.)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { archetypes } from "../src/data/story.ts";

const SITE = "https://orgutveckling.se/kontoret/";
const html = readFileSync("dist/index.html", "utf8");

const escape = (value: string): string => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

// Replaces the value of one tag. A tag that is missing or doubled is a broken build, not something to skip.
function setValue(page: string, tagStart: string, value: string): string {
  const parts = page.split(tagStart);
  if (parts.length !== 2) throw new Error(`share-pages: expected one '${tagStart}' in dist/index.html, found ${parts.length - 1}`);
  return `${parts[0]}${tagStart}${escape(value)}${parts[1].slice(parts[1].indexOf('"'))}`;
}

for (const [slug, archetype] of Object.entries(archetypes)) {
  const card = `assets/og-${slug}.png`;
  if (!existsSync(`dist/${card}`)) throw new Error(`share-pages: dist/${card} is missing, run npm run og-cards`);
  const name = archetype.name.charAt(0) + archetype.name.slice(1).toLocaleLowerCase("sv-SE");
  let page = html;
  page = setValue(page, '<meta property="og:title" content="', `Jag blev ${name} på Kontoret`);
  page = setValue(page, '<meta property="og:description" content="', `${archetype.title}. Fem samtal, tre minuter. Vilken chef blir du?`);
  page = setValue(page, '<meta property="og:url" content="', `${SITE}${slug}/`);
  page = setValue(page, '<meta property="og:image" content="', `${SITE}${card}`);
  // Canonical follows og:url, so a crawler that honours it does not fold the four previews back into one.
  page = setValue(page, '<link rel="canonical" href="', `${SITE}${slug}/`);
  mkdirSync(`dist/${slug}`, { recursive: true });
  writeFileSync(`dist/${slug}/index.html`, page);
}
console.log(`share pages ok: ${Object.keys(archetypes).join(", ")}`);
