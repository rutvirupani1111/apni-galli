"use client";
// Small visitor islands. No animation library: WAAPI, CSS springs and the View Transitions API keep the
// visitor bundle small.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type Walk = "in" | "left" | "right";
type VT = { finished: Promise<void>; skipTransition: () => void };
type DocVT = Document & { startViewTransition?: (cb: () => Promise<void> | void) => VT };
const EASE_TORAN = "cubic-bezier(.65,0,.35,1)";

/** The building a lane link points at: /w/<handle>/<scene>/... ("gate" for the lane root). */
const sceneOfHref = (href: string) => href.split(/[?#]/)[0].split("/")[3] || "gate";

/** Resolves when the next scene has mounted (SceneRoot announces itself), or after ms: the walk never holds
 *  the page frozen past that, even on a slow network. */
function waitForScene(scene: string, ms = 850): Promise<void> {
  return new Promise((resolve) => {
    let timer = 0;
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail === scene) done();
    };
    function done() {
      window.clearTimeout(timer);
      window.removeEventListener("galli-scene", on);
      resolve();
    }
    timer = window.setTimeout(done, ms);
    window.addEventListener("galli-scene", on);
  });
}

/** Two door leaves over a rect, in CSS 3D: the Toranika door, used as a verb. */
function doorLeaves(r: { left: number; top: number; width: number; height: number }, z = 60) {
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, { position: "fixed", left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px", perspective: "1600px", zIndex: String(z), pointerEvents: "none" });
  const leaf = (side: "l" | "r") => {
    const d = document.createElement("div");
    Object.assign(d.style, {
      position: "absolute",
      top: "0",
      bottom: "0",
      width: "50%",
      [side === "l" ? "left" : "right"]: "0",
      transformOrigin: side === "l" ? "left center" : "right center",
      background: "var(--lane-b)",
      border: "2px solid #1e1b18",
      backgroundImage: "repeating-linear-gradient(90deg, transparent 0 9px, rgba(0,0,0,.12) 9px 10px)",
      backfaceVisibility: "hidden",
    });
    // a brass ring on each leaf, where a hand would pull it
    const ring = document.createElement("span");
    Object.assign(ring.style, { position: "absolute", top: "48%", [side === "l" ? "right" : "left"]: "10%", width: "10px", height: "10px", borderRadius: "50%", border: "2px solid #7a5414", background: "#c9962e" });
    d.appendChild(ring);
    box.appendChild(d);
    return d;
  };
  const L = leaf("l");
  const R = leaf("r");
  document.body.appendChild(box);
  return { box, L, R };
}

export type LiveState = {
  status: { open: boolean; line: string; short: string; reason: string };
  freeToday: number | null;
  stock: Record<string, number>;
  asof: string;
};

type Ctx = {
  handle: string;
  scenes: string[]; // gate first
  live: LiveState | null;
  refreshLive: () => void;
  walk: (href: string, from?: HTMLElement | null, dir?: "in" | "left" | "right") => void;
};
const LaneCtx = createContext<Ctx | null>(null);
export const useLane = () => useContext(LaneCtx)!;

export const SPRING_UI = "linear(0.001, 0.027, 0.078, 0.147, 0.239, 0.324, 0.408, 0.49, 0.568, 0.639, 0.714, 0.77, 0.819, 0.861, 0.896, 0.926, 0.95, 0.972, 0.987, 0.998, 1.007, 1.013, 1.017, 1.019, 1.02, 1.02, 1.019, 1.018, 1.017, 1.015, 1.013, 1.011, 1)";
export const SPRING_SOFT = "linear(0.001, 0.016, 0.047, 0.089, 0.14, 0.205, 0.264, 0.323, 0.383, 0.44, 0.495, 0.547, 0.596, 0.649, 0.69, 0.728, 0.762, 0.793, 0.821, 0.846, 0.868, 0.891, 0.907, 0.922, 0.935, 0.946, 0.956, 0.964, 0.971, 0.978, 0.983, 0.987, 1)";

export function calmNow() {
  if (typeof window === "undefined") return false;
  return document.documentElement.dataset.calm === "1" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
export function saadaNow() {
  return typeof document !== "undefined" && document.documentElement.dataset.saada === "1";
}

/** Bring a result into view just under the sticky header, when the form above it has shrunk away and left
 *  the visitor looking at the footer. Returns true if it had to move. Inside the shutter's own scroller it
 *  scrolls that instead of the page. */
export function reveal(el: Element | null | undefined, instant = false): boolean {
  if (!el) return false;
  if (el.closest("[role=dialog]")) {
    el.scrollIntoView({ block: "nearest" });
    return false;
  }
  const r = el.getBoundingClientRect();
  const head = document.querySelector(".lane-header")?.getBoundingClientRect().bottom ?? 0;
  if (r.top >= head + 4 && r.top < innerHeight * 0.55) return false;
  window.scrollBy({ top: r.top - head - 12, behavior: instant || calmNow() ? "auto" : "smooth" });
  return true;
}

export function beacon(handle: string, scene: string, event: string, from?: string) {
  try {
    const body = JSON.stringify({ lane: handle, scene, event, from });
    if (navigator.sendBeacon) navigator.sendBeacon("/api/beacon", new Blob([body], { type: "application/json" }));
    else fetch("/api/beacon", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } });
  } catch {
    /* analytics never breaks the lane */
  }
}

