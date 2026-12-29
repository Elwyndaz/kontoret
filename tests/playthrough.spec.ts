import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { applyChoice, createState, dilemmas, evaluate, openerFor, openingMail, speakers } from "../src/data/story";

// Hotspot order mirrors the specs in src/game/OfficeScene.ts.
const HOTSPOTS = ["liv", "nadja", "goran", "mira", "clock", "coffee", "posters"];
const ORDER = ["liv", "nadja", "goran", "mira", "liv"];

const hotspot = (page: Page, id: string) => page.locator(".hotspot").nth(HOTSPOTS.indexOf(id));

// The hint has pointer-events: none, so occlusion is checked geometrically against the opaque controls.
async function expectHintClearOfControls(page: Page): Promise<void> {
  const covered = await page.evaluate(() => {
    const hint = document.querySelector<HTMLElement>("#hint")!;
    const nav = document.querySelector<HTMLElement>("#hotspot-controls")!;
    const hb = hint.getBoundingClientRect();
    const nb = nav.getBoundingClientRect();
    const navShown = nav.matches(":focus-within");
    const overlaps = navShown && hb.top < nb.bottom && hb.bottom > nb.top && hb.left < nb.right && hb.right > nb.left;
    const inViewport = hb.top >= 0 && hb.bottom <= window.innerHeight && hb.left >= 0 && hb.right <= window.innerWidth;
    return overlaps || !inViewport;
  });
  expect(covered).toBe(false);
}

async function play(page: Page, picks: number[], load = true): Promise<string> {
  if (load) await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  for (let i = 0; i < ORDER.length; i += 1) {
    await hotspot(page, ORDER[i]).click();
    const choices = page.locator("#dialogue-choices button");
    await expect(choices).toHaveCount(3);
    await expect(choices.first()).toBeEnabled();
    await choices.nth(picks[i]).click();
    const next = page.locator("#dialogue-close");
    await expect(next).toBeVisible();
    await next.click();
    await page.waitForTimeout(700);
  }
  await expect(page.locator("#result")).toBeVisible();
  return (await page.locator("#result-name").textContent()) ?? "";
}

// The save link gets its address when the file exists, also on phones where the link itself stays hidden.
const pictureReady = (page: Page) => expect(page.locator("#save-image")).toHaveAttribute("href", /^blob:/);

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => { throw error; });
});

test("desktop: five dialogues reach a result and the share text lands on the clipboard", async ({ page, context, browserName }) => {
  // Only Chromium can grant clipboard-read; elsewhere a spy on writeText sees what the page copied.
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    const clipboard = navigator.clipboard;
    const write = clipboard.writeText.bind(clipboard);
    clipboard.writeText = (text: string) => { (window as unknown as { copied: string }).copied = text; return write(text); };
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await play(page, [0, 0, 0, 0, 0])).toBe("DIRIGENTEN");
  await page.locator("#share-button").click();
  await expect(page.locator("#share-button")).toHaveText("KOPIERAT");
  const clip = browserName === "chromium"
    ? await page.evaluate(() => navigator.clipboard.readText())
    : await page.evaluate(() => (window as unknown as { copied: string }).copied);
  expect(clip).toContain("Dirigenten");
  // The link goes to the archetype's own page, so the preview shows what the player got.
  expect(clip).toContain("/kontoret/dirigenten/");
});

test("restart: STÄMPLA IN IGEN starts a fresh day in the page, so it works without a connection", async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await play(page, [0, 0, 0, 0, 0])).toBe("DIRIGENTEN");
  // A reload offline landed on the browser's own error page and the game was gone (2026-12-09).
  await context.setOffline(true);
  await page.locator("#restart-button").click();
  await expect(page.locator("#result")).toBeHidden();
  await expect(page.getByRole("button", { name: "STÄMPLA IN" })).toBeFocused();
  // The scores start from zero: other answers give another archetype.
  expect(await play(page, [2, 2, 2, 2, 2], false)).toBe("MÖTESBOKAREN");
  await context.setOffline(false);
});

test("stalled tableau: the intro says the line is slow instead of loading in silence", async ({ page }) => {
  await page.clock.install();
  await page.route("**/office-tableau.webp", () => { /* never answers */ });
  await page.goto("/kontoret/", { waitUntil: "domcontentloaded" });
  await page.clock.runFor(16_000);
  await expect(page.locator("#start-button")).toHaveText("LADDAR KONTORET…");
  await expect(page.locator("#load-status")).toContainText("längre tid än vanligt");
});

test("share: a refused clipboard hands over the text instead of doing nothing", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new DOMException("denied", "NotAllowedError")) } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await play(page, [2, 2, 2, 2, 2]);
  await page.locator("#share-button").click();
  // A field in the page, not window.prompt: an app's built-in browser may drop prompts without showing them.
  const field = page.getByLabel("Kopiera texten och dela den");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(/Mötesbokaren.*\/kontoret\/motesbokaren\/$/);
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart === el.value.length)).toBe(true);
  // The link is the last line: it must not be cut below the field's edge on a narrow phone.
  await page.setViewportSize({ width: 360, height: 640 });
  expect(await field.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  // The next result starts without the old text.
  await page.locator("#restart-button").click();
  await play(page, [0, 0, 0, 0, 0], false);
  await expect(field).toBeHidden();
});

