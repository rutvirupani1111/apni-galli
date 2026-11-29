// Loads MapLibre GL JS (about 290 KB gzip, plus a 150 KB worker and its CSS) only when someone asks for a map.
// Nothing here runs on import: the Rooftop and the Studio call loadMaplibre() after a tap.
import type * as Maplibre from "maplibre-gl";
import { cleanTokens, TOKEN_VARS, type Tokens } from "@/lib/mapstyle";

export type ML = typeof Maplibre;

let loading: Promise<ML> | null = null;

export function loadMaplibre(): Promise<ML> {
  if (!loading) {
    loading = Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]).then(([m]) => {
      m.setWorkerUrl(`/map/worker.mjs?v=${m.getVersion()}`);
      return m;
    });
    // a failed download (offline, a blocked chunk) can be tried again on the next tap
    loading.catch(() => (loading = null));
  }
  return loading;
}

/** MapLibre v6 needs WebGL2 and has no WebGL1 fallback. Checked before anything is downloaded. */
export function hasWebGL2(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** The lane's colour tokens as the page has them right now (triad, night or day). */
export function readTokens(el: Element): Tokens {
  const cs = getComputedStyle(el);
  const raw: Partial<Tokens> = {};
  for (const [k, v] of Object.entries(TOKEN_VARS) as [keyof Tokens, string][]) raw[k] = cs.getPropertyValue(v);
  return cleanTokens(raw);
}

/** Calls back when the page switches between day and night (the device setting or the lane's own toggle). */
export function onThemeChange(cb: () => void): () => void {
  const mq = matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", cb);
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
  return () => {
    mq.removeEventListener("change", cb);
    mo.disconnect();
  };
}

/** Map UI strings in the street's own words. */
export const MAP_LOCALE = {
  "CooperativeGesturesHandler.MobileHelpText": "Naksha hilane ke liye do ungliyan lagao",
  "CooperativeGesturesHandler.WindowsHelpText": "Zoom ke liye Ctrl dabake scroll karo",
  "CooperativeGesturesHandler.MacHelpText": "Zoom ke liye ⌘ dabake scroll karo",
  "NavigationControl.ZoomIn": "Paas se dekho",
  "NavigationControl.ZoomOut": "Door se dekho",
  "AttributionControl.ToggleAttribution": "Naksha kiska hai",
};