export function LaneProvider({ handle, scenes, children }: { handle: string; scenes: string[]; children: ReactNode }) {
  const router = useRouter();
  const [live, setLive] = useState<LiveState | null>(null);
  const walking = useRef<{ href: string; skip?: () => void } | null>(null);

  const refreshLive = useCallback(() => {
    fetch(`/api/w/${handle}/live`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setLive(j))
      .catch(() => {});
  }, [handle]);

  useEffect(() => {
    // the live island loads after first paint; the page itself is never re-rendered for it
    const id = window.requestIdleCallback ? window.requestIdleCallback(refreshLive, { timeout: 1200 }) : window.setTimeout(refreshLive, 300);
    // full prefetch: the buildings are dynamic routes, and an "auto" prefetch would stop at the layout, so every
    // walk would wait on the network with the old scene already gone. The pages are CDN-cached, so this is cheap.
    const prefetch = () => scenes.forEach((s) => router.prefetch(s === "gate" ? `/w/${handle}` : `/w/${handle}/${s}`, { kind: "full" as never }));
    const pid = window.requestIdleCallback ? window.requestIdleCallback(prefetch) : window.setTimeout(prefetch, 1500);
    return () => {
      if (window.cancelIdleCallback) {
        window.cancelIdleCallback(id as number);
        window.cancelIdleCallback(pid as number);
      }
    };
  }, [refreshLive, router, scenes, handle]);

  const walk = useCallback(
    (href: string, from?: HTMLElement | null, dir: Walk = "in") => {
      const html = document.documentElement;
      if (walking.current) {
        // a second tap during the walk jumps to the end state
        const cur = walking.current;
        walking.current = null;
        cur.skip?.();
        router.push(cur.href, { scroll: false });
        return;
      }
      const target = sceneOfHref(href);
      // the brass marker on the street plate starts sliding the moment the walk starts
      window.dispatchEvent(new CustomEvent("galli-walk", { detail: target }));
      try {
        sessionStorage.setItem("galli-from", location.pathname.split("/")[3] ?? "gate");
        sessionStorage.setItem("galli-walk", dir);
      } catch {}
      const root = document.getElementById("scene-root");
      if (!root) {
        router.push(href);
        return;
      }
      walking.current = { href };
      const release = () => window.setTimeout(() => (walking.current = null), 60);
      const go = (enter: string) => {
        html.dataset.walk = enter;
        router.push(href, { scroll: false });
        window.scrollTo({ top: 0 });
        release();
      };
      const doc = document as DocVT;
      const vtOk = typeof doc.startViewTransition === "function";

      // Calm: a 200 ms crossfade. Saada (low power): the same plus a 24 px slide. Focus and URL behave the same.
      // The old scene stays on screen until the new one has arrived, so a slow network never shows a blank street.
      if (calmNow() || saadaNow()) {
        const saada = saadaNow() && !calmNow();
        const enter = saada ? (dir === "right" ? "saada-r" : "saada") : "calm";
        if (vtOk) {
          html.dataset.vt = enter;
          const vt = doc.startViewTransition!(async () => {
            html.dataset.walk = `vt-${enter}`;
            router.push(href, { scroll: false });
            await waitForScene(target);
            window.scrollTo({ top: 0 });
          });
          walking.current = { href, skip: () => vt.skipTransition() };
          vt.finished.finally(() => {
            delete html.dataset.vt;
            walking.current = null;
          });
          return;
        }
        go(enter);
        return;
      }

      // Walking sideways: the street pans. Both scenes move together where the browser has view transitions.
      if (dir === "left" || dir === "right") {
        if (vtOk) {
          html.dataset.vt = dir;
          const vt = doc.startViewTransition!(async () => {
            html.dataset.walk = `vt-${dir}`;
            router.push(href, { scroll: false });
            await waitForScene(target);
            window.scrollTo({ top: 0 });
          });
          walking.current = { href, skip: () => vt.skipTransition() };
          vt.finished.finally(() => {
            delete html.dataset.vt;
            walking.current = null;
          });
          return;
        }
        root.animate([{ transform: "none" }, { transform: `translateX(${dir === "left" ? "-100%" : "100%"})` }], { duration: 260, easing: SPRING_UI, fill: "forwards" });
        root.querySelectorAll<HTMLElement>(".plane").forEach((p, i) => p.animate([{ translate: "0 0" }, { translate: `${dir === "left" ? -12 : 12}px 0` }], { duration: 240, delay: (i % 5) * 30, fill: "forwards" }));
        window.setTimeout(() => go(dir), 230);
        return;
      }

      // Galli Walk: press the door, the two leaves swing open, the camera dollies through it.
      const doorEl = from?.querySelector<HTMLElement>("[data-door]") ?? null;
      const r = (doorEl ?? from ?? root).getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      from?.animate([{ transform: "scale(1)" }, { transform: "scale(.97)" }], { duration: 120, fill: "forwards" });
      const leaves = doorLeaves(r);
      leaves.L.animate([{ transform: "rotateY(0)" }, { transform: "rotateY(-104deg)" }], { duration: vtOk ? 420 : 600, delay: 100, easing: EASE_TORAN, fill: "forwards" });
      leaves.R.animate([{ transform: "rotateY(0)" }, { transform: "rotateY(104deg)" }], { duration: vtOk ? 420 : 600, delay: 100, easing: EASE_TORAN, fill: "forwards" });

      if (vtOk) {
        // the door itself grows into the next building's facade (a shared element), while the street
        // behind it dollies toward the door and fades; the next scene's planes land inside the new view
        const shared = !!doorEl && target !== "map" && !/\/window\/[^/]+/.test(href);
        window.setTimeout(() => {
          if (walking.current?.href !== href) {
            // a second tap already jumped to the end state
            leaves.box.remove();
            return;
          }
          html.style.setProperty("--walk-ox", `${cx}px`);
          html.style.setProperty("--walk-oy", `${cy}px`);
          html.dataset.vt = "in";
          if (shared && doorEl) doorEl.style.viewTransitionName = "galli-door";
          let fac: HTMLElement | null = null;
          const vt = doc.startViewTransition!(async () => {
            leaves.box.remove();
            if (doorEl) doorEl.style.viewTransitionName = "";
            html.dataset.walk = "vt-in";
            router.push(href, { scroll: false });
            await waitForScene(target);
            window.scrollTo({ top: 0 });
            fac = document.querySelector<HTMLElement>("#scene-root [data-facade]");
            if (shared && fac) fac.style.viewTransitionName = "galli-door";
          });
          walking.current = { href, skip: () => vt.skipTransition() };
          vt.finished.finally(() => {
            if (fac) fac.style.viewTransitionName = "";
            leaves.box.remove();
            delete html.dataset.vt;
            walking.current = null;
          });
        }, 260);
        return;
      }

      const rr = root.getBoundingClientRect();
      root.style.transformOrigin = `${((cx - rr.left) / rr.width) * 100}% ${((cy - rr.top) / rr.height) * 100}%`;
      root.querySelectorAll<HTMLElement>(".plane-4").forEach((p) => p.animate([{ translate: "0 0" }, { translate: "0 -30px" }], { duration: 600, delay: 120, easing: EASE_TORAN, fill: "forwards" }));
      root.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(1.9)", opacity: 0.15 }], { duration: 600, delay: 120, easing: EASE_TORAN, fill: "forwards" });
      window.setTimeout(() => {
        go("in");
        leaves.box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: "forwards" }).finished.then(() => leaves.box.remove(), () => leaves.box.remove());
      }, 560);
    },
    [router],
  );

  // Walking out (Back): the building you leave shrinks into its door, the leaves close over it, and the
  // previous scene's planes settle. Next swaps the page at once, so a still copy of the old scene does the shrinking.
  useEffect(() => {
    const onPop = () => {
      const html = document.documentElement;
      const root = document.getElementById("scene-root");
      if (!root || !location.pathname.startsWith(`/w/${handle}`)) return;
      const target = sceneOfHref(location.pathname);
      window.dispatchEvent(new CustomEvent("galli-walk", { detail: target }));
      if (calmNow() || saadaNow()) {
        html.dataset.walk = calmNow() ? "calm" : "saada-r";
        return;
      }
      html.dataset.walk = "out";
      window.setTimeout(() => {
        if (html.dataset.walk === "out") delete html.dataset.walk;
      }, 1500);
      const r = root.getBoundingClientRect();
      const ghost = root.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("id");
      ghost.setAttribute("aria-hidden", "true");
      ghost.setAttribute("inert", "");
      ghost.classList.remove("scene-enter", "land");
      const ox = innerWidth / 2 - r.left;
      const oy = innerHeight * 0.45 - r.top;
      Object.assign(ghost.style, { position: "fixed", left: r.left + "px", top: r.top + "px", width: r.width + "px", margin: "0", zIndex: "55", pointerEvents: "none", background: "var(--chalk)", transformOrigin: `${ox}px ${oy}px` });
      document.body.appendChild(ghost);
      const kill = () => ghost.remove();
      ghost.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(.26)", opacity: 1, offset: 0.7 }, { transform: "scale(.2)", opacity: 0 }], { duration: 600, easing: EASE_TORAN, fill: "forwards" }).finished.then(kill, kill);
      window.setTimeout(kill, 1000);
      // the leaves close over the shrinking building, then fade
      const w = Math.min(innerWidth * 0.36, 220);
      const h = w * 1.4;
      const lv = doorLeaves({ left: innerWidth / 2 - w / 2, top: innerHeight * 0.45 - h / 2, width: w, height: h }, 56);
      lv.L.animate([{ transform: "rotateY(-104deg)" }, { transform: "rotateY(0)" }], { duration: 420, delay: 140, easing: EASE_TORAN, fill: "both" });
      lv.R.animate([{ transform: "rotateY(104deg)" }, { transform: "rotateY(0)" }], { duration: 420, delay: 140, easing: EASE_TORAN, fill: "both" });
      lv.box.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.9)" }], { duration: 160, delay: 560, fill: "forwards" }).finished.then(() => lv.box.remove(), () => lv.box.remove());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [handle]);


  return <LaneCtx.Provider value={{ handle, scenes, live, refreshLive, walk }}>{children}</LaneCtx.Provider>;
}

/** A real <a href> that walks instead of jumping. Modifier clicks behave like normal links. */
export function WalkLink({ href, children, className, dir, style, label, onWalk }: { href: string; children: ReactNode; className?: string; dir?: "in" | "left" | "right"; style?: React.CSSProperties; label?: string; onWalk?: () => void }) {
  const { walk } = useLane();
  return (
    <a
      href={href}
      className={className}
      style={style}
      aria-label={label}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        onWalk?.();
        walk(href, e.currentTarget, dir);
      }}
    >
      {children}
    </a>
  );
}