test("share on a phone: closing the share sheet is a choice, so no copy field appears", async ({ browser, baseURL, browserName }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: browserName !== "firefox", viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: () => {
      (window as unknown as { asked: boolean }).asked = true;
      return Promise.reject(new DOMException("closed", "AbortError"));
    } });
  });
  await play(page, [0, 0, 0, 0, 0]);
  await page.locator("#share-button").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { asked?: boolean }).asked)).toBe(true);
  await page.waitForTimeout(100);
  await expect(page.locator("#share-fallback")).toBeHidden();
  await context.close();
});

test("missing tableau: the intro says so and FÖRSÖK IGEN loads the game", async ({ page }) => {
  await page.route("**/office-tableau.webp", (route) => route.abort());
  await page.goto("/kontoret/");
  const start = page.locator("#start-button");
  await expect(start).toHaveText("FÖRSÖK IGEN");
  await expect(page.locator("#load-status")).toContainText("gick inte att låsa upp");
  await page.unroute("**/office-tableau.webp");
  await start.click();
  await expect(page.getByRole("button", { name: "STÄMPLA IN" })).toBeEnabled();
});

test("story on screen: a colleague out of turn does not use up a talk, and lines and result follow the answers given", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  await hotspot(page, "nadja").click();
  await expect(page.locator("#hint")).toContainText("Nadja ·");
  await expect(page.locator("#dialogue")).toBeHidden();
  const state = createState();
  // These picks swap later openers: a booked meeting, the newsletter sent as is, Göran overruled.
  for (const [i, pick] of [2, 2, 2, 0, 1].entries()) {
    const dilemma = dilemmas[i];
    await hotspot(page, dilemma.speaker).click();
    await expect(page.locator("#speaker-line")).toHaveText(openerFor(dilemma, state));
    const choice = dilemma.choices[pick];
    const button = page.locator("#dialogue-choices button").nth(pick);
    await expect(button).toContainText(choice.prompt);
    await button.click();
    applyChoice(state, choice);
    await expect(page.locator("#speaker-line")).toHaveText(choice.response);
    await page.locator("#dialogue-close").click();
    await page.waitForTimeout(700);
  }
  const { archetype, summary, axes } = evaluate(state);
  await expect(page.locator("#result-name")).toHaveText(archetype.name);
  await expect(page.locator("#result-title")).toHaveText(archetype.title);
  await expect(page.locator("#result-summary")).toHaveText(summary);
  await expect(page.locator("#result-cost")).toHaveText(archetype.cost);
  await expect(page.locator("#result-research")).toHaveText(archetype.research);
  await expect(page.locator("#result-reading")).toHaveText(archetype.reading);
  await expect(page.locator("#result-scores li")).toHaveText(axes.map(([label, line]) => label + line));
});

test("typewriter: a tap on the line or Space shows the whole text and the answers at once", async ({ page }) => {
  // The suite runs with reduced motion, which never types; this one needs the typewriter.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  // With motion on, the intro takes 320 ms to leave before the controls exist.
  await expect(page.locator("#intro")).toBeHidden();
  await page.locator('[data-hotspot="liv"]').focus();
  await page.keyboard.press("Enter");
  const line = page.locator("#speaker-line");
  const choices = page.locator("#dialogue-choices button");
  // Liv's opener is over 100 characters at 19 ms each: untouched it takes more than two seconds.
  await expect(line).not.toHaveText("");
  await expect(choices).toHaveCount(0);
  await line.click();
  await expect(choices).toHaveCount(3, { timeout: 500 });
  expect((await line.textContent())!.length).toBeGreaterThan(100);
  await expect(choices.first()).toBeEnabled();
  await choices.first().click();
  const next = page.locator("#dialogue-close");
  // The answers leave after 320 ms, then the response starts typing.
  await expect(choices).toHaveCount(0);
  await expect(line).not.toHaveText("", { timeout: 2000 });
  await expect(next).toBeHidden();
  await page.keyboard.press("Space");
  await expect(next).toBeVisible({ timeout: 500 });
  // The same Space must not also close the dialogue.
  await expect(page.locator("#dialogue")).toBeVisible();
});

test("double tap: a second tap where answer 3 was does not close the talk before the reply is read", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  await page.locator('[data-hotspot="liv"]').focus();
  await page.keyboard.press("Enter");
  const third = page.locator("#dialogue-choices button").nth(2);
  await expect(third).toBeEnabled();
  const box = (await third.boundingBox())!;
  // In the page, one task after the reply is drawn: a mouse round trip from the test is not reliably quicker than 220 ms.
  await page.evaluate(([x, y]) => new Promise<void>((done) => {
    const tap = () => (document.elementFromPoint(x, y) as HTMLElement).click();
    new MutationObserver((_, observer) => { observer.disconnect(); setTimeout(() => { tap(); done(); }, 30); })
      .observe(document.querySelector("#speaker-announcement")!, { childList: true });
    tap();
  }), [box.x + box.width - 40, box.y + box.height / 2]);
  await expect(page.locator("#dialogue-close")).toBeVisible();
  await expect(page.locator("#speaker-line")).toContainText("tänker igenom");
});

