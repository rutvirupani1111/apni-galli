"use client";
// Small visitor islands. No animation library: CSS and the View Transitions API keep the visitor bundle small.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type VT = { finished: Promise<void>; skipTransition: () => void };
type DocVT = Document & { startViewTransition?: (cb: () => Promise<void> | void) => VT };

/** The page a lane link points at: /w/<handle>/<scene>/... ("gate" for the lane root). */
const sceneOfHref = (href: string) => href.split(/[?#]/)[0].split("/")[3] || "gate";

/** Resolves when the next page has mounted (SceneRoot announces itself), or after ms, so a slow network never
 *  holds the old page frozen. */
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

export type LiveState = {
  status: { open: boolean; line: string; short: string; reason: string };
  freeToday: number | null;
  /** bookable times left today before any booking is counted: 0 means the day is over or notice rules it out */
  todayTotal?: number | null;
  nextFree?: string | null;
  stock: Record<string, number>;
  days?: string[];
  asof: string;
};

type Ctx = {
  handle: string;
  tz: string;
  scenes: string[]; // gate first
  live: LiveState | null;
  refreshLive: () => void;
  walk: (href: string) => void;
};
const LaneCtx = createContext<Ctx | null>(null);
export const useLane = () => useContext(LaneCtx)!;

export const SPRING_UI = "linear(0.001, 0.027, 0.078, 0.147, 0.239, 0.324, 0.408, 0.49, 0.568, 0.639, 0.714, 0.77, 0.819, 0.861, 0.896, 0.926, 0.95, 0.972, 0.987, 0.998, 1.007, 1.013, 1.017, 1.019, 1.02, 1.02, 1.019, 1.018, 1.017, 1.015, 1.013, 1.011, 1)";

export function calmNow() {
  if (typeof window === "undefined") return false;
  return document.documentElement.dataset.calm === "1" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
export function saadaNow() {
  return typeof document !== "undefined" && document.documentElement.dataset.saada === "1";
}

/** Bring a result into view just under the sticky header, when the form above it has shrunk away and left
 *  the visitor looking at the footer. Returns true if it had to move. */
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
    /* analytics never breaks the page */
  }
}

export function LaneProvider({ handle, tz, scenes, children }: { handle: string; tz: string; scenes: string[]; children: ReactNode }) {
  const router = useRouter();
  const [live, setLive] = useState<LiveState | null>(null);
  const walking = useRef<{ href: string; skip?: () => void } | null>(null);

  const refreshLive = useCallback(() => {
    if (document.visibilityState === "hidden") return;
    fetch(`/api/w/${handle}/live`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setLive(j))
      .catch(() => {});
  }, [handle]);

  useEffect(() => {
    // the live island loads after first paint, and again when the visitor comes back to the tab
    const id = window.requestIdleCallback ? window.requestIdleCallback(refreshLive, { timeout: 1500 }) : window.setTimeout(refreshLive, 400);
    const vis = () => document.visibilityState === "visible" && refreshLive();
    document.addEventListener("visibilitychange", vis);
    // the pages are CDN-cached, so fetching them ahead makes every tap in the nav instant; not on a data saver
    // or a 2G line, where it would spend the visitor's data on pages they may never open
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const thin = !!conn && (!!conn.saveData || /2g/.test(conn.effectiveType ?? ""));
    const prefetch = () => !thin && scenes.forEach((s) => router.prefetch(s === "gate" ? `/w/${handle}` : `/w/${handle}/${s}`));
    const pid = window.requestIdleCallback ? window.requestIdleCallback(prefetch, { timeout: 4000 }) : window.setTimeout(prefetch, 2000);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      if (window.cancelIdleCallback) {
        window.cancelIdleCallback(id as number);
        window.cancelIdleCallback(pid as number);
      } else {
        window.clearTimeout(id as number);
        window.clearTimeout(pid as number);
      }
    };
  }, [refreshLive, router, scenes, handle]);

  const walk = useCallback(
    (href: string) => {
      const html = document.documentElement;
      if (walking.current) {
        // a second tap while the page changes jumps straight to the end
        const cur = walking.current;
        walking.current = null;
        cur.skip?.();
        router.push(cur.href, { scroll: false });
        return;
      }
      const target = sceneOfHref(href);
      const doc = document as DocVT;
      // a short crossfade where the browser has view transitions and motion is welcome; otherwise a plain change
      if (typeof doc.startViewTransition !== "function" || calmNow()) {
        router.push(href);
        return;
      }
      html.dataset.vt = "fade";
      const vt = doc.startViewTransition(async () => {
        router.push(href, { scroll: false });
        await waitForScene(target);
        window.scrollTo({ top: 0 });
      });
      walking.current = { href, skip: () => vt.skipTransition() };
      vt.finished.finally(() => {
        delete html.dataset.vt;
        walking.current = null;
      });
    },
    [router],
  );

  return <LaneCtx.Provider value={{ handle, tz, scenes, live, refreshLive, walk }}>{children}</LaneCtx.Provider>;
}