/** Scene root: lands the planes, moves focus to the h1, tilts the planes under the pointer, and listens for swipes. */
export function SceneRoot({ scene, children, className }: { scene: string; children: ReactNode; className?: string }) {
  const { handle, scenes, walk } = useLane();
  const ref = useRef<HTMLDivElement>(null);
  // Before the first paint: take the walk direction off <html> so this scene enters the right way (panning in
  // from the side, settling after Back, crossfading under Calm), then tell a waiting walk that it has arrived.
  useIsoLayoutEffect(() => {
    const html = document.documentElement;
    const how = html.dataset.walk;
    if (ref.current && how) {
      ref.current.dataset.enter = how;
      delete html.dataset.walk;
    }
    window.dispatchEvent(new CustomEvent("galli-scene", { detail: scene }));
  }, [scene]);
  useEffect(() => {
    let from: string | undefined;
    let walked = false;
    try {
      from = sessionStorage.getItem("galli-from") ?? undefined;
      walked = !!sessionStorage.getItem("galli-walk");
      sessionStorage.removeItem("galli-walk");
    } catch {}
    beacon(handle, scene, "view", from && from !== scene ? from : undefined);
    try {
      sessionStorage.setItem("galli-from", scene);
    } catch {}
    if (walked) {
      const h1 = ref.current?.querySelector("h1");
      if (h1) {
        h1.setAttribute("tabindex", "-1");
        h1.focus({ preventScroll: true });
      }
    }
  }, [handle, scene]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const idx = scenes.indexOf(scene);
    const hrefOf = (s: string) => (s === "gate" ? `/w/${handle}` : `/w/${handle}/${s}`);
    let sx = 0;
    let sy = 0;
    let t0 = 0;
    const ts = (e: TouchEvent) => {
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      t0 = Date.now();
    };
    const te = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (Date.now() - t0 > 800) return;
      const target = e.target as HTMLElement;
      if (target.closest("[data-noswipe]")) return;
      if (target.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        const next = dx < 0 ? scenes[idx + 1] : scenes[idx - 1];
        if (next) walk(hrefOf(next), null, dx < 0 ? "left" : "right");
      }
    };
    el.addEventListener("touchstart", ts, { passive: true });
    el.addEventListener("touchend", te, { passive: true });
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || saadaNow() || calmNow()) return;
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      el.querySelectorAll<HTMLElement>(".planes").forEach((p) => {
        p.style.setProperty("--ry", `${(px * 6).toFixed(2)}deg`);
        p.style.setProperty("--rx", `${(-py * 4).toFixed(2)}deg`);
      });
    };
    const leave = () => el.querySelectorAll<HTMLElement>(".planes").forEach((p) => (p.style.cssText = p.style.cssText.replace(/--r[xy]:[^;]+;?/g, "")));
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("touchstart", ts);
      el.removeEventListener("touchend", te);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [scenes, scene, handle, walk]);

  return (
    <div id="scene-root" ref={ref} className={`scene-root scene-enter land ${className ?? ""}`} data-scene={scene}>
      {children}
    </div>
  );
}