for (const canShareFiles of [true, false]) {
  test(`share on a phone: the share sheet gets the text ${canShareFiles ? "and the picture of the office" : "alone when files cannot be shared"}`, async ({ browser, baseURL, browserName }) => {
    // Firefox has no isMobile; hasTouch alone gives it the coarse pointer the share sheet path checks for.
    const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: browserName !== "firefox", viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.on("pageerror", (error) => { throw error; });
    await page.addInitScript((can) => {
      const w = window as unknown as { shared: unknown };
      Object.defineProperty(navigator, "canShare", { value: (data: ShareData) => can || !data.files });
      Object.defineProperty(navigator, "share", { value: (data: ShareData) => {
        w.shared = { text: data.text, files: (data.files ?? []).map((file) => [file.name, file.type, file.size > 1000]) };
        return Promise.resolve();
      } });
    }, canShareFiles);
    await play(page, [0, 0, 0, 0, 0]);
    await pictureReady(page);
    // The phone has the share sheet, so there is one button, not two.
    await expect(page.locator("#save-image")).toBeHidden();
    await page.locator("#share-button").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: { text: string; files: unknown[] } }).shared)).toEqual({
      text: expect.stringContaining("Dirigenten"),
      files: canShareFiles ? [["kontoret.jpg", "image/jpeg", true]] : [],
    });
    await context.close();
  });
}

test("share on a phone: a picture still being made at restart never goes out with the next result", async ({ browser, baseURL, browserName }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: browserName !== "firefox", viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const w = window as unknown as { shared: unknown; held: Array<() => void> };
    w.held = [];
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) { w.held.push(() => toBlob.apply(this, args)); };
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", { value: (data: ShareData) => {
      w.shared = { text: data.text, files: data.files?.length ?? 0 };
      return Promise.resolve();
    } });
  });
  const held = () => page.evaluate(() => (window as unknown as { held: unknown[] }).held.length);
  // The same answers both days: the same share text, so the text cannot tell the two pictures apart.
  await play(page, [0, 0, 0, 0, 0]);
  await expect.poll(held).toBe(1);
  await page.locator("#restart-button").click();
  await play(page, [0, 0, 0, 0, 0], false);
  await expect.poll(held).toBe(2);
  // Yesterday's picture finishes now, today's never does.
  await page.evaluate(() => (window as unknown as { held: Array<() => void> }).held[0]());
  await page.waitForTimeout(500);
  await page.locator("#share-button").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: unknown }).shared)).toEqual({
    text: expect.stringContaining("Dirigenten"),
    files: 0,
  });
  await context.close();
});

test("office picture: it shows this day's bubbles, and the same answers give the same picture", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // The area above each colleague's head on the 1200 px wide canvas.
  const areas = () => page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#result-card")!;
    const at: Record<string, [number, number]> = { liv: [730, 140], nadja: [975, 45], goran: [135, 130], mira: [208, 75] };
    return Object.fromEntries(Object.entries(at).map(([id, [x, y]]) => {
      const { data } = canvas.getContext("2d")!.getImageData(x, y, 70, 70);
      return [id, data.reduce((hash, value) => (hash * 31 + value) % 1_000_000_007, 7)];
    }));
  });
  expect(await play(page, [0, 0, 0, 0, 0])).toBe("DIRIGENTEN");
  await pictureReady(page);
  const first = await areas();
  await page.locator("#restart-button").click();
  // Same archetype. Mira ends the day with a light bulb instead of an envelope; the other three as before.
  expect(await play(page, [0, 0, 0, 2, 0], false)).toBe("DIRIGENTEN");
  await pictureReady(page);
  const second = await areas();
  expect(second.mira).not.toBe(first.mira);
  expect({ ...second, mira: 0 }).toEqual({ ...first, mira: 0 });
  await page.locator("#restart-button").click();
  await play(page, [0, 0, 0, 0, 0], false);
  await pictureReady(page);
  expect(await areas()).toEqual(first);
});

test("desktop: SPARA BILD downloads the picture as a 1200×627 JPEG", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: false, isMobile: false, viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await play(page, [2, 2, 2, 2, 2]);
  const save = page.getByRole("link", { name: "SPARA BILD" });
  await expect(save).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
  expect(download.suggestedFilename()).toBe("kontoret.jpg");
  const bytes = readFileSync(await download.path());
  expect(bytes.length).toBeLessThan(400_000);
  const size = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, `data:image/jpeg;base64,${bytes.toString("base64")}`);
  expect(size).toEqual([1200, 627]);
  await context.close();
});

test("office picture: when it cannot be made it steps aside and the text is still shared", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.toBlob = (done) => done(null);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.resolve() } });
    // The iPhone profile would take the share sheet otherwise.
    Object.defineProperty(navigator, "share", { value: undefined });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await play(page, [0, 0, 0, 0, 0]);
  await expect(page.locator("#result-room")).toBeHidden();
  await expect(page.locator("#save-image")).toBeHidden();
  await page.locator("#share-button").click();
  await expect(page.locator("#share-button")).toHaveText("KOPIERAT");
});

