"use client";
// "Dukaan ka pin lagao": the owner drags a brass pin onto their own door, once. The typed locality is looked up
// on Nominatim from the owner's browser only to centre the map (at most one request a second, and only when
// asked), so visitors never trigger a lookup. The pin and the landmark line go into the draft's contact and
// reach visitors with the next publish.
import { useEffect, useRef, useState } from "react";
import type { Map as MLMap, Marker } from "maplibre-gl";
import type { MapPin } from "@/lib/doc";
import { galliStyle, inkFrom } from "@/lib/mapstyle";
import { parseLatLon, pinText, round6 } from "@/lib/mappin";
import { hasWebGL2, loadMaplibre, MAP_LOCALE, readTokens } from "@/components/map/load";

type Spot = { lat: number; lon: number };

const BRASS_PIN = `<svg viewBox="0 0 34 48" width="34" height="48" aria-hidden="true" focusable="false">
  <path d="M17 46 L17 26" stroke="#7a5414" stroke-width="3" stroke-linecap="round"/>
  <circle cx="17" cy="14" r="12" fill="#c9962e" stroke="#7a5414" stroke-width="2.5"/>
  <circle cx="17" cy="14" r="5" fill="#fff4e0" stroke="#7a5414" stroke-width="1.5"/>
  <path d="M10 8 q4 -4 9 -3" stroke="#fff4e0" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".7"/>
</svg>`;

