# Context

## Product intent

`Kontoret` is a short Swedish point-and-click leadership game for a broad LinkedIn audience. The tone is workplace recognition, dry absurdity, and punch-up humour. The eventual game will use credible organisational psychology, but this first release intentionally validates only the interaction and visual language.

## Current game loop

- Intro with one button. No avatar, no name: the player is first person and never shown.
- One richly illustrated office as a living tableau. Drag to pan where the viewport crops it.
- Four colleagues baked into the image. Five dilemmas in fixed order (Liv, Nadja, Göran, Mira, Liv), each with three answers scored on tydlighet, trygghet and delaktighet. Earlier answers change later openers.
- Each answer leaves a small pixel bubble with an icon by that colleague's head (since 2026-12-29). It pops in with the reply and stays until STÄMPLA IN IGEN; Liv's second answer replaces her first. All bubbles look the same: they illustrate the reply, never a verdict. Sprite `public/assets/reactions-2.svg`, icon per answer in `story.ts` (`reaction`), mapping in `STORY.md`.
- The office's mail thread about the new boss reaches the player "by mistake" (built 2026-12-29): one card about 0,6 s after the room opens, then a dry reply about the answer just given after talks 1 to 4. The card (`#mail`) goes when the next talk opens and never takes a tap. The result lists the day's five replies and says how many of the 15 are left. Text per answer in `story.ts` (`mail`), rules and table in `STORY.md`.
- Result screen with one of four archetypes (Dirigenten, Diplomaten, Kaptenen, Mötesbokaren), a picture of the office as the player left it, one plain sentence per axis (no bars: five choices are not a measurement, and the screen says so), a closing line that reflects what actually happened, one sourced research sentence and one reading pointer. See `STORY.md`.
- Result can be shared: native share sheet on phones, clipboard elsewhere. The shared link goes to the archetype's own address (`/kontoret/dirigenten/` and so on), a copy of the page with its own Open Graph tags and card `public/assets/og-<archetype>.png`, written by `scripts/share-pages.ts` at the end of the build; the cards are drawn by `npm run og-cards` and committed. On top of the link preview the player gets a picture of their own office (since 2026-12-29): the tableau with the bubbles this day left, the archetype and its title, drawn on a canvas in the browser when the result shows (`drawCard` in `src/main.ts`, `drawRoom` in `OfficeScene.ts`; no server, no new asset). The result screen shows its room part above DELA RESULTAT. On phones the whole 1200×627 JPEG goes along in the share sheet when `navigator.canShare` allows it; with a mouse, SPARA BILD downloads it as `kontoret.jpg`. If it cannot be drawn, the text is shared alone. When sharing or copying fails, the text appears selected in a field under the button (since 2026-12-23). The start page keeps `public/assets/og-card.png`. All cards are 1200×627 PNG (LinkedIn does not render WebP).
- A tap on the dialogue box or Space shows the rest of a line at once (since 2026-12-03).
- Muted-by-default CC0 sound, keyboard navigation, reduced motion, responsive framing.
- Stateless by decision (2026-09-01): nothing is stored between visits. A LinkedIn visitor plays once; remembering a result would only complicate the restart button.

## Technical decision

The scene is one image plus hotspots and a camera, all plain DOM since 2026-09-01: a `.world` div holding the tableau, absolutely positioned hotspot elements, a CSS `transform` with a transition as the camera, pointer events for drag-pan, and CSS keyframes for the three light sources. Phaser was dropped because it cost 1,4 MB of JavaScript for that job; the bundle is now 21 kB. Semantic HTML owns setup, dialogue, focus, and accessibility. Vite and TypeScript are local tooling only. `npm run build` produces static files under the `/kontoret/` base path.

Free walking was dropped on 2026-08-27. The product is the dialogue; a walking sprite required a separate character pipeline (walk cycle, matched scale, occlusion) that AI image generation cannot deliver consistently, and it produced every visual defect in the rejected slice. Assets are produced by editing the accepted concept image, never by compositing separately generated pieces.

## Architecture

Static game with no backend and nothing stored between visits.

```mermaid
graph LR
  USER[Browser]

  subgraph CI["GitHub Actions on push to main"]
    BUILD[tsc, balance.ts, vite build]
    E2E[Playwright playthrough]
    DEPLOY[Deploy to Pages]
  end

  PAGES[GitHub Pages orgutveckling.se/kontoret]

  subgraph GAME["The page"]
    MAIN[src/main.ts dialogue and focus]
    SCENE[OfficeScene.ts DOM camera and hotspots]
    STORY[src/data/story.ts dilemmas]
  end

  SHARE[Share sheet or clipboard]

  BUILD --> E2E
  E2E --> DEPLOY
  DEPLOY --> PAGES
  USER --> PAGES
  PAGES --> MAIN
  MAIN --> SCENE
  MAIN --> STORY
  MAIN --> SHARE
```

## Stack