test("phone: name, title, office picture and DELA RESULTAT fit on the first screen", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await play(page, [0, 0, 0, 0, 0]);
  await pictureReady(page);
  expect(await page.locator("#result").evaluate((el) => el.scrollTop)).toBe(0);
  for (const selector of ["#result-name", "#result-title", "#result-room", "#share-button"]) {
    await expect(page.locator(selector)).toBeInViewport({ ratio: 1 });
  }
});

test("second day: the result opens at the top again, with the name and the picture in view", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 660 });
  await play(page, [0, 0, 0, 0, 0]);
  // STÄMPLA IN IGEN is at the bottom, so the click scrolls the result there.
  await page.locator("#restart-button").click();
  await play(page, [2, 2, 2, 2, 2], false);
  await expect(page.locator("#result-name")).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#result-room")).toBeInViewport({ ratio: 1 });
});

test("office picture: blocked web fonts change its lettering, not whether it exists", async ({ page }) => {
  await page.route(/\.woff2?$/, (route) => route.abort());
  await play(page, [0, 0, 0, 0, 0]);
  await pictureReady(page);
  await expect(page.locator("#result-room")).toBeVisible();
});

test("share pages: each archetype has its own address, preview tags and card, and is still the game", async ({ page }) => {
  const names = { dirigenten: "Dirigenten", diplomaten: "Diplomaten", kaptenen: "Kaptenen", motesbokaren: "Mötesbokaren" };
  for (const [slug, name] of Object.entries(names)) {
    // vite preview answers an unknown path with the main index.html, so the tags below are what proves the copy exists.
    await page.goto(`/kontoret/${slug}/`);
    const og = (property: string) => page.locator(`meta[property="og:${property}"]`).getAttribute("content");
    expect(await og("url")).toBe(`https://orgutveckling.se/kontoret/${slug}/`);
    expect(await og("title")).toBe(`Jag blev ${name} på Kontoret`);
    expect(await og("description")).toContain("Vilken chef blir du?");
    expect(await og("image")).toBe(`https://orgutveckling.se/kontoret/assets/og-${slug}.png`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    const size = await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }, `/kontoret/assets/og-${slug}.png`);
    expect(size).toEqual([1200, 627]);
    await expect(page.getByRole("button", { name: "STÄMPLA IN" })).toBeEnabled();
  }
});

test("tooltip: the coffee machine's label stays inside the right edge", async ({ page, isMobile }) => {
  test.skip(isMobile, "no hover on a phone");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  await hotspot(page, "coffee").hover();
  const tooltip = page.locator("#tooltip");
  await expect(tooltip).toHaveText("Titta på kaffemaskinen");
  const box = (await tooltip.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(1280);
});

test("phone portrait: a drag pans without opening a dialogue, then a tap still works", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  const world = page.locator(".world");
  const before = await world.evaluate((el) => el.style.transform);
  const box = (await hotspot(page, "liv").boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 80, cy, { steps: 6 });
  await page.mouse.up();
  expect(await world.evaluate((el) => el.style.transform)).not.toBe(before);
  await expect(page.locator("#dialogue")).toBeHidden();
  await hotspot(page, "liv").click();
  await expect(page.locator("#dialogue-choices button")).toHaveCount(3);
});

test("phone portrait keyboard: hint and toast stay clear of the wrapped hotspot controls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  const nav = page.locator("#hotspot-controls");
  const hint = page.locator("#hint");
  // Pin the scenario: in portrait the controls wrap to several rows.
  expect((await nav.boundingBox())!.height).toBeGreaterThan(100);
  await page.locator('[data-hotspot="clock"]').focus();
  await expect(nav).toHaveCSS("opacity", "1");
  await expect(hint).toHaveText("Titta på klockan");
  await expect(hint).toHaveClass(/is-visible/);
  await expectHintClearOfControls(page);
  await page.keyboard.press("Enter");
  await expect(hint).toContainText("Klockan");
  await expectHintClearOfControls(page);
});

test("phone portrait: after looking at something the camera returns to the guided colleague", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  await page.locator('[data-hotspot="posters"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#hint")).toContainText("Affischerna");
  // The look-at zoom ends after 3,4 s.
  await page.waitForTimeout(3800);
  const ring = (await page.locator(".ring--guide").boundingBox())!;
  expect(ring.x).toBeGreaterThanOrEqual(0);
  expect(ring.x + ring.width).toBeLessThanOrEqual(390);
});

test("touch targets: answer buttons are at least 44 px high on phone and short landscape", async ({ page }) => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/kontoret/");
    await page.getByRole("button", { name: "STÄMPLA IN" }).click();
    await page.waitForTimeout(400);
    await page.locator('[data-hotspot="liv"]').focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#dialogue-choices button")).toHaveCount(3);
    const heights = await page.locator("#dialogue-choices button").evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().height));
    for (const height of heights) expect(height).toBeGreaterThanOrEqual(44);
  }
});