let lastLookup = 0;
/** One Nominatim search, spaced at least 1.1 s from the previous one (their usage policy is 1 a second). */
async function lookup(q: string): Promise<Spot | null> {
  const wait = 1100 - (Date.now() - lastLookup);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastLookup = Date.now();
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`, { headers: { Accept: "application/json" } });
  if (!r.ok) return null;
  const j = (await r.json()) as { lat: string; lon: string }[];
  const lat = Number(j[0]?.lat);
  const lon = Number(j[0]?.lon);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

export default function PinPicker({ initial, query, onSave, onClose }: { initial?: MapPin; query: string; onSave: (pin: MapPin | undefined) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Spot | null>(initial ? { lat: initial.lat, lon: initial.lon } : null);
  // a pin that only sits where the search landed is the mohalla, not the door: saving waits for a drag or a tap
  const [moved, setMoved] = useState(!!initial);
  const [note, setNote] = useState(initial?.note ?? "");
  const [q, setQ] = useState(query);
  const [mode, setMode] = useState<"loading" | "map" | "manual">("loading");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState(initial ? pinText(initial) : "");

  const place = (s: Spot, byHand: boolean) => {
    const p = { lat: round6(s.lat), lon: round6(s.lon) };
    setSpot(p);
    setTyped(pinText(p));
    if (byHand) setMoved(true);
    marker.current?.setLngLat([p.lon, p.lat]);
  };

  const search = async (text: string, first = false) => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setMsg("Searching…");
    try {
      const hit = await lookup(text.trim());
      if (!hit) {
        setMsg(first ? "Your area was not found. Drag the map to your place, or change the search text above." : "That place was not found. Try writing it a little differently, for example 'Paldi, Ahmedabad'.");
        return;
      }
      setMsg("Found your area. Now drag the pin to your door.");
      map.current?.jumpTo({ center: [hit.lon, hit.lat], zoom: 16 });
      if (!moved || !spot) place(hit, false);
    } catch {
      setMsg("No internet connection. Drag the map to find your place.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    dialog.current?.focus();
    if (!hasWebGL2()) {
      setMode("manual");
      return;
    }
    let alive = true;
    loadMaplibre().then(
      (ml) => {
        const el = box.current;
        if (!alive || !el) return;
        const start = initial ? { lat: initial.lat, lon: initial.lon } : null;
        let m: MLMap;
        try {
          m = new ml.Map({
            container: el,
            style: galliStyle(inkFrom(readTokens(el))),
            center: start ? [start.lon, start.lat] : [78.9, 22.6],
            zoom: start ? 17 : 4,
            maxZoom: 19,
            dragRotate: false,
            pitchWithRotate: false,
            touchPitch: false,
            fadeDuration: 0,
            pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
            attributionControl: { compact: true },
            locale: { ...MAP_LOCALE, "Marker.Title": "Your shop" },
          });
        } catch {
          setMode("manual");
          return;
        }
        map.current = m;
        m.touchZoomRotate.disableRotation();
        m.keyboard.disableRotation();
        m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        const pinEl = document.createElement("div");
        pinEl.className = "map-pin-brass";
        pinEl.innerHTML = BRASS_PIN;
        const mk = new ml.Marker({ element: pinEl, anchor: "bottom", draggable: true }).setLngLat(start ? [start.lon, start.lat] : [78.9, 22.6]);
        mk.on("dragend", () => {
          const ll = mk.getLngLat();
          place({ lat: ll.lat, lon: ll.lng }, true);
        });
        marker.current = mk;
        if (start) mk.addTo(m);
        // a tap on the map moves the pin there: easier than dragging a small pin with a thumb
        m.on("click", (e) => {
          if (!mk.getElement().isConnected) mk.addTo(m);
          place({ lat: e.lngLat.lat, lon: e.lngLat.lng }, true);
        });
        m.on("error", () => {
          if (!m.loaded()) setMsg("The map did not load fully. Check your connection, or type the location numbers below.");
        });
        m.once("load", () => {
          if (!alive) return;
          setMode("map");
          // centre on the typed locality once; the pin waits there until the owner moves it to the door
          if (!start && query.trim()) search(query, true);
        });
      },
      () => setMode("manual"),
    );
    return () => {
      alive = false;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
    // the map is built once per opening of the sheet
  }, []);

  // the search result places the pin; make sure it is on the map once there is a spot
  useEffect(() => {
    if (spot && map.current && marker.current && !marker.current.getElement().isConnected) marker.current.setLngLat([spot.lon, spot.lat]).addTo(map.current);
  }, [spot]);

  const centre = () => {
    const c = map.current?.getCenter();
    if (c) place({ lat: c.lat, lon: c.lng }, true);
  };

  const fromTyped = (v: string) => {
    setTyped(v);
    const p = parseLatLon(v);
    if (!p) return;
    place(p, true);
    const m = map.current;
    if (m) m.jumpTo({ center: [p.lon, p.lat], zoom: Math.max(m.getZoom(), 17) });
  };

  const canSave = !!spot && moved;
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-end bg-black/40 sm:place-items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-title"
      // the editor's single-key shortcuts (R rerolls, U undoes) must not fire while the owner works the map
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <div ref={dialog} tabIndex={-1} className="flex max-h-[100dvh] w-full max-w-2xl flex-col gap-3 overflow-y-auto rounded-t-md border-2 border-[var(--soot)] bg-[var(--chalk)] p-4 outline-none sm:rounded-md sm:p-5" style={{ boxShadow: "var(--shadow-paper)" }}>
        <div>
          <h2 id="pin-title" className="sign text-2xl">
            Put your shop on the map
          </h2>
          <p className="text-sm">The map opens at your area. Drag the pin to your door, or tap the map where your door is. Customers see this spot and your landmark.</p>
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            search(q);
          }}
        >
          <label className="sr-only" htmlFor="pin-q">
            Mohalla ya area
          </label>
          <input id="pin-q" className="input min-w-0 flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Paldi, Ahmedabad" maxLength={120} disabled={mode === "manual"} />
          <button className="btn shrink-0" disabled={busy || mode === "manual"}>
            Dhoondho
          </button>
        </form>
        {msg && (
          <p role="status" className="mono text-xs">
            {msg}
          </p>
        )}
        {mode !== "manual" ? (
          <div className="map-frame relative h-[46vh] min-h-64 overflow-hidden rounded-md border-2 border-[var(--soot)]">
            <div ref={box} className="absolute inset-0" />
            {mode === "loading" && (
              <p role="status" className="mono absolute inset-0 grid place-items-center text-sm">
                Loading the map…
              </p>
            )}
          </div>
        ) : (
          <div className="rounded-md border-2 border-dashed border-[var(--soot)] p-3 text-sm">
            <p className="font-semibold">The map cannot run in this browser.</p>
            <p className="mt-1">In Google Maps, press and hold on your shop. Copy the numbers that appear at the top (like 23.022505, 72.571362) and paste them here.</p>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-sm">
            Location (numbers)
            <input className="input mono w-full" value={typed} onChange={(e) => fromTyped(e.target.value)} placeholder="23.022505, 72.571362" inputMode="decimal" />
          </label>
          {mode === "map" && (
            <button type="button" className="btn" onClick={centre}>
              Put the pin in the middle of the map
            </button>
          )}
        </div>
        <label className="text-sm">
          Landmark that customers will see
          <input className="input w-full" value={note} onChange={(e) => setNote(e.target.value.slice(0, 80))} maxLength={80} placeholder="Opposite the Hanuman temple, blue gate" />
        </label>
        {spot && !moved && <p className="text-sm text-[var(--sindoor-ink)]">The pin is in the middle of your area. Move it to your door, then save it.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="cta" disabled={!canSave} onClick={() => spot && onSave({ lat: spot.lat, lon: spot.lon, ...(note.trim() ? { note: note.trim() } : {}) })}>
            Save this location
          </button>
          {initial && (
            <button type="button" className="btn" onClick={() => onSave(undefined)}>
              Remove the pin
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="text-sm text-[var(--muted)]">After you save it, publish your website so customers see it. Map: OpenFreeMap, with OpenStreetMap data.</p>
      </div>
    </div>
  );
}
