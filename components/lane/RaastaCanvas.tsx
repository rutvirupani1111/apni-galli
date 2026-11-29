"use client";
// The live map behind "Raasta dekho". Loaded with next/dynamic only after the tap; MapLibre itself and its CSS
// come in through loadMaplibre(). Any failure (no WebGL2, a GPUInitializationError, the worker or the tiles not
// loading within 15 seconds) hands back to RaastaMap, which shows the painted card with the same buttons.
import { useEffect, useRef } from "react";
import type { Map as MLMap } from "maplibre-gl";
import type { MapPin } from "@/lib/doc";
import { galliStyle, inkFrom } from "@/lib/mapstyle";
import { loadMaplibre, MAP_LOCALE, onThemeChange, readTokens } from "@/components/map/load";

export default function RaastaCanvas({ pin, name, makeMarker, onReady, onFail }: { pin: MapPin; name: string; makeMarker: () => HTMLElement | null; onReady: () => void; onFail: (why: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const cb = useRef({ onReady, onFail });
  cb.current = { onReady, onFail };

  useEffect(() => {
    let alive = true;
    let loaded = false;
    let errors = 0;
    let stopTheme = () => {};
    const fail = (why: string) => {
      if (!alive) return;
      alive = false;
      window.clearTimeout(timer);
      stopTheme();
      map.current?.remove();
      map.current = null;
      cb.current.onFail(why);
    };
    const timer = window.setTimeout(() => !loaded && fail("timeout"), 15000);

    loadMaplibre().then(
      (ml) => {
        const el = box.current;
        if (!alive || !el) return;
        let m: MLMap;
        try {
          m = new ml.Map({
            container: el,
            style: galliStyle(inkFrom(readTokens(el))),
            center: [pin.lon, pin.lat],
            zoom: 17,
            minZoom: 11,
            maxZoom: 18,
            dragRotate: false,
            pitchWithRotate: false,
            touchPitch: false,
            fadeDuration: 0,
            pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
            // one finger scrolls the street page; two fingers (or Ctrl + scroll) move the map
            cooperativeGestures: true,
            renderWorldCopies: false,
            attributionControl: { compact: false },
            locale: { ...MAP_LOCALE, "Map.Title": `${name}: naksha`, "Marker.Title": `${name} ka darwaza` },
          });
        } catch (e) {
          return fail(e instanceof ml.GPUInitializationError ? "gpu" : "init");
        }
        map.current = m;
        m.touchZoomRotate.disableRotation();
        m.keyboard.disableRotation();
        m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        const door = makeMarker();
        if (door) {
          door.removeAttribute("hidden");
          // the brass dot at the foot of the gate is the exact spot the owner pinned
          new ml.Marker({ element: door, anchor: "bottom", offset: [0, 6] }).setLngLat([pin.lon, pin.lat]).addTo(m);
        }
        m.on("error", (e) => {
          if (/worker/i.test(String(e.error?.message ?? ""))) return fail("worker");
          if (!loaded && ++errors >= 2) fail("tiles");
        });
        m.on("webglcontextlost", () => fail("gpu"));
        m.once("load", () => {
          if (!alive) return;
          loaded = true;
          window.clearTimeout(timer);
          cb.current.onReady();
        });
        // day and night repaint the same map; setStyle diffs the paint, so tiles are not fetched again
        stopTheme = onThemeChange(() => {
          if (map.current && box.current) map.current.setStyle(galliStyle(inkFrom(readTokens(box.current))));
        });
      },
      () => fail("chunk"),
    );
    return () => {
      alive = false;
      window.clearTimeout(timer);
      stopTheme();
      map.current?.remove();
      map.current = null;
    };
  }, [pin.lat, pin.lon, name, makeMarker]);

  return (
    <div className="absolute inset-0">
      <div ref={box} className="absolute inset-0" />
      <button type="button" className="btn absolute bottom-9 left-2 z-10 !min-h-10 text-xs" onClick={() => map.current?.easeTo({ center: [pin.lon, pin.lat], zoom: 17, duration: 450 })}>
        Darwaze pe wapas
      </button>
    </div>
  );
}