/** Live cover lines and status: static text from the render, replaced only if the island says otherwise. */
export function LiveText({ kind, item, fallback, className }: { kind: "line" | "short" | "free" | "stock"; item?: string; fallback: string; className?: string }) {
  const { live } = useLane();
  let text = fallback;
  if (live) {
    if (kind === "line") text = live.status.line;
    if (kind === "short") text = live.status.short;
    if (kind === "free" && live.freeToday !== null) text = live.freeToday === 0 ? "Aaj sab bhar gaya" : `${live.freeToday} slot${live.freeToday > 1 ? "s" : ""} aaj`;
    if (kind === "stock" && item && live.stock[item] !== undefined) text = live.stock[item] <= 0 ? "Aaj khatam" : `${live.stock[item]} bache`;
  }
  return (
    <span className={className} style={{ transition: "opacity 150ms" }} key={text}>
      {text}
    </span>
  );
}

export function OpenDot({ fallback }: { fallback?: boolean } = {}) {
  const { live } = useLane();
  const open = live?.status.open ?? fallback;
  return (
    <span
      aria-hidden="true"
      className="inline-block size-2.5 rounded-full border border-[#1e1b18]"
      style={{ background: open === undefined ? "var(--tin)" : open ? "var(--mint-enamel)" : "var(--sindoor)", boxShadow: open ? "0 0 0 3px color-mix(in srgb, var(--mint-enamel) 40%, transparent)" : undefined }}
    />
  );
}