- Frontend: plain DOM and semantic HTML, no framework (Phaser dropped 2026-09-01)
- Code: TypeScript, Vite as local build tooling, base path `/kontoret/`
- Fonts: Pixelify Sans via `@fontsource`, system sans for running text
- Data: `src/data/story.ts`, no backend, nothing stored
- Tests: Playwright playthrough in Chromium, WebKit (iPhone 13) and Firefox, `scripts/balance.ts` and node:test unit tests (`scripts/story.test.ts`, `scripts/scene.test.ts`) in the build
- CI: GitHub Actions builds, tests and deploys to Pages on push to `main`
- Hosting: GitHub Pages, orgutveckling.se/kontoret

## Visual direction

Pixelify Sans carries headings, labels and buttons. Running text (dialogue, choices, result paragraphs) is a system sans since 2026-09-01: the pixel face at 13 to 18 px was hard to read and drew "fi" as one glyph. Ligatures are off globally.

Premium contemporary pixel art with late-1990s adventure-game memory, Nordic winter light, teal and amber accents, strong silhouettes, cinematic widescreen composition, and no copied characters or locations. The accepted reference is `art/concepts/office-dialogue-concept.png`.

## Audits
Read by the cockpit Audits tab. One `- Label: YYYY-MM-DD, result` per check; conventions in elwyn-dash `docs/security.md`.
- Headers: 2026-09-16, pass, 6 of 6 on orgutveckling.se/kontoret via the zone Transform Rule and HSTS
- TLS: 2026-12-23, pass, orgutveckling.se accepts TLS 1.2 and 1.3 and refuses 1.0 and 1.1 (openssl), certificate valid to 2027-02-14, HSTS present; SSL Labs grade not rerun (A+ 2026-09-16)
- Lighthouse: 2026-12-23, warn, live mobile: a11y 100, best practices 100, performance 99 in 4 of 4 runs with applied throttling (LCP 1,6 to 1,7 s); the default simulated mode swings between 85 and 99 on the same page (LCP 1,9 or 4,3 s); SEO 66 only because of the chosen noindex
- Markup: 2026-09-16, pass, W3C 0 errors, 19 warnings, 0 broken links
- npm audit: 2026-12-23, pass, 0 findings
- Secrets: 2026-09-24, pass, gitleaks 0 findings in 14 commits
- Actions: 2026-09-24, pass, zizmor 0 high, 0 medium, 0 low
- WCAG 2.2 AA: 2026-12-23, warn, live: axe 4.14.0 0 violations in intro, scene, toast, all talks, answers, result and share field at 393, 1280 and 844x390; contrast measured on rendered pixels, 414 of 414 texts pass, lowest 4,97:1; whole game by scripted keyboard with visible focus; screen reader not tested
- Performance: 2026-11-25, pass, live at 390 px with 4x CPU and Slow 4G: start button ready 3,9 s (was 4,46), LCP 1,47 s (was 1,43), CLS 0; at 1440 LCP 0,22 to 0,33 s; 595 kB per session (was 656); hashed assets max-age=14400, not immutable
- UX: 2026-11-24, warn, 6 of 6 script checks pass (local preview, --interact), screenshot review at 390 and 1440 done; open: no progress shown across the five talks (Goal-Gradient)
- Headers (automated): 2026-12-23, pass, 6 of 6 on orgutveckling.se/kontoret
- Secrets (automated): 2026-12-23, pass, 2 targets; 0 failed, 0 blocked
- Actions (automated): 2026-12-23, pass, zizmor 0 high, 0 medium, 0 low
- Markup (automated): 2026-12-23, pass, 1 targets; 0 failed, 0 blocked
- WCAG 2.2 AA (automated): 2026-12-23, blocked, axe 4.14.0 0 violations; contrast on 9 nodes over the image needs review, measured in the WCAG 2.2 AA row
- OG image: 2026-10-25, pass, 1200x627 PNG, https://orgutveckling.se/kontoret/assets/og-card.png
- Database: 2026-10-25, none, static site
- OWASP Top 10: 2026-12-23, pass, all source, build scripts and the workflow read: no login, server, storage or user input; innerHTML only gets constants from the repo; live CSP (curl) allows no inline script and matches the copy in vite.config.ts; npm audit 0; checkout without persisted credentials, Pages rights only in the deploy job. No server logs exist to review (static on GitHub Pages)
- Dependabot: 2026-10-29, pass, 0 open alerts
- Mutation: 2026-12-23, Stryker OfficeScene.ts 96,80 % (250 mutants, 8 survivors), story.ts 97,96 % (49 mutants, 1 survivor); all 9 survivors read and judged to have no visible effect (vertical framing at zoom 1 is always clamped, a guard the caller already has, clearTimeout(null)); main.ts not measured (DOM glue, covered by Playwright)
- Git history: 2026-12-23, warn, public repo, 101 commits: no phone numbers, personal numbers or addresses in the content (pattern search); 23 commits carry a private email address as author, and the owner's first name and Windows user path are in the docs
- ZAP baseline: 2026-12-23, n/a, static site on GitHub Pages with no server, cookies or forms; headers, TLS and markup have their own rows
