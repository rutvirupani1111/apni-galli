"use client";
// The Rooftop map for a lane whose owner has pinned their door. Nothing map-related loads until the visitor
// taps "Raasta dekho": no tiles, no MapLibre chunk, no geocoding (the owner placed the pin once, so visitors
// never call Nominatim). Directions are plain links that hand over to Google Maps or the phone's map app, so
// they work before the tap, without WebGL, and with the page's geolocation switched off.
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { MapPin } from "@/lib/doc";
import { directionLinks, pinText } from "@/lib/mappin";
import { hasWebGL2 } from "@/components/map/load";
import { beacon } from "./client";

const RaastaCanvas = dynamic(() => import("./RaastaCanvas"), { ssr: false, loading: () => null });

type State = "idle" | "loading" | "shown" | "fallback";
const V = (n: string) => `var(--${n})`;
const mix = (a: string, pct: number, b: string) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;

/** A hand-drawn street corner on paper: the folded map before the tap, and the card when no map can be drawn. */
function PaintedStreets() {
  const block = { fill: mix(V("tin"), 48, V("chalk")), stroke: mix(V("soot"), 30, V("chalk")), strokeWidth: 1 };
  return (
    <svg viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" aria-hidden="true" focusable="false">
      <rect width="400" height="240" style={{ fill: mix(V("chalk"), 90, V("marigold")) }} />
      <path d="M318 -4 C 330 40 372 58 404 52 L 404 -4 Z" style={{ fill: mix(V("peacock"), 34, V("chalk")) }} />
      <path d="M-4 196 C 40 182 70 204 96 244 L -4 244 Z" style={{ fill: mix(V("mint-enamel"), 46, V("chalk")) }} />
      {[
        [26, 22, 58, 36],
        [96, 18, 44, 52],
        [150, 30, 40, 34],
        [232, 16, 52, 40],
        [244, 70, 34, 30],
        [30, 76, 46, 34],
        [104, 88, 70, 26],
        [232, 176, 60, 34],
        [304, 168, 54, 46],
        [128, 178, 48, 40],
        [300, 92, 64, 28],
      ].map(([x, y, w, h], i) => (
        <rect key={i} x={x} y={y} width={w} height={h} rx="1.5" style={block} />
      ))}
      {/* the main road: two ink edges with paper between */}
      <path d="M-10 150 C 110 138 270 162 410 144" fill="none" style={{ stroke: V("soot") }} strokeWidth="17" strokeLinecap="round" />
      <path d="M-10 150 C 110 138 270 162 410 144" fill="none" style={{ stroke: V("chalk") }} strokeWidth="12.5" strokeLinecap="round" />
      {/* the gallis: single pen lines */}
      <path d="M214 -6 C 207 50 216 100 209 146" fill="none" style={{ stroke: mix(V("soot"), 62, V("chalk")) }} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M209 156 C 203 190 212 214 206 246" fill="none" style={{ stroke: mix(V("soot"), 62, V("chalk")) }} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M86 -6 C 92 40 82 96 90 142" fill="none" style={{ stroke: mix(V("soot"), 62, V("chalk")) }} strokeWidth="2" strokeLinecap="round" />
      <path d="M214 62 C 260 64 300 58 404 76" fill="none" style={{ stroke: mix(V("soot"), 62, V("chalk")) }} strokeWidth="2" strokeLinecap="round" />
      <path d="M90 64 C 130 70 170 60 212 66" fill="none" style={{ stroke: mix(V("soot"), 62, V("chalk")) }} strokeWidth="1.6" strokeDasharray="4 4" strokeLinecap="round" />
    </svg>
  );
}

function LandmarkSign({ name, note }: { name: string; note?: string }) {
  return (
    <div className="tin pointer-events-none absolute left-2 top-2 z-10 max-w-[78%] rounded-[4px] px-3 py-1.5" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
      <p className="sign text-base leading-tight">{name}</p>
      {note && <p className="text-[0.8rem] leading-snug">{note}</p>}
    </div>
  );
}

export function RaastaMap({ pin, name, handle, marker }: { pin: MapPin; name: string; handle: string; marker: ReactNode }) {
  const [state, setState] = useState<State>("idle");
  const [os, setOs] = useState<"android" | "ios" | "other">("android");
  const tpl = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const links = directionLinks(pin, name);

  useEffect(() => {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    setOs(/Android/i.test(ua) ? "android" : ios ? "ios" : "other");
  }, []);

  // the marker is the lane's own gate, rendered on the server; MapLibre gets a fresh copy of it
  const makeMarker = useCallback(() => (tpl.current?.firstElementChild?.cloneNode(true) as HTMLElement | null) ?? null, []);

  const open = () => {
    beacon(handle, "rooftop", "cta_click");
    setState(hasWebGL2() ? "loading" : "fallback");
    frame.current?.focus();
  };

  return (
    <div className="flex flex-col gap-3">
      <div ref={tpl} hidden>
        {marker}
      </div>
      <div ref={frame} tabIndex={-1} role="region" aria-label={`${name}: raasta`} className="map-frame relative h-72 overflow-hidden rounded-md border-2 border-[var(--soot)] outline-none sm:h-96" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
        {(state === "idle" || state === "loading" || state === "fallback") && <PaintedStreets />}
        <LandmarkSign name={name} note={pin.note} />
        {(state === "loading" || state === "shown") && (
          <div className="absolute inset-0" style={{ opacity: state === "shown" ? 1 : 0, transition: "opacity 220ms ease-out" }}>
            <RaastaCanvas pin={pin} name={name} makeMarker={makeMarker} onReady={() => setState("shown")} onFail={() => setState("fallback")} />
          </div>
        )}
        {state === "idle" && (
          <div className="absolute inset-0 grid place-items-center">
            <button type="button" className="cta" onClick={open}>
              Raasta dekho
            </button>
          </div>
        )}
        {state === "loading" && (
          <p role="status" className="mono absolute inset-x-0 bottom-3 text-center text-xs">
            Naksha bichha rahe hain…
          </p>
        )}
        {state === "fallback" && (
          <>
            {/* the painted card: the gate stands on the drawn corner, the buttons below still lead to the door */}
            <div className="pointer-events-none absolute left-1/2 top-[62%] -translate-x-1/2 -translate-y-full" aria-hidden="true">
              {marker}
            </div>
            <p role="status" className="mono absolute inset-x-2 bottom-2 rounded bg-[var(--chalk)] px-2 py-1 text-center text-xs" style={{ opacity: 0.94 }}>
              Is phone pe naksha nahi khul paya. Neeche ke button se raasta milega.
            </p>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <a className="cta" href={links.google} target="_blank" rel="noreferrer" onClick={() => beacon(handle, "rooftop", "cta_click")}>
          Google Maps mein raasta
        </a>
        {os !== "other" && (
          <a className="btn" href={os === "ios" ? links.apple : links.geo} onClick={() => beacon(handle, "rooftop", "cta_click")}>
            Map app mein kholo
          </a>
        )}
        <a className="mono inline-flex min-h-11 items-center text-sm underline" href={links.osm} target="_blank" rel="noreferrer">
          OpenStreetMap pe kholo
        </a>
      </div>
      <p className="mono text-xs text-[var(--muted)]">Pin: {pinText(pin)}</p>
    </div>
  );
}