/** "Remix this building": the building you are standing in, borrowed into a lane you own. Hidden on the cover wall. */
export function RemixBuildingLink() {
  const { handle } = useLane();
  const path = usePathname() ?? "";
  const scene = path.split("/")[3] || "gate";
  if (!["gate", "window", "counter", "menu", "postbox", "notice", "loft", "rooftop"].includes(scene)) return null;
  return (
    <a className="btn" href={`/studio/remix?from=${handle}&scene=${scene}`}>
      Remix this building
    </a>
  );
}

/** Footer toggles: Calm (reduced motion) and Saada (low power), stored per device. */
export function DeviceToggles() {
  const [calm, setCalm] = useState(false);
  const [saada, setSaada] = useState(false);
  useEffect(() => {
    setCalm(document.documentElement.dataset.calm === "1");
    setSaada(document.documentElement.dataset.saada === "1");
    // a long animation frame in the first 3 s turns Saada on for this device
    if (typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) {
      const t0 = performance.now();
      const po = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.duration > 100 && performance.now() - t0 < 3000) {
            let pref: string | null = null;
            try {
              pref = localStorage.getItem("galli-saada");
            } catch {}
            if (pref === null) {
              document.documentElement.dataset.saada = "1";
              setSaada(true);
            }
            po.disconnect();
          }
        }
      });
      po.observe({ type: "long-animation-frame", buffered: true });
      const id = window.setTimeout(() => po.disconnect(), 3000);
      return () => {
        po.disconnect();
        window.clearTimeout(id);
      };
    }
  }, []);
  const set = (k: "calm" | "saada", v: boolean) => {
    const d = document.documentElement.dataset;
    if (v) d[k] = "1";
    else delete d[k];
    try {
      localStorage.setItem(`galli-${k}`, v ? "1" : "0");
    } catch {}
    if (k === "calm") setCalm(v);
    else setSaada(v);
  };
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn toggle" aria-pressed={calm} onClick={() => set("calm", !calm)} title="Calm: kam motion">
        <span className="toggle-led" aria-hidden="true" />
        Calm: {calm ? "chalu" : "band"}
      </button>
      <button type="button" className="btn toggle" aria-pressed={saada} onClick={() => set("saada", !saada)} title="Saada: low-power mode, no filters or tilt">
        <span className="toggle-led" aria-hidden="true" />
        Saada: {saada ? "chalu" : "band"}
      </button>
    </div>
  );
}

export function Beacon({ handle, scene, event }: { handle: string; scene: string; event: string }) {
  useEffect(() => beacon(handle, scene, event), [handle, scene, event]);
  return null;
}

/** Stable per-browser key for idempotent visitor writes. */
export function idemKey() {
  return (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, "");
}