test("short phone: a long line scrolls inside the dialogue box, so answer 3 and Fortsätt stay reachable", async ({ page }) => {
  // 360×560 is a 360×640 phone with browser chrome. The box used to grow past its max-height with nothing to scroll.
  await page.setViewportSize({ width: 360, height: 560 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  const insideBox = (selector: string) => page.evaluate((selector) => {
    const body = document.querySelector(".dialogue__body")!;
    body.scrollTop = body.scrollHeight;
    const box = document.querySelector("#dialogue")!.getBoundingClientRect();
    const el = document.querySelector(selector)!.getBoundingClientRect();
    return el.bottom <= box.bottom && box.bottom <= window.innerHeight;
  }, selector);
  for (const who of ["liv", "nadja"]) {
    await page.locator(`[data-hotspot="${who}"]`).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#dialogue-choices button").last()).toBeEnabled();
    expect(await insideBox("#dialogue-choices button:last-child")).toBe(true);
    await page.locator("#dialogue-choices button").last().click();
    await expect(page.locator("#dialogue-close")).toBeVisible();
    expect(await insideBox("#dialogue-close")).toBe(true);
    await page.locator("#dialogue-close").click();
    await page.waitForTimeout(400);
  }
});

test("keyboard: hotspot controls drive the whole loop", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  for (const who of ORDER) {
    await page.locator(`[data-hotspot="${who}"]`).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#dialogue-choices button")).toHaveCount(3);
    await expect(page.locator("#dialogue-choices button").first()).toBeEnabled();
    await page.keyboard.press("3");
    await expect(page.locator("#dialogue-close")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
  }
  await expect(page.locator("#result-name")).toHaveText("MÖTESBOKAREN");
  // Focus moves to the result heading instead of falling back to <body> when the hotspot controls hide.
  await expect(page.locator("#result-name")).toBeFocused();
});

test("slow line: the next speaker's portrait loads during the current talk, so no talk opens on an empty frame", async ({ page }) => {
  const fetched: string[] = [];
  page.on("request", (request) => { const m = /portrait-(\w+)\.webp/.exec(request.url()); if (m) fetched.push(m[1]); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  // Göran opens talk 3 and Mira talk 4: each must already be on its way while the talk before it is open.
  for (const [who, next] of [["liv", "nadja"], ["nadja", "goran"], ["goran", "mira"]]) {
    await page.locator(`[data-hotspot="${who}"]`).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => fetched).toContain(next);
    await expect(page.locator("#dialogue-choices button").first()).toBeEnabled();
    await page.keyboard.press("1");
    await expect(page.locator("#dialogue-close")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
  }
});

test("keyboard: a browser shortcut like Ctrl+1 and a held Enter never pick an answer", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  await page.locator('[data-hotspot="liv"]').focus();
  // Enter goes down once and stays down: every later "down" is an auto-repeat.
  await page.keyboard.down("Enter");
  const choices = page.locator("#dialogue-choices button");
  await expect(choices.first()).toBeFocused();
  await page.keyboard.down("Enter");
  await page.waitForTimeout(300);
  await expect(choices).toHaveCount(3);
  await page.keyboard.up("Enter");
  for (const modifier of ["Control", "Meta", "Alt"]) await page.keyboard.press(`${modifier}+1`);
  await page.waitForTimeout(300);
  await expect(choices).toHaveCount(3);
  // A fresh press still picks.
  await page.keyboard.press("Enter");
  await expect(page.locator("#dialogue-close")).toBeVisible();
});

test("keyboard: Space picks the focused answer and then continues", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  await page.locator('[data-hotspot="liv"]').focus();
  await page.keyboard.press("Enter");
  const first = page.locator("#dialogue-choices button").first();
  await expect(first).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.locator("#dialogue-close")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.locator("#dialogue")).toBeHidden();
});

test("laptop window: all three answers show without scrolling the dialogue box", async ({ page }) => {
  // 1536×730 is a 1920×1080 laptop at 125 % scaling with browser chrome: answer 3 sat below the box's edge.
  await page.setViewportSize({ width: 1536, height: 730 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  await page.locator('[data-hotspot="liv"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#dialogue-choices button").last()).toBeEnabled();
  expect(await page.locator(".dialogue__body").evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
});

test("400 % zoom: the sound button does not cover the keyboard bar", async ({ page }) => {
  await page.setViewportSize({ width: 422, height: 195 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  const mira = page.locator('[data-hotspot="mira"]');
  await mira.focus();
  await page.waitForTimeout(200);
  // The corner of the button that sits under LJUD AV.
  expect(await mira.evaluate((el) => {
    const own = el.getBoundingClientRect();
    const sound = document.querySelector("#sound-toggle")!.getBoundingClientRect();
    const x = (Math.max(own.left, sound.left) + Math.min(own.right, sound.right)) / 2;
    const y = (Math.max(own.top, sound.top) + Math.min(own.bottom, sound.bottom)) / 2;
    return document.elementFromPoint(x, y) === el;
  })).toBe(true);
});

test("short viewports: the result screen scrolls so share, restart and the course link stay reachable", async ({ page, isMobile }) => {
  for (const viewport of [{ width: 844, height: 390 }, { width: 390, height: 700 }]) {
    await page.setViewportSize(viewport);
    await play(page, [0, 0, 0, 0, 0]);
    const result = page.locator("#result");
    // The panel is taller than the overlay on these viewports, so the overlay itself has to scroll.
    expect(await result.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    expect(await result.evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
    // Mobile WebKit has no mouse wheel in Playwright; there the overflow check above is the proof a finger can scroll.
    if (isMobile) await result.evaluate((el) => el.scrollBy(0, 800));
    else {
      await page.mouse.move(viewport.width / 2, viewport.height / 2);
      await page.mouse.wheel(0, 800);
    }
    await expect.poll(() => result.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    // Scrolled to the bottom, the shade must still cover the whole viewport, or the panel renders over the unshaded game world.
    await result.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const shadeBox = (await page.locator("#result .intro__shade").boundingBox())!;
    expect(shadeBox.y).toBeLessThanOrEqual(0);
    expect(shadeBox.y + shadeBox.height).toBeGreaterThanOrEqual(viewport.height);
    for (const selector of ["#share-button", "#restart-button", "#result .intro__credit a"]) {
      const element = page.locator(selector);
      await element.scrollIntoViewIfNeeded();
      const box = (await element.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    }
  }
});

test("sound: the button works on the result too, where it sat under the overlay and the loop could not be turned off", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await play(page, [0, 0, 0, 0, 0]);
  const toggle = page.locator("#sound-toggle");
  await toggle.click({ timeout: 3000 });
  await expect(toggle).toHaveText("LJUD PÅ");
  await toggle.click({ timeout: 3000 });
  await expect(toggle).toHaveText("LJUD AV");
});

test("sound: it can be muted in the middle of a talk, by pointer and by keyboard", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  const toggle = page.locator("#sound-toggle");
  await toggle.click();
  await page.locator('[data-hotspot="liv"]').focus();
  await page.keyboard.press("Enter");
  const choices = page.locator("#dialogue-choices button");
  await expect(choices.first()).toBeFocused();
  await toggle.click({ timeout: 3000 });
  await expect(toggle).toHaveText("LJUD AV");
  // Safari's Tab skips buttons unless the user turns that on, so the round trip is checked in the other two.
  if (browserName !== "webkit") {
    await choices.last().focus();
    await page.keyboard.press("Tab");
    await expect(toggle).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveText("LJUD PÅ");
    await page.keyboard.press("Tab");
    await expect(choices.first()).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(toggle).toBeFocused();
  }
  // The number keys still answer from there.
  await page.keyboard.press("2");
  await expect(page.locator("#dialogue-close")).toBeFocused();
});

test("sound: the office goes quiet when the page is hidden and comes back only if the sound is on", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { calls: string[] };
    w.calls = [];
    HTMLMediaElement.prototype.play = function () { if (this.loop) w.calls.push("play"); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () { if (this.loop) w.calls.push("pause"); };
  });
  await page.goto("/kontoret/");
  const setHidden = (hidden: boolean) => page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    return (window as unknown as { calls: string[] }).calls.splice(0);
  }, hidden);
  await setHidden(true);
  expect(await setHidden(false)).not.toContain("play");
  await page.locator("#sound-toggle").click();
  expect(await setHidden(true)).toEqual(["play", "pause"]);
  expect(await setHidden(false)).toEqual(["play"]);
});

test("load: no console errors or warnings under the production CSP, no muted audio download, and the sound button's name contains its visible text", async ({ page, browserName }) => {
  const messages: string[] = [];
  page.on("console", (message) => { if (["error", "warning"].includes(message.type())) messages.push(message.text().slice(0, 160)); });
  const audio: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith(".mp3")) audio.push(request.url()); });
  await page.goto("/kontoret/");
  await expect(page.getByRole("button", { name: "STÄMPLA IN" })).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  // Chrome reports unused preloads after about three seconds.
  await page.waitForTimeout(3500);
  expect(messages).toEqual([]);
  // Sound is off by default, so the ambience loop must not be fetched before the player turns it on.
  expect(audio).toEqual([]);
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await expect(page.locator("#intro")).toBeHidden();
  const toggle = page.locator("#sound-toggle");
  for (let i = 0; i < 2; i += 1) {
    const visible = (await toggle.innerText()).toLowerCase();
    expect((await toggle.getAttribute("aria-label"))!.toLowerCase()).toContain(visible);
    await toggle.click();
  }
  // Turning the sound on is what fetches the loop. WebKit on Windows loads media outside Playwright's request events.
  if (browserName !== "webkit") await expect.poll(() => audio.length).toBeGreaterThan(0);
});

test("keyboard: colleague buttons are named like the scene hotspot labels", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  const colleagues: Record<string, string> = { liv: "Liv", nadja: "Nadja", goran: "Göran", mira: "Mira" };
  for (const [id, name] of Object.entries(colleagues)) {
    await expect(page.locator(`[data-hotspot="${id}"]`)).toHaveText(`Prata med ${name}`);
  }
});

test("touch: every :hover rule sits under (hover: hover), so a tap never leaves a button lit", async ({ page }) => {
  await page.goto("/kontoret/");
  const loose = await page.evaluate(() => {
    const out: string[] = [];
    const walk = (rules: CSSRuleList, guarded: boolean) => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSMediaRule) walk(rule.cssRules, guarded || rule.conditionText.includes("hover: hover"));
        else if (rule instanceof CSSStyleRule && rule.selectorText.includes(":hover") && !guarded) out.push(rule.selectorText);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules, false);
    return out;
  });
  expect(loose).toEqual([]);
});

