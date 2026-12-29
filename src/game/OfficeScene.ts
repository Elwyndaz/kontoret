import type { ReactionId, SpeakerId } from "../data/story";

const WORLD_WIDTH = 1672;
const WORLD_HEIGHT = 941;
const PAN_MS = 520;
// A shared picture is seen about 360 px wide in a feed, so its bubbles are drawn larger than in the room.
const CARD_BUBBLE = 1.5;

// Column of each bubble in public/assets/reactions-2.svg, 80 world px apart.
const REACTION_COLUMN: Record<ReactionId, number> = {
  doc: 0, bulb: 1, calendar: 2, hourglass: 3, question: 4, heart: 5, speech: 6, headphones: 7, envelope: 8, dots: 9, check: 10, zzz: 11,
};

export type HotspotId = SpeakerId | "clock" | "coffee" | "posters";

interface HotspotSpec {
  id: HotspotId;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  action: () => void;
}

// ponytail: 12-line emitter instead of Phaser's EventEmitter; main.ts keeps the same on/once/emit calls.
type Handler = (...args: any[]) => void;
export class Bus {
  private handlers = new Map<string, Set<Handler>>();
  on(name: string, fn: Handler): void {
    if (!this.handlers.has(name)) this.handlers.set(name, new Set());
    this.handlers.get(name)!.add(fn);
  }
  once(name: string, fn: Handler): void {
    const wrapped: Handler = (...args) => { this.off(name, wrapped); fn(...args); };
    this.on(name, wrapped);
  }
  off(name: string, fn: Handler): void {
    this.handlers.get(name)?.delete(fn);
  }
  emit(name: string, ...args: unknown[]): void {
    this.handlers.get(name)?.forEach((fn) => fn(...args));
  }
}

// The scene is one image, seven hotspots and a camera. The camera is a CSS transform on #world;
// colleagues are baked into the tableau, so hotspots and framing are the only staging left in code.
export class OfficeScene {
  private world = document.createElement("div");
  private tableau = new Image();
  private focusRing = document.createElement("i");
  private guideRing = document.createElement("i");
  private specs = new Map<HotspotId, HotspotSpec>();
  private reactions = new Map<SpeakerId, HTMLElement>();
  private started = false;
  private dialogueOpen = false;
  private reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private baseZoom = 1;
  private zoom = 1;
  private tx = 0;
  private ty = 0;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private lookTimer: number | null = null;
  private guideSpec: HotspotSpec | null = null;
  // Last framing asked for, so a resize (phone rotation) keeps the guided colleague or speaker in view.
  private target: [x: number, y: number, zoomFactor: number] | null = null;

  constructor(private root: HTMLElement, private bus: Bus, base: string) {
    this.world.className = "world";
    const img = this.tableau;
    img.src = `${base}assets/office-tableau.webp`;
    img.alt = "";
    img.decoding = "async";
    img.addEventListener("error", () => bus.emit("prototype:error"));
    this.world.append(img);

    for (const cls of ["glow glow--window", "glow glow--monitor", "glow glow--coffee"]) {
      const glow = document.createElement("i");
      glow.className = cls;
      this.world.append(glow);
    }
    this.focusRing.className = "ring ring--focus";
    this.guideRing.className = "ring ring--guide";
    this.world.append(this.focusRing, this.guideRing);
    for (const id of ["liv", "nadja", "goran", "mira"] as const) {
      const bubble = document.createElement("i");
      bubble.className = `reaction reaction--${id}`;
      this.reactions.set(id, bubble);
      this.world.append(bubble);
    }

    this.createHotspots();
    root.append(this.world);

    root.addEventListener("pointerdown", (event) => {
      // One finger or the main button: a second finger made the room jump between the two, a right click opened a talk.
      if (!event.isPrimary || event.button !== 0 || !this.started || this.dialogueOpen) return;
      // No pointer capture: it would retarget pointerup away from the hotspot under the finger.
      this.drag = { x: event.clientX, y: event.clientY, moved: false };
    });
    // Portrait crops the room, so a drag pans it. Taps stay taps via the moved flag.
    root.addEventListener("pointermove", (event) => {
      if (!this.drag || !event.isPrimary) return;
      // A mouse released outside the room (sound toggle, outside the window) sends its pointerup elsewhere,
      // so the room followed the bare mouse afterwards. No button held means the drag is over.
      if (event.buttons === 0) return endDrag();
      const dx = event.clientX - this.drag.x;
      const dy = event.clientY - this.drag.y;
      if (!this.drag.moved && Math.hypot(dx, dy) < 12) return;
      this.drag.moved = true;
      this.world.classList.add("is-dragging");
      this.drag = { x: event.clientX, y: event.clientY, moved: true };
      this.applyCamera(this.tx + dx, this.ty + dy, this.zoom);
    });
    const endDrag = () => {
      this.drag = null;
      this.world.classList.remove("is-dragging");
    };
    const release = (event: PointerEvent) => { if (event.isPrimary) endDrag(); };
    root.addEventListener("pointerup", release);
    root.addEventListener("pointercancel", release);

    // The root's own size, not window resize: WebKit can run this module before the stylesheet applies, so the first
    // measurement is of an unstyled root about 18 px high; the observer fires again when the CSS lands, and on rotation.
    new ResizeObserver(() => this.configureCamera()).observe(root);
    this.configureCamera();

    bus.on("prototype:start", () => { this.started = true; });
    bus.on("dialogue:start", (id: SpeakerId) => this.startDialogue(id));
    bus.on("dialogue:closed", () => this.onDialogueClosed());
    bus.on("guide:hotspot", (id: SpeakerId) => this.guide(id));
    bus.on("reaction:show", (id: SpeakerId, reaction: ReactionId) => this.showReaction(id, reaction));
    bus.on("reaction:clear", () => this.reactions.forEach((bubble) => bubble.classList.remove("is-visible")));
    bus.on("hotspot:activate", (id: HotspotId) => this.activateHotspot(id));

    img.decode().then(() => bus.emit("prototype:ready"), () => bus.emit("prototype:error"));
  }

