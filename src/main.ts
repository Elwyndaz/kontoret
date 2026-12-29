import "@fontsource/pixelify-sans/400.css";
import "@fontsource/pixelify-sans/600.css";
import "./style.css";
import { applyChoice, createState, dilemmas, evaluate, openerFor, openingMail, speakers, type Archetype, type Choice, type Mail, type SpeakerId } from "./data/story";
import { Bus, OfficeScene, type HotspotId } from "./game/OfficeScene";

type Cue = "click" | "open" | "close" | "confirm" | "look";

const required = <T extends Element>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Saknat gränssnittselement: ${selector}`);
  return element;
};

const bus = new Bus();
const scene = new OfficeScene(required<HTMLElement>("#game-root"), bus, import.meta.env.BASE_URL);

const intro = required<HTMLElement>("#intro");
const startButton = required<HTMLButtonElement>("#start-button");
const dialogue = required<HTMLElement>("#dialogue");
const speakerName = required<HTMLElement>("#speaker-name");
const speakerLine = required<HTMLElement>("#speaker-line");
const speakerAnnouncement = required<HTMLElement>("#speaker-announcement");
const speakerPortrait = required<HTMLElement>("#speaker-portrait");
const choices = required<HTMLElement>("#dialogue-choices");
const dialogueClose = required<HTMLButtonElement>("#dialogue-close");
const hint = required<HTMLElement>("#hint");
const mailCard = required<HTMLElement>("#mail");
const tooltip = required<HTMLElement>("#tooltip");
const soundToggle = required<HTMLButtonElement>("#sound-toggle");
const soundIcon = required<HTMLElement>(".sound-icon");
const playerLabel = required<HTMLElement>("#player-label");
const loadStatus = required<HTMLElement>("#load-status");
const sceneSummary = required<HTMLElement>("#scene-summary");
const hotspotNav = required<HTMLElement>("#hotspot-controls");
const hotspotControls = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-hotspot]"));
const result = required<HTMLElement>("#result");

const state = createState();
// The replies this day's answers have caused, in order; the opening mail is not one of them.
const mails: Mail[] = [];
let mailTimer: number | null = null;
let step = 0;
let soundEnabled = false;
let typingTimer: number | null = null;
// Set while a line is being typed out: calling it shows the rest at once.
let finishTyping: (() => void) | null = null;
let toastTimer: number | null = null;
let inputLocked = false;
let sceneReady = false;
let loadFailed = false;
let activeDialogueInvoker: HTMLElement | null = null;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const BASE = import.meta.env.BASE_URL;

// Colleagues who are not the current dilemma still answer, briefly.
const asides: Record<SpeakerId, string> = {
  liv: "Liv · 'Jag är mitt i en fil. Kom tillbaka när det är dags.'",
  nadja: "Nadja · 'Älskar energin! Jag har ett möte, men vi hörs!'",
  goran: "Göran · Hörlurarna är på. Han nickar. Det är ett helt samtal.",
  mira: "Mira · 'Jag svarar på mejl. Om dig. Vi tar det sen.'",
};

startButton.addEventListener("click", () => {
  if (loadFailed) {
    window.location.reload();
    return;
  }
  if (!sceneReady) return;
  playerLabel.hidden = false;
  intro.classList.add("is-leaving");
  window.setTimeout(() => {
    intro.hidden = true;
    hotspotNav.hidden = false;
    sceneSummary.hidden = false;
    bus.emit("prototype:start");
    sceneSummary.focus({ preventScroll: true });
    guideToCurrent();
    mailTimer = window.setTimeout(() => showMail(openingMail), 600);
  }, reducedMotion ? 0 : 320);
  playCue("confirm");
});

// A fresh day in the page, not a reload: offline a reload landed on the browser's error page (2026-12-09).
required<HTMLButtonElement>("#restart-button").addEventListener("click", () => {
  Object.assign(state, createState());
  bus.emit("reaction:clear");
  clearCard();
  mails.length = 0;
  step = 0;
  result.hidden = true;
  hotspotNav.hidden = true;
  sceneSummary.hidden = true;
  playerLabel.hidden = true;
  intro.classList.remove("is-leaving");
  intro.hidden = false;
  startButton.focus({ preventScroll: true });
  playCue("click");
});

let shareText = "";
// The picture of the player's own office as a file, made when the result shows.
let shareImage: File | null = null;
// Goes up when the picture is cleared, so one still being made for the previous day is thrown away.
let cardId = 0;
const card = required<HTMLCanvasElement>("#result-card");
const cardFrame = required<HTMLElement>("#result-room");
const saveImage = required<HTMLAnchorElement>("#save-image");
const bubbleSprite = new Image();
const isTouch = (): boolean => window.matchMedia("(pointer: coarse)").matches;
// Native share sheet where it exists (phones), clipboard everywhere else.
const sharesNatively = (): boolean => Boolean(navigator.share) && isTouch();
const shareButton = required<HTMLButtonElement>("#share-button");
const shareFallback = required<HTMLElement>("#share-fallback");
const shareField = required<HTMLTextAreaElement>("#share-text");
shareButton.addEventListener("click", async () => {
  try {
    if (sharesNatively()) {
      const files = shareImage && navigator.canShare?.({ files: [shareImage] }) ? [shareImage] : null;
      await navigator.share(files ? { text: shareText, files } : { text: shareText });
    } else {
      await navigator.clipboard.writeText(shareText);
      shareButton.textContent = "KOPIERAT";
      window.setTimeout(() => { shareButton.innerHTML = 'DELA RESULTAT <span aria-hidden="true">⇪</span>'; }, 2000);
    }
    playCue("confirm");
  } catch (error) {
    // Dismissing the share sheet is a choice. Anything else (clipboard refused or missing, as in some in-app
    // browsers) hands over the text to copy by hand. In the page, not window.prompt: a web view can drop prompts unseen.
    if (error instanceof DOMException && error.name === "AbortError") return;
    shareField.value = shareText;
    shareFallback.hidden = false;
    shareField.focus();
    shareField.select();
    shareField.scrollIntoView({ block: "nearest" });
  }
});

soundToggle.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  soundToggle.setAttribute("aria-pressed", String(soundEnabled));
  soundToggle.setAttribute("aria-label", soundEnabled ? "Ljud på, stäng av" : "Ljud av, slå på");
  soundIcon.textContent = soundEnabled ? "LJUD PÅ" : "LJUD AV";
  setAmbience(soundEnabled);
  playCue("click");
});

bus.on("colleague:click", (id: SpeakerId) => {
  if (dilemmas[step]?.speaker === id) openDilemma();
  else showToast(asides[id]);
});
bus.once("prototype:ready", () => {
  // public/stale.js found this deploy's stylesheet missing and already turned the button into LADDA OM.
  if (startButton.dataset.stale) return;
  sceneReady = true;
  startButton.disabled = false;
  startButton.innerHTML = 'STÄMPLA IN <span aria-hidden="true">→</span>';
  loadStatus.textContent = "En liten prototyp från ORG / UTVECKLING";
  // Warm the cache for the first two portraits once the tableau is in. A <link rel="preload"> raced the tableau
  // and logged "preloaded but not used" warnings, because the portraits are only drawn when a dialogue opens.
  dilemmas.slice(0, 2).forEach(({ speaker }) => { new Image().src = portraitUrl(speaker); });
  bubbleSprite.src = `${BASE}assets/reactions-2.svg`;
});
bus.once("prototype:error", () => {
  loadFailed = true;
  startButton.disabled = false;
  startButton.textContent = "FÖRSÖK IGEN";
  loadStatus.textContent = "Kontoret gick inte att låsa upp. Försök igen.";
});
// A stalled tableau left LADDAR KONTORET… with no other word for minutes (2026-12-09); Slow 3G needs about 10 s.
window.setTimeout(() => {
  if (!sceneReady && !loadFailed && !startButton.dataset.stale) loadStatus.textContent = "Det tar längre tid än vanligt. Uppkopplingen verkar seg.";
}, 15_000);
bus.on("tooltip:show", (label: string, x: number, y: number) => showTooltip(label, x, y));
bus.on("tooltip:move", (x: number, y: number) => positionTooltip(x, y));
bus.on("tooltip:hide", hideTooltip);
bus.on("toast:show", showToast);
bus.on("hint:show", showHint);
bus.on("hint:dismiss", dismissHint);

// The keyboard bar wraps to one to four rows; the mail card sits on top of it while it is open.
new ResizeObserver(() => mailCard.style.setProperty("--bar", `${hotspotNav.offsetHeight}px`)).observe(hotspotNav);

hotspotControls.forEach((button) => {
  button.addEventListener("click", () => bus.emit("hotspot:activate", button.dataset.hotspot as HotspotId));
  button.addEventListener("focus", () => showHint(button.textContent ?? "Interagera"));
});

dialogueClose.addEventListener("click", closeDialogue);

window.addEventListener("keydown", (event) => {
  // A held Enter or Space repeats: it opened a talk, picked answer 1 and read past the reply in one press.
  if (event.repeat && (event.key === "Enter" || event.key === " ") && event.target instanceof HTMLButtonElement) {
    event.preventDefault();
    return;
  }
  if (dialogue.hidden) return;
  // Ctrl+1 (Cmd+1, Alt+1) switches browser tab; it must not pick an answer on the way out.
  if (["1", "2", "3"].includes(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const button = choices.querySelectorAll<HTMLButtonElement>("button")[Number(event.key) - 1];
    button?.click();
  }
  if (event.key === " " && finishTyping) {
    event.preventDefault();
    finishTyping();
    return;
  }
  // Space on a focused button is the button's own activation: swallowing it here made Space unable to pick an answer.
  if (event.key === " " && event.target instanceof HTMLButtonElement) return;
  if (event.key === "Escape" || event.key === " ") {
    event.preventDefault();
    if (!dialogueClose.hidden) closeDialogue();
  }
});

function guideToCurrent(): void {
  const dilemma = dilemmas[step];
  bus.emit("guide:hotspot", dilemma.speaker);
  showHint(`${dilemma.stamp} · Prata med ${capitalize(speakers[dilemma.speaker])}.`);
}

function openDilemma(): void {
  const dilemma = dilemmas[step];
  activeDialogueInvoker = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : hotspotControls.find((button) => button.dataset.hotspot === dilemma.speaker) ?? null;
  hideMail();
  bus.emit("dialogue:start", dilemma.speaker);
  speakerName.textContent = speakers[dilemma.speaker];
  speakerPortrait.style.setProperty("--portrait", `url(${portraitUrl(dilemma.speaker)})`);
  // Göran's and Mira's portraits were fetched only when their talk opened, so on a slow line the box showed an
  // empty frame (Slow 3G, 2026-12-09). The next speaker's portrait now loads during this talk.
  const next = dilemmas[step + 1];
  if (next) new Image().src = portraitUrl(next.speaker);
  dialogue.hidden = false;
  dialogueClose.hidden = true;
  hotspotControls.forEach((button) => { button.disabled = true; });
  choices.replaceChildren();
  inputLocked = true;
  playCue("open");

  typeText(openerFor(dilemma, state), () => {
    dilemma.choices.forEach((choice, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "dialogue-choice";
      // Disabled until the lock lifts, so an early tap is refused visibly instead of dropped silently.
      button.disabled = true;
      button.innerHTML = `<span aria-hidden="true">▶</span><b>${index + 1}</b>${choice.prompt}`;
      button.addEventListener("click", () => selectChoice(choice));
      choices.append(button);
    });
    window.setTimeout(() => {
      inputLocked = false;
      choices.querySelectorAll("button").forEach((button) => { button.disabled = false; });
      choices.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    }, 220);
  });
}

function selectChoice(choice: Choice): void {
  if (inputLocked) return;
  inputLocked = true;
  applyChoice(state, choice);
  mails.push(choice.mail);
  choices.querySelectorAll("button").forEach((button) => button.setAttribute("disabled", ""));
  playCue("confirm");

  window.setTimeout(() => {
    choices.replaceChildren();
    bus.emit("reaction:show", dilemmas[step].speaker, choice.reaction);
    typeText(choice.response, () => {
      // Same pause as the answers get: Fortsätt appears where answer 3 was, so a double tap closed the talk unread.
      window.setTimeout(() => {
        dialogueClose.hidden = false;
        dialogueClose.focus({ preventScroll: true });
        inputLocked = false;
      }, 220);
    });
  }, reducedMotion ? 0 : 320);
}

function closeDialogue(): void {
  if (inputLocked || dialogue.hidden) return;
  clearTyping();
  dialogue.hidden = true;
  choices.replaceChildren();
  speakerLine.textContent = "";
  speakerAnnouncement.textContent = "";
  hotspotControls.forEach((button) => { button.disabled = false; });
  bus.emit("dialogue:closed");
  playCue("close");
  activeDialogueInvoker?.focus({ preventScroll: true });
  activeDialogueInvoker = null;
  step += 1;
  if (step < dilemmas.length) {
    guideToCurrent();
    showMail(mails[mails.length - 1]);
  } else window.setTimeout(showResult, reducedMotion ? 0 : 700);
}

function showResult(): void {
  const { slug, archetype, summary, axes } = evaluate(state);
  required<HTMLElement>("#result-name").textContent = archetype.name;
  required<HTMLElement>("#result-title").textContent = archetype.title;
  required<HTMLElement>("#result-summary").textContent = summary;
  required<HTMLElement>("#result-cost").textContent = archetype.cost;
  required<HTMLElement>("#result-research").textContent = archetype.research;
  required<HTMLElement>("#result-reading").textContent = archetype.reading;
  // The archetype's own address (scripts/share-pages.ts), so the link preview shows what the player got.
  shareText = `Jag blev ${capitalize(archetype.name)} på Kontoret, ett litet spel om första dagen som chef. ${archetype.title}. Vem blir du? ${window.location.origin}${BASE}${slug}/`;
  shareFallback.hidden = true;
  const scores = required<HTMLElement>("#result-scores");
  scores.replaceChildren();
  axes.forEach(([label, line]) => {
    const li = document.createElement("li");
    const b = document.createElement("b");
    b.textContent = label;
    li.append(b, line);
    scores.append(li);
  });
  required<HTMLElement>("#result-mails").replaceChildren(...mails.map(({ from, text }) => {
    const li = document.createElement("li");
    li.append(textElement("b", speakers[from]), " ", textElement("span", text));
    return li;
  }));
  const total = dilemmas.flatMap((dilemma) => dilemma.choices).length;
  required<HTMLElement>("#result-mails-count").textContent = `Du läste ${mails.length} av ${total} mejl. De andra ${total - mails.length} skrivs bara om du svarar annorlunda.`;
  // Made now, not on the click: share() must run inside the tap, and the wait for the file can use that up.
  void drawCard(archetype);
  hotspotNav.hidden = true;
  dismissHint();
  result.hidden = false;
  // After it shows: a hidden element ignores scrollTop, and yesterday's position came back with the result.
  result.scrollTop = 0;
  required<HTMLElement>("#result-name").focus({ preventScroll: true });
  playCue("open");
}

function clearCard(): void {
  cardId += 1;
  shareImage = null;
  saveImage.hidden = true;
  URL.revokeObjectURL(saveImage.href);
  card.getContext("2d")?.clearRect(0, 0, card.width, card.height);
}

// The room with the bubbles this day left, and the archetype below it. The page shows only the room part of the canvas.
async function drawCard({ name, title }: Archetype): Promise<void> {
  clearCard();
  const id = cardId;
  cardFrame.hidden = false;
  // Canvas cannot turn off Pixelify Sans' ligatures everywhere: keep "fi" out of these lines (see style.css).
  const lines: Array<[text: string, font: string, color: string, y: number]> = [
    ["MIN FÖRSTA DAG SOM CHEF", '400 24px "Pixelify Sans", monospace', "#f2b94b", 452],
    [name, '600 84px "Pixelify Sans", monospace', "#f2e7c7", 526],
    [title.toLocaleUpperCase("sv-SE"), '400 26px "Pixelify Sans", monospace', "#f2b94b", 570],
    ["Vilken chef blir du? orgutveckling.se/kontoret", '400 24px "Pixelify Sans", monospace', "#69d2c7", 606],
  ];
  try {
    const ctx = card.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    // Settled, not all: where web fonts are blocked the picture is drawn in the fallback font.
    await Promise.allSettled(lines.map(([text, font]) => document.fonts.load(font, text)));
    if (id !== cardId) return;
    scene.drawRoom(ctx, bubbleSprite);
    const shade = ctx.createLinearGradient(0, 330, 0, card.height);
    shade.addColorStop(0, "rgba(10, 13, 22, 0)");
    shade.addColorStop(0.35, "rgba(10, 13, 22, 0.88)");
    shade.addColorStop(1, "rgba(10, 13, 22, 0.97)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 330, card.width, card.height - 330);
    for (const [text, font, color, y] of lines) {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.fillText(text, 48, y);
    }
    // JPEG: the same picture as PNG is over 1 MB.
    const blob = await new Promise<Blob | null>((resolve) => card.toBlob(resolve, "image/jpeg", 0.9));
    if (id !== cardId) return;
    if (!blob) throw new Error("no picture");
    shareImage = new File([blob], "kontoret.jpg", { type: "image/jpeg" });
    saveImage.href = URL.createObjectURL(blob);
    // Not on touch: phones have the share sheet, and the in-app browsers that lack it cannot download a blob either.
    saveImage.hidden = isTouch();
  } catch {
    // The picture is a bonus: without it the text is shared alone.
    if (id === cardId) cardFrame.hidden = true;
  }
}

function typeText(text: string, done: () => void): void {
  clearTyping();
  speakerLine.textContent = "";
  speakerAnnouncement.textContent = "";
  const finish = (): void => {
    clearTyping();
    speakerLine.textContent = text;
    speakerAnnouncement.textContent = text;
    done();
  };
  if (reducedMotion) {
    finish();
    return;
  }
  let index = 0;
  finishTyping = finish;
  typingTimer = window.setInterval(() => {
    index += 1;
    speakerLine.textContent = text.slice(0, index);
    if (index >= text.length) finish();
  }, 19);
}

// A tap anywhere on the dialogue box skips the typewriter; Space does the same in the keydown handler above.
dialogue.addEventListener("click", () => finishTyping?.());

dialogue.addEventListener("keydown", (event) => {
  if (event.key !== "Tab") return;
  const focusable = Array.from(dialogue.querySelectorAll<HTMLButtonElement>("button:not([hidden]):not([disabled])"));
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  // Both ends lead to the sound button, the one control outside the box that works during a talk; Tab goes on to answer 1.
  if (document.activeElement === (event.shiftKey ? first : last)) {
    event.preventDefault();
    soundToggle.focus();
  }
});

function clearTyping(): void {
  if (typingTimer !== null) window.clearInterval(typingTimer);
  typingTimer = null;
  finishTyping = null;
}

function portraitUrl(id: SpeakerId): string {
  return `${BASE}assets/portrait-${id}.webp`;
}

function capitalize(name: string): string {
  return name.charAt(0) + name.slice(1).toLocaleLowerCase("sv-SE");
}

function textElement(tag: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function showMail({ from, text }: Mail): void {
  mailCard.replaceChildren(
    textElement("small", "KOPIA TILL DIG, AV MISSTAG"),
    textElement("b", `${speakers[from]} · ${"SV: ".repeat(mails.length)}Nya chefen`),
    textElement("p", text),
  );
  playCue("look");
}

function hideMail(): void {
  if (mailTimer !== null) window.clearTimeout(mailTimer);
  mailTimer = null;
  mailCard.replaceChildren();
}

function showHint(text: string): void {
  hint.textContent = text;
  hint.classList.add("is-visible");
}

function dismissHint(): void {
  hint.classList.remove("is-visible");
}

function showToast(text: string): void {
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  hint.textContent = text;
  hint.classList.add("is-visible", "is-object");
  playCue("look");
  toastTimer = window.setTimeout(() => {
    hint.classList.remove("is-visible", "is-object");
    if (!dialogue.hidden || step >= dilemmas.length) return;
    guideToCurrent();
  }, 3400);
}

function showTooltip(label: string, x: number, y: number): void {
  tooltip.textContent = label;
  tooltip.classList.add("is-visible");
  positionTooltip(x, y);
}

function positionTooltip(x: number, y: number): void {
  // Beside the coffee machine the label ran out of the right edge ("Titta"); 14 px is the offset in the CSS.
  const left = Math.min(x, window.innerWidth - tooltip.offsetWidth - 14 - 8);
  tooltip.style.setProperty("--tooltip-x", `${left}px`);
  tooltip.style.setProperty("--tooltip-y", `${y}px`);
}

function hideTooltip(): void {
  tooltip.classList.remove("is-visible");
}

// Muted by default: fetching the 2,2 MB loop up front cost every visitor bandwidth for a sound most never turn on.
// No src until the sound is turned on: WebKit on Linux fetched it despite preload "none" (CI, 2026-12-08).
const ambience = new Audio();
ambience.loop = true;
ambience.volume = 0.45;
ambience.preload = "none";

// A phone keeps playing the loop after the player has gone back to LinkedIn or locked the screen.
document.addEventListener("visibilitychange", () => setAmbience(soundEnabled && !document.hidden));

function playCue(name: Cue): void {
  if (!soundEnabled) return;
  const cue = new Audio(`${BASE}assets/audio/${name}.ogg`);
  cue.volume = 0.6;
  void cue.play().catch(() => undefined);
}

function setAmbience(on: boolean): void {
  if (on) {
    if (!ambience.src) ambience.src = `${BASE}assets/audio/office-ambience.mp3`;
    void ambience.play().catch(() => undefined);
  } else ambience.pause();
}