for (const gone of ["js|css", "css"]) {
  test(`deploy: yesterday's cached index.html whose hashed ${gone} is gone offers a reload instead of loading forever`, async ({ page }) => {
    await page.route("**/kontoret/", async (route) => {
      const response = await route.fetch();
      const html = (await response.text()).replace(new RegExp(`index-[\\w-]+\\.(${gone})"`, "g"), 'index-YESTRDAY.$1"');
      await route.fulfill({ response, body: html });
    });
    // Pages answers with its HTML 404 page and nosniff; vite preview would fall back to index.html with a 200.
    await page.route("**/index-YESTRDAY.*", (route) => route.fulfill({ status: 404, contentType: "text/html", headers: { "x-content-type-options": "nosniff" }, body: "<!doctype html><title>404</title>" }));
    await page.goto("/kontoret/");
    const start = page.locator("#start-button");
    await expect(start).toHaveText("LADDA OM");
    await page.waitForTimeout(500);
    await expect(start).toHaveText("LADDA OM");
    await page.unroute("**/kontoret/");
    await start.click();
    await expect(page.getByRole("button", { name: "STÄMPLA IN" })).toBeEnabled();
  });
}

test("slow stylesheet: no false stale deploy, and the room still fills the screen", async ({ page }) => {
  // WebKit runs deferred and module scripts before a slow stylesheet applies: the old stale.js check offered LADDA OM,
  // and the camera measured an unstyled 18 px root and drew the room at 2 % of its size.
  await page.route("**/kontoret/assets/*.css", async (route) => { await new Promise((done) => setTimeout(done, 400)); await route.continue(); });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  await page.waitForTimeout(400);
  const { zoom, want } = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>("#game-root")!;
    const w = root.clientWidth;
    const h = root.clientHeight;
    const portrait = w / h < 1672 / 941 - 0.04;
    return { zoom: Number(/scale\(([\d.e-]+)\)/.exec(document.querySelector<HTMLElement>(".world")!.style.transform)![1]), want: portrait ? h / 941 : Math.min(w / 1672, h / 941) };
  });
  expect(zoom).toBeCloseTo(want, 2);
});

