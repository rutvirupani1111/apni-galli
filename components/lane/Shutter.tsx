"use client";
// The shutter that tells the truth. Toranika's door mechanics, kept exactly: overflow is locked only while it
// is down, the button takes focus without scrolling, and a click, Enter/Space/ArrowDown/PageDown/End, a wheel
// (deltaY > 4) or an upward swipe (> 24 px) lifts it. Listeners are passive and go away on open.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { calmNow, saadaNow, useLane } from "./client";

const EASE = "cubic-bezier(.65,0,.35,1)";
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function Shutter({ sign, toran, initialLine, initialOpen, asof, chit, name }: { sign: ReactNode; toran: ReactNode; initialLine: string; initialOpen: boolean; asof: string; chit: ReactNode; name: string }) {
  const { handle, live } = useLane();
  const [state, setState] = useState<"closed" | "opening" | "open">("closed");
  const [slotOpen, setSlotOpen] = useState(false);
  const openedRef = useRef(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const ribsRef = useRef<HTMLDivElement>(null);
  const toranRef = useRef<HTMLDivElement>(null);
  const signRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const line = live?.status.line ?? initialLine;
  const isOpen = live ? live.status.open : initialOpen;

  // in-lane navigation back to the Gate does not replay; a new visit does. A layout effect, so a walk's
  // view transition never captures a shutter that is about to vanish.
  useIsoLayoutEffect(() => {
    try {
      if (sessionStorage.getItem(`galli-seen-${handle}`) === "1" && sessionStorage.getItem("galli-from")) {
        openedRef.current = true;
        setState("open");
      }
    } catch {}
  }, [handle]);

  const open = useCallback(() => {
    if (openedRef.current) return;
    openedRef.current = true;
    setState("opening");
    try {
      sessionStorage.setItem(`galli-seen-${handle}`, "1");
    } catch {}
    const done = () => {
      setState("open");
      const h1 = document.querySelector<HTMLElement>("#scene-root h1");
      if (h1) {
        h1.setAttribute("tabindex", "-1");
        h1.focus({ preventScroll: true });
      }
    };
    const root = rootRef.current;
    if (!root) return done();
    if (calmNow() || saadaNow()) {
      root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" }).finished.then(done, done);
      return;
    }
    bodyRef.current?.animate([{ transform: "translateY(0)" }, { transform: "translateY(-100%)" }], { duration: 900, easing: EASE, fill: "forwards" });
    ribsRef.current?.animate([{ transform: "scaleY(1)" }, { transform: "scaleY(.35)" }], { duration: 900, easing: EASE, fill: "forwards" });
    toranRef.current?.animate([{ transform: "translateY(0)" }, { transform: "translateY(-110%)" }], { duration: 900, delay: 150, easing: EASE, fill: "forwards" });
    // the signboard rises into the sticky header (shared element, approximated with a FLIP to the header sign)
    const target = document.getElementById("header-sign")?.getBoundingClientRect();
    const from = signRef.current?.getBoundingClientRect();
    if (target && from && signRef.current) {
      const dx = target.left + target.width / 2 - (from.left + from.width / 2);
      const dy = target.top + target.height / 2 - (from.top + from.height / 2);
      const s = Math.max(0.2, target.width / from.width);
      signRef.current.animate(
        [
          { transform: "translate(0,0) scale(1)", opacity: 1 },
          { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0.2 },
        ],
        { duration: 500, delay: 400, easing: EASE, fill: "forwards" },
      );
    }
    root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, delay: 900, fill: "forwards" }).finished.then(done, done);
  }, [handle]);

  useEffect(() => {
    const replay = () => {
      openedRef.current = false;
      window.scrollTo({ top: 0 });
      setSlotOpen(false);
      setState("closed");
    };
    window.addEventListener("galli-replay-shutter", replay);
    return () => window.removeEventListener("galli-replay-shutter", replay);
  }, []);

  useEffect(() => {
    if (state !== "closed" || slotOpen) return;
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    btnRef.current?.focus({ preventScroll: true });
    let touchY = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY > 4) open();
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]")) return;
      if (["ArrowDown", "PageDown", " ", "Enter", "End"].includes(e.key)) {
        if (t.closest("button") && t !== btnRef.current && (e.key === "Enter" || e.key === " ")) return;
        e.preventDefault();
        open();
      }
    };
    const onTs = (e: TouchEvent) => (touchY = e.touches[0].clientY);
    const onTm = (e: TouchEvent) => {
      if (touchY - e.touches[0].clientY > 24) open();
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("touchstart", onTs, { passive: true });
    window.addEventListener("touchmove", onTm, { passive: true });
    return () => {
      html.style.overflow = prev;
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("touchstart", onTs);
      window.removeEventListener("touchmove", onTm);
    };
  }, [state, open, slotOpen]);

  useEffect(() => {
    if (!slotOpen) return;
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = prev;
    };
  }, [slotOpen]);

  if (state === "open") return null;

  return (
    <div ref={rootRef} role="dialog" aria-modal="true" aria-label={`${name}: shutter`} className="fixed inset-0 z-[70] overflow-hidden" style={{ background: "var(--chalk)" }}>
      <div className="absolute inset-0" style={{ background: "linear-gradient(var(--sky-1), var(--sky-2))" }} />
      {/* the shutter box and the shutter itself */}
      <div className="absolute inset-x-0 top-[30vh] bottom-0">
        <div className="absolute inset-x-0 -top-5 h-6 border-y-2 border-[#1e1b18]" style={{ background: "color-mix(in srgb, var(--tin) 45%, #1e1b18)" }} />
        <div ref={bodyRef} className="absolute inset-0 will-change-transform">
          <div
            ref={ribsRef}
            className="absolute inset-0 origin-top"
            style={{
              backgroundColor: "color-mix(in srgb, var(--tin) 88%, #fff)",
              backgroundImage:
                "repeating-linear-gradient(to bottom, rgba(255,244,224,.35) 0 2px, transparent 2px 7px, color-mix(in srgb, var(--tin) 30%, #1e1b18) 7px 8.6px, transparent 8.6px 15px, color-mix(in srgb, var(--tin) 30%, #1e1b18) 15px 16.6px, transparent 16.6px 23px, color-mix(in srgb, var(--tin) 30%, #1e1b18) 23px 24px)",
            }}
          />
          <div className="relative flex h-full flex-col items-center px-5 pt-[6vh] text-center">
            <p className="mono rounded px-2 py-0.5 uppercase text-[#1e1b18]" style={{ background: "color-mix(in srgb, var(--chalk) 70%, transparent)" }} data-asof={asof}>
              {isOpen ? "Shutter neeche hai, dukaan khuli hai" : "Shutter neeche hai"}
            </p>
            <p
              key={line}
              className="shutter-line sign mt-3 max-w-[18ch] text-[clamp(2rem,8.5vw,4.4rem)] leading-[1.02] text-[#1e1b18] [text-shadow:0_2px_0_rgba(255,244,224,.6)]"
              aria-live="polite"
              style={{ animation: line !== initialLine ? "fade-in 150ms ease-out both" : undefined }}
            >
              {line}
            </p>

            {/* the letterbox: its slot IS the enquiry chit */}
            <div className="shutter-slot relative mt-[4vh] w-full max-w-md">
              {!slotOpen ? (
                <button type="button" onClick={() => setSlotOpen(true)} className="group mx-auto flex min-h-11 w-56 flex-col items-center" aria-expanded="false">
                  <span className="block h-3 w-full rounded-full border-2 border-[#1e1b18] bg-[#1e1b18]" />
                  <span className="mono mt-2 rounded bg-[#1e1b18] px-2 py-1 text-[var(--haldi)] transition-transform group-active:scale-95">Chit daalo</span>
                </button>
              ) : (
                <div className="slot-grow max-h-[52vh] overflow-y-auto text-left" data-noswipe>
                  {chit}
                  <button type="button" className="btn mt-3" onClick={() => setSlotOpen(false)}>
                    Band karo
                  </button>
                </div>
              )}
            </div>

            {!slotOpen && (
              <div className="shutter-lift mt-auto mb-[max(7vh,52px)] flex flex-col items-center pt-3">
                <button ref={btnRef} type="button" onClick={open} className="cta" style={{ background: "#1e1b18", color: "var(--haldi)" }}>
                  Shutter uthao
                  <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true">
                    <path d="M10 16V4m0 0-5 5m5-5 5 5" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
                  </svg>
                </button>
                <p className="mono mt-2 text-[#1e1b18]/75">scroll, swipe up, or press Enter</p>
              </div>
            )}
          </div>
          {/* bottom rail with padlock hasp: the lock hangs on it only while the shop is shut */}
          <div className="absolute inset-x-0 bottom-0 h-4 border-t-2 border-[#1e1b18]" style={{ background: "color-mix(in srgb, var(--tin) 45%, #1e1b18)" }}>
            <svg viewBox="0 0 44 34" className={`shutter-hasp absolute bottom-1 left-1/2 h-[34px] w-11 -translate-x-1/2 ${slotOpen ? "hidden" : ""}`} aria-hidden="true">
              <rect x="6" y="4" width="32" height="12" rx="2" fill="color-mix(in srgb, var(--tin) 70%, #1e1b18)" stroke="#1e1b18" strokeWidth="1.5" />
              <circle cx="11" cy="10" r="1.6" fill="#1e1b18" />
              <circle cx="33" cy="10" r="1.6" fill="#1e1b18" />
              <path d="M17 16 v-5 a5 5 0 0 1 10 0 v5" fill="none" stroke="#1e1b18" strokeWidth="2.6" />
              {!isOpen && (
                <g className="padlock">
                  <path d="M17.5 21 v-4 a4.5 4.5 0 0 1 9 0 v4" fill="none" stroke="#77736b" strokeWidth="2.4" />
                  <rect x="14" y="20" width="16" height="13" rx="2" fill="#c9962e" stroke="#7a5414" strokeWidth="1.5" />
                  <circle cx="22" cy="25.5" r="1.7" fill="#1e1b18" />
                  <path d="M22 26.5 v3" stroke="#1e1b18" strokeWidth="1.4" strokeLinecap="round" />
                </g>
              )}
            </svg>
          </div>
        </div>
      </div>
      <div ref={signRef} className="absolute inset-x-0 top-[12vh] mx-auto w-[min(92vw,560px)]" aria-hidden="true">
        {sign}
      </div>
      <div ref={toranRef} className="pointer-events-none absolute inset-x-0 top-0 h-[13vh] min-h-20">
        {toran}
      </div>
    </div>
  );
}

export function ReplayShutterButton({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event("galli-replay-shutter"))} aria-label="Shutter phir se dikhao">
      {children}
    </button>
  );
}