  // The room as the player left it, across the full width of the canvas; the canvas crops the bottom.
  drawRoom(ctx: CanvasRenderingContext2D, sprite: HTMLImageElement): void {
    ctx.save();
    ctx.scale(ctx.canvas.width / WORLD_WIDTH, ctx.canvas.width / WORLD_WIDTH);
    ctx.drawImage(this.tableau, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.imageSmoothingEnabled = false;
    // drawImage throws on a sprite that failed to load: then the room goes out without bubbles.
    if (sprite.complete && sprite.naturalWidth > 0) {
      this.reactions.forEach((bubble) => {
        if (!bubble.classList.contains("is-visible")) return;
        // Position and icon are read off the element, so the stylesheet and showReaction stay the only source.
        // Enlarged around the tail, 15 px in on the bottom edge, like transform-origin in the CSS.
        const size = 60 * CARD_BUBBLE;
        ctx.drawImage(sprite, -parseFloat(bubble.style.backgroundPositionX), 0, 60, 60,
          bubble.offsetLeft + 15 - 15 * CARD_BUBBLE, bubble.offsetTop + 60 - size, size, size);
      });
    }
    ctx.restore();
  }

  private createHotspots(): void {
    const colleague = (id: SpeakerId) => () => this.bus.emit("colleague:click", id);
    const specs: HotspotSpec[] = [
      { id: "liv", label: "Prata med Liv", x: 1020, y: 455, width: 190, height: 320, action: colleague("liv") },
      { id: "nadja", label: "Prata med Nadja", x: 1425, y: 335, width: 210, height: 350, action: colleague("nadja") },
      { id: "goran", label: "Prata med Göran", x: 215, y: 445, width: 190, height: 320, action: colleague("goran") },
      { id: "mira", label: "Prata med Mira", x: 305, y: 275, width: 110, height: 150, action: colleague("mira") },
      { id: "clock", label: "Titta på klockan", x: 597, y: 97, width: 90, height: 90, action: () => this.lookAt("clock", "Klockan · Visar 08:03. Ingen minns när den senast gick.") },
      { id: "coffee", label: "Titta på kaffemaskinen", x: 1570, y: 300, width: 115, height: 235, action: () => this.lookAt("coffee", "Kaffemaskinen · Kontorets mest tillförlitliga stödfunktion. Fram till i dag.") },
      { id: "posters", label: "Titta på affischerna", x: 1218, y: 140, width: 340, height: 250, action: () => this.lookAt("posters", "Affischerna · Sex riktningar. Ett kontor. Ingen karta.") },
    ];

    specs.forEach((spec) => {
      this.specs.set(spec.id, spec);
      const zone = document.createElement("i");
      zone.className = "hotspot";
      place(zone, spec, 0);
      zone.addEventListener("pointerenter", (event) => {
        // During a dialogue a hotspot does nothing, so it must not offer "Prata med Nadja" either.
        if (!this.started || this.dialogueOpen) return;
        this.showFocus(spec);
        this.bus.emit("tooltip:show", spec.label, event.clientX, event.clientY);
      });
      zone.addEventListener("pointermove", (event) => this.bus.emit("tooltip:move", event.clientX, event.clientY));
      zone.addEventListener("pointerleave", () => {
        this.focusRing.classList.remove("is-visible");
        this.bus.emit("tooltip:hide");
      });
      zone.addEventListener("pointerup", (event) => {
        if (event.isPrimary && event.button === 0 && this.started && !this.dialogueOpen && !this.drag?.moved) spec.action();
      });
      this.world.append(zone);
    });
  }

  private showFocus(spec: HotspotSpec): void {
    if (this.dialogueOpen) return;
    place(this.focusRing, spec, 6);
    this.focusRing.classList.add("is-visible");
  }

  private guide(id: SpeakerId): void {
    const spec = this.specs.get(id)!;
    this.guideSpec = spec;
    place(this.guideRing, spec, 12);
    this.guideRing.classList.add("is-visible");
    this.frameOn(spec.x, spec.y, 1);
  }

  private showReaction(id: SpeakerId, reaction: ReactionId): void {
    const bubble = this.reactions.get(id)!;
    bubble.style.backgroundPositionX = `${-80 * REACTION_COLUMN[reaction]}px`;
    bubble.classList.remove("is-visible");
    void bubble.offsetWidth; // forces a reflow, so Liv's second bubble pops in like her first
    bubble.classList.add("is-visible");
  }

  private startDialogue(id: SpeakerId): void {
    const spec = this.specs.get(id)!;
    this.dialogueOpen = true;
    this.world.classList.add("is-talking");
    this.guideSpec = null;
    this.focusRing.classList.remove("is-visible");
    this.guideRing.classList.remove("is-visible");
    this.bus.emit("tooltip:hide");
    this.bus.emit("hint:dismiss");
    this.frameOn(spec.x, spec.y + 80, 1.35);
  }

  private lookAt(id: HotspotId, text: string): void {
    const spec = this.specs.get(id)!;
    this.bus.emit("tooltip:hide");
    this.bus.emit("hint:dismiss");
    this.frameOn(spec.x, spec.y, 1.2);
    this.bus.emit("toast:show", text);
    if (this.lookTimer !== null) window.clearTimeout(this.lookTimer);
    // Back to the colleague the guide ring points at: in portrait the room centre crops them out of view.
    this.lookTimer = window.setTimeout(() => {
      if (this.dialogueOpen) return;
      if (this.guideSpec) this.frameOn(this.guideSpec.x, this.guideSpec.y, 1);
      else this.frameOn(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 1);
    }, 3400);
  }

  private activateHotspot(id: HotspotId): void {
    if (this.started && !this.dialogueOpen) this.specs.get(id)?.action();
  }

  private onDialogueClosed(): void {
    this.dialogueOpen = false;
    this.world.classList.remove("is-talking");
    this.frameOn(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 1);
  }

  // Centre world point (x, y) in the viewport at baseZoom × zoomFactor, clamped to the room.
  private frameOn(x: number, y: number, zoomFactor: number): void {
    this.target = [x, y, zoomFactor];
    const zoom = this.baseZoom * zoomFactor;
    this.applyCamera(this.root.clientWidth / 2 - x * zoom, this.root.clientHeight / 2 - y * zoom, zoom);
  }

  private applyCamera(tx: number, ty: number, zoom: number): void {
    const clamp = (value: number, viewport: number, world: number) =>
      world <= viewport ? (viewport - world) / 2 : Math.min(0, Math.max(viewport - world, value));
    this.zoom = zoom;
    this.tx = clamp(tx, this.root.clientWidth, WORLD_WIDTH * zoom);
    this.ty = clamp(ty, this.root.clientHeight, WORLD_HEIGHT * zoom);
    this.world.style.transitionDuration = this.reducedMotion || this.drag?.moved ? "0ms" : `${PAN_MS}ms`;
    this.world.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.zoom})`;
  }

  private configureCamera(): void {
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    const portrait = width / height < WORLD_WIDTH / WORLD_HEIGHT - 0.04;
    // Portrait: fill height and let pans reveal the sides. Landscape: fit the whole room.
    this.baseZoom = portrait ? height / WORLD_HEIGHT : Math.min(width / WORLD_WIDTH, height / WORLD_HEIGHT);
    if (this.target) this.frameOn(...this.target);
    else {
      this.frameOn(portrait ? 1000 : WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 1);
      this.target = null; // the pre-start default is not a choice to keep: the next orientation picks its own
    }
  }
}

// Specs are centre-anchored (Phaser zone convention); the DOM wants top-left.
function place(el: HTMLElement, spec: HotspotSpec, pad: number): void {
  el.style.left = `${spec.x - spec.width / 2 - pad}px`;
  el.style.top = `${spec.y - spec.height / 2 - pad}px`;
  el.style.width = `${spec.width + pad * 2}px`;
  el.style.height = `${spec.height + pad * 2}px`;
}