// Left to right in public/assets/reactions-2.svg, 80 px apart.
const SPRITE = ["doc", "bulb", "calendar", "hourglass", "question", "heart", "speech", "headphones", "envelope", "dots", "check", "zzz"];

// The last three are phones with the browser's own bars: LJUD AV and KONTORET covered bubbles there (2026-12-29).
for (const [width, height] of [[1440, 900], [390, 844], [844, 390], [360, 640], [320, 568], [667, 320]]) {
  test(`reactions at ${width}x${height}: each answer leaves a bubble by the colleague's head until the day restarts`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/kontoret/");
    await page.getByRole("button", { name: "STÄMPLA IN" }).click();
    await page.waitForTimeout(400);
    const visible = page.locator(".reaction.is-visible");
    const expectIcon = async (speaker: string, reaction: string) => {
      const bubble = page.locator(`.reaction--${speaker}`);
      await expect(bubble).toBeVisible();
      await expect(bubble).toHaveCSS("background-position", `${-80 * SPRITE.indexOf(reaction)}px 0px`);
    };
    // A colleague out of turn answers with an aside, not a bubble.
    await page.locator('[data-hotspot="nadja"]').focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#hint")).toContainText("Nadja ·");
    await expect(visible).toHaveCount(0);
    // Close the keyboard bar: open, it covers Liv at 320 px, and a tapping player never has it open.
    await page.locator('[data-hotspot="nadja"]').blur();
    const latest = new Map<string, string>();
    for (const [i, pick] of [2, 2, 2, 2, 0].entries()) {
      const { speaker, choices } = dilemmas[i];
      await hotspot(page, speaker).click();
      const button = page.locator("#dialogue-choices button").nth(pick);
      await expect(button).toBeEnabled();
      await button.click();
      latest.set(speaker, choices[pick].reaction);
      await expectIcon(speaker, choices[pick].reaction);
      await expect(visible).toHaveCount(latest.size);
      // In the part of the room the player sees: inside the screen, above the dialogue box, clear of the top bar.
      const bubble = (await page.locator(`.reaction--${speaker}`).boundingBox())!;
      const box = (await page.locator("#dialogue").boundingBox())!;
      expect(bubble.x).toBeGreaterThanOrEqual(0);
      expect(bubble.y).toBeGreaterThanOrEqual(0);
      expect(bubble.x + bubble.width).toBeLessThanOrEqual(width);
      expect(bubble.y + bubble.height).toBeLessThanOrEqual(box.y);
      for (const control of [".topbar__label", "#sound-toggle"]) {
        // The label gives way on a very low screen; the sound button must always be there.
        if (control === ".topbar__label" && await page.locator(control).isHidden()) continue;
        await expect(page.locator(control)).toBeVisible();
        const c = (await page.locator(control).boundingBox())!;
        const overlaps = bubble.x < c.x + c.width && bubble.x + bubble.width > c.x && bubble.y < c.y + c.height && bubble.y + bubble.height > c.y;
        expect(overlaps, `${speaker}'s bubble under ${control}`).toBe(false);
      }
      await page.locator("#dialogue-close").click();
      await expect(page.locator("#dialogue")).toBeHidden();
    }
    expect(latest.size).toBe(4);
    for (const [speaker, reaction] of latest) await expectIcon(speaker, reaction);
    await page.locator("#restart-button").click();
    await expect(visible).toHaveCount(0);
  });
}