/** A real <a href> that changes page with a short crossfade. Modifier clicks behave like normal links. */
export function WalkLink({ href, children, className, style, label, onWalk, ariaCurrent }: { href: string; children: ReactNode; className?: string; style?: React.CSSProperties; label?: string; onWalk?: () => void; ariaCurrent?: "page" }) {
  const { walk } = useLane();
  return (
    <a
      href={href}
      className={className}
      style={style}
      aria-label={label}
      aria-current={ariaCurrent}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        onWalk?.();
        walk(href);
      }}
    >
      {children}
    </a>
  );
}

/** Page root: counts the view and moves focus to the h1 after an in-site page change. */
export function SceneRoot({ scene, children, className }: { scene: string; children: ReactNode; className?: string }) {
  const { handle } = useLane();
  const ref = useRef<HTMLDivElement>(null);
  useIsoLayoutEffect(() => {
    window.dispatchEvent(new CustomEvent("galli-scene", { detail: scene }));
  }, [scene]);
  useEffect(() => {
    let from: string | undefined;
    try {
      from = sessionStorage.getItem("galli-from") ?? undefined;
      sessionStorage.setItem("galli-from", scene);
    } catch {}
    beacon(handle, scene, "view", from && from !== scene ? from : undefined);
    // after a tap in the nav, a screen reader starts at the new page's heading
    if (from && from !== scene) {
      const h1 = ref.current?.querySelector("h1");
      if (h1) {
        h1.setAttribute("tabindex", "-1");
        h1.focus({ preventScroll: true });
      }
    }
  }, [handle, scene]);

  return (
    <div id="scene-root" ref={ref} className={`scene-root ${className ?? ""}`} data-scene={scene}>
      {children}
    </div>
  );
}

/** "Fri, 4 pm" in the shop's zone. */
function shortWhen(iso: string, tz: string) {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short" }).format(d);
  const t = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d).replace(":00", "").replace(" AM", " am").replace(" PM", " pm");
  return `${day}, ${t}`;
}

/** Free times today, said plainly: how many are left, or when the next one is. */
export function freeLine(l: LiveState, tz: string): string | null {
  if (l.freeToday === null) return null;
  if (l.freeToday > 0) return `${l.freeToday} ${l.freeToday === 1 ? "time" : "times"} open today`;
  const next = l.nextFree ? ` Next open time: ${shortWhen(l.nextFree, tz)}.` : "";
  return (l.todayTotal ?? 0) > 0 ? `Fully booked today.${next}` : `No more times today.${next}`;
}

/** Live lines and status: static text from the render, replaced only if the island says otherwise. */
export function LiveText({ kind, item, fallback, className }: { kind: "line" | "short" | "free" | "stock"; item?: string; fallback: string; className?: string }) {
  const { live, tz } = useLane();
  let text = fallback;
  if (live) {
    if (kind === "line") text = live.status.line;
    if (kind === "short") text = live.status.short;
    if (kind === "free") text = freeLine(live, tz) ?? fallback;
    if (kind === "stock" && item && live.stock[item] !== undefined) text = live.stock[item] <= 0 ? "Sold out today" : `${live.stock[item]} left today`;
  }
  return (
    <span className={className} style={{ transition: "opacity 150ms" }} key={text}>
      {text}
    </span>
  );
}

/** Open or closed, in one sentence; when closed, what the visitor can still do. Live once the island answers. */
export function StatusPill({ fallback, stillCan }: { fallback: { open: boolean; line: string; reason: string }; stillCan: string }) {
  const { live } = useLane();
  const s = live?.status ?? fallback;
  const tail = stillCan && !s.open && s.reason !== "no-hours" ? ` ${stillCan}` : "";
  return (
    <p className="status-pill mt-5 inline-flex w-fit max-w-full items-start gap-2.5 rounded-md border-2 border-[var(--soot)] px-3 py-2" data-open={s.open ? "1" : "0"}>
      <OpenDot fallback={fallback.open} />
      <span key={s.line} className={live && live.status.line !== fallback.line ? "status-swap" : ""}>
        {s.line}
        {tail}
      </span>
    </p>
  );
}

export function OpenDot({ fallback }: { fallback?: boolean } = {}) {
  const { live } = useLane();
  const open = live?.status.open ?? fallback;
  return (
    <span
      aria-hidden="true"
      className="inline-block size-2.5 shrink-0 rounded-full border border-[#1e1b18]"
      style={{ background: open === undefined ? "var(--tin)" : open ? "#2f9e6e" : "var(--sindoor)" }}
    />
  );
}

/** Footer display settings, stored per device: Reduce motion, and Simple view (no tilt or filters, for older phones). */
export function DeviceToggles() {
  const [calm, setCalm] = useState(false);
  const [saada, setSaada] = useState(false);
  useEffect(() => {
    setCalm(document.documentElement.dataset.calm === "1");
    setSaada(document.documentElement.dataset.saada === "1");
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
    <details className="display-settings">
      <summary className="tap cursor-pointer underline">Display settings</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn toggle" aria-pressed={calm} onClick={() => set("calm", !calm)}>
          <span className="toggle-led" aria-hidden="true" />
          Reduce motion
        </button>
        <button type="button" className="btn toggle" aria-pressed={saada} onClick={() => set("saada", !saada)}>
          <span className="toggle-led" aria-hidden="true" />
          Simple view
        </button>
      </div>
    </details>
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