test("mail thread: a reply about each answer lands after the talk, the result lists all five, and a new day starts clean", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/kontoret/");
  const card = page.locator("#mail");
  const day = async (picks: number[]) => {
    await page.getByRole("button", { name: "STÄMPLA IN" }).click();
    await expect(card).toContainText(openingMail.text, { timeout: 2000 });
    for (const [i, pick] of picks.entries()) {
      const { speaker, choices } = dilemmas[i];
      // The card lies over the lower part of the room: a real click must still reach the colleague.
      await hotspot(page, speaker).click();
      await expect(card).toBeEmpty();
      const button = page.locator("#dialogue-choices button").nth(pick);
      await expect(button).toBeEnabled();
      await button.click();
      await expect(card).toBeEmpty();
      await page.locator("#dialogue-close").click();
      if (i === picks.length - 1) break;
      const { from, text } = choices[pick].mail;
      await expect(card.locator("b")).toHaveText(`${speakers[from]} · ${"SV: ".repeat(i + 1)}Nya chefen`);
      await expect(card.locator("p")).toHaveText(text);
    }
    await expect(page.locator("#result")).toBeVisible();
    await expect(card).toBeEmpty();
    const mails = picks.map((pick, i) => dilemmas[i].choices[pick].mail);
    await expect(page.locator("#result-mails li")).toHaveText(mails.map(({ from, text }) => `${speakers[from]} ${text}`));
    await expect(page.locator("#result-mails-count")).toContainText("5 av 15 mejl. De andra 10 ");
  };
  await day([0, 1, 2, 0, 1]);
  await page.locator("#restart-button").click();
  await day([1, 2, 0, 2, 0]);
});

test("mail thread: a talk opened before the first mail arrives is never covered by it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/kontoret/");
  await page.getByRole("button", { name: "STÄMPLA IN" }).click();
  // In the page, right when the room opens: a click from the test may take longer than the 600 ms.
  await page.evaluate(async () => {
    while (!document.querySelector<HTMLElement>("#intro")!.hidden) await new Promise((done) => setTimeout(done, 10));
    document.querySelector<HTMLButtonElement>('[data-hotspot="liv"]')!.click();
  });
  await expect(page.locator("#dialogue")).toBeVisible();
  await page.waitForTimeout(900);
  await expect(page.locator("#mail")).toBeEmpty();
});

for (const [width, height] of [[393, 852], [320, 568], [844, 390], [667, 320], [1280, 800]]) {
  test(`mail thread at ${width}x${height}: the card is on screen, clear of hint, toast, bubbles and keyboard bar, and lets a tap through`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/kontoret/");
    await page.getByRole("button", { name: "STÄMPLA IN" }).click();
    await expect(page.locator("#mail p")).toBeVisible();
    const problems = () => page.evaluate(() => {
      const rect = (el: Element) => el.getBoundingClientRect();
      const card = rect(document.querySelector("#mail")!);
      const found: string[] = [];
      // On a short screen the card steps aside while the keyboard bar is open.
      if (getComputedStyle(document.querySelector("#mail")!).opacity === "0") return window.innerHeight > 600 ? ["hidden"] : found;
      if (card.left < 0 || card.top < 0 || card.right > window.innerWidth || card.bottom > window.innerHeight) found.push("off screen");
      const others = [document.querySelector("#hint")!, ...document.querySelectorAll(".reaction.is-visible")];
      if (document.querySelector("#hotspot-controls:focus-within")) others.push(document.querySelector("#hotspot-controls")!);
      for (const el of others) {
        const box = rect(el);
        if (box.left < card.right && box.right > card.left && box.top < card.bottom && box.bottom > card.top) found.push(el.className || el.id);
      }
      return found;
    });
    await expect.poll(problems).toEqual([]);
    for (const [i, { speaker }] of dilemmas.slice(0, 4).entries()) {
      const out = page.locator(`[data-hotspot="${speaker === "nadja" ? "goran" : "nadja"}"]`);
      await out.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("#hint")).toHaveClass(/is-object/);
      await expect.poll(problems, `keyboard bar open before talk ${i + 1}`).toEqual([]);
      await out.blur();
      await expect.poll(problems, `toast before talk ${i + 1}`).toEqual([]);
      const [x, y] = await page.evaluate(() => {
        const card = document.querySelector("#mail")!.getBoundingClientRect();
        return [card.left + card.width / 2, card.top + card.height / 2];
      });
      expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.closest("#game-root") !== null, [x, y])).toBe(true);
      await hotspot(page, speaker).click();
      await expect(page.locator("#dialogue-choices button").first()).toBeEnabled();
      await page.locator("#dialogue-choices button").first().click();
      await page.locator("#dialogue-close").click();
      await expect(page.locator("#mail p")).toBeVisible();
    }
  });
}
