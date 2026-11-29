// The Rooftop map, painted with the lane's own palette. Trimmed from OpenFreeMap's Positron style
// (https://tiles.openfreemap.org/styles/positron, OpenMapTiles schema): the same tile source and glyphs, the
// same layer filters, but only the layers a visitor needs to find a door. Water, parks and blocks are washes
// of the kit colours on paper, roads are ink lines, and there are no POI, house-number or city labels. Road
// names come back from zoom 16, in Latin script: MapLibre does not shape Devanagari, so it would come out broken.
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { KIT } from "./palette";

export const OFM_SOURCE = "https://tiles.openfreemap.org/planet";
export const OFM_GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
const FONT = ["Noto Sans Regular"];

/** The CSS tokens the map reads off the page. Night and the lane triad change them; the map follows. */
export type Tokens = { chalk: string; soot: string; tin: string; peacock: string; mint: string; marigold: string; laneA: string; laneB: string; laneC: string };
export const TOKEN_VARS: Record<keyof Tokens, string> = {
  chalk: "--chalk",
  soot: "--soot",
  tin: "--tin",
  peacock: "--peacock",
  mint: "--mint-enamel",
  marigold: "--marigold",
  laneA: "--lane-a",
  laneB: "--lane-b",
  laneC: "--lane-c",
};
export const DAY_TOKENS: Tokens = {
  chalk: KIT.chalk,
  soot: KIT.soot,
  tin: KIT.tin,
  peacock: KIT.peacock,
  mint: KIT["mint-enamel"],
  marigold: KIT.marigold,
  laneA: KIT.rani,
  laneB: KIT.peacock,
  laneC: KIT.marigold,
};

type RGB = [number, number, number];
function rgb(c: string): RGB | null {
  const s = c.trim().toLowerCase();
  let m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return [...m[1]].map((h) => parseInt(h + h, 16)) as RGB;
  m = s.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as RGB;
  m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}
const hex = (c: RGB) => "#" + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
/** color-mix(in srgb, a pct%, b), done here because MapLibre cannot read CSS color-mix(). */
export function mixHex(a: string, pct: number, b: string): string {
  const x = rgb(a) ?? [0, 0, 0];
  const y = rgb(b) ?? [255, 255, 255];
  const t = pct / 100;
  return hex([x[0] * t + y[0] * (1 - t), x[1] * t + y[1] * (1 - t), x[2] * t + y[2] * (1 - t)]);
}
const lum = (c: string) => {
  const v = rgb(c) ?? [255, 255, 255];
  return (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]) / 255;
};

/** Any token that is missing or unreadable (a var() that never resolved, a color-mix()) falls back to day kit. */
export function cleanTokens(raw: Partial<Record<keyof Tokens, string>>): Tokens {
  const out = { ...DAY_TOKENS };
  for (const k of Object.keys(DAY_TOKENS) as (keyof Tokens)[]) {
    const v = raw[k]?.trim();
    if (v && rgb(v)) out[k] = v;
  }
  return out;
}

export type Ink = { paper: string; ink: string; inkSoft: string; water: string; park: string; block: string; blockEdge: string; road: string; big: string; label: string; halo: string };

export function inkFrom(t: Tokens): Ink {
  const night = lum(t.chalk) < 0.35;
  // at night the washes stay quieter, so the ink lines (now light) carry the drawing
  const wash = night ? 0.55 : 1;
  return {
    paper: mixHex(t.chalk, 90, t.marigold),
    ink: t.soot,
    inkSoft: mixHex(t.soot, night ? 55 : 62, t.chalk),
    water: mixHex(t.peacock, 34 * wash, t.chalk),
    park: mixHex(t.mint, 46 * wash, t.chalk),
    block: mixHex(t.tin, 48 * wash, t.chalk),
    blockEdge: mixHex(t.soot, 30, t.chalk),
    road: t.chalk,
    big: mixHex(t.laneC, 50 * wash, t.chalk),
    label: mixHex(t.soot, 88, t.chalk),
    halo: mixHex(t.chalk, 90, t.marigold),
  };
}

const lines: ["match", ["geometry-type"], string[], true, false] = ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false];
const polys: ["match", ["geometry-type"], string[], true, false] = ["match", ["geometry-type"], ["MultiPolygon", "Polygon"], true, false];
const notTunnel = ["!=", ["get", "brunnel"], "tunnel"];
const cls = (...c: string[]) => ["match", ["get", "class"], c, true, false];
const w = (pairs: [number, number][], base = 1.4) => ["interpolate", ["exponential", base], ["zoom"], ...pairs.flat()];
const latinName = ["coalesce", ["get", "name:latin"], ["get", "name_en"], ["get", "name"]];

export function galliStyle(ink: Ink): StyleSpecification {
  const v = (id: string, extra: Record<string, unknown>) => ({ id, source: "openmaptiles", ...extra }) as unknown as LayerSpecification;
  const layers: LayerSpecification[] = [
    { id: "paper", type: "background", paint: { "background-color": ink.paper } },
    v("residential", { type: "fill", "source-layer": "landuse", maxzoom: 15, filter: ["all", polys, cls("residential")], paint: { "fill-color": ink.block, "fill-opacity": 0.25 } }),
    v("green", { type: "fill", "source-layer": "landcover", filter: ["all", polys, cls("wood", "grass", "farmland")], paint: { "fill-color": ink.park, "fill-opacity": 0.7 } }),
    v("park", { type: "fill", "source-layer": "park", filter: polys, paint: { "fill-color": ink.park } }),
    v("water", { type: "fill", "source-layer": "water", filter: ["all", polys, notTunnel], paint: { "fill-color": ink.water } }),
    v("waterway", { type: "line", "source-layer": "waterway", filter: lines, paint: { "line-color": ink.water, "line-width": w([[12, 1], [18, 6]]) } }),
    v("blocks", { type: "fill", "source-layer": "building", minzoom: 14, paint: { "fill-color": ink.block, "fill-outline-color": ink.blockEdge, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0.4, 16, 1] } }),
    v("path", { type: "line", "source-layer": "transportation", minzoom: 15, filter: ["all", lines, notTunnel, cls("path")], layout: { "line-cap": "round" }, paint: { "line-color": ink.inkSoft, "line-dasharray": [1.5, 1.5], "line-width": w([[15, 0.8], [18, 1.6]]) } }),
    // the lanes and gallis: a single pen line that thickens as you come close
    v("minor", { type: "line", "source-layer": "transportation", minzoom: 12, filter: ["all", lines, notTunnel, cls("minor", "service", "track")], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ink.inkSoft, "line-width": w([[12, 0.5], [15, 1.2], [18, 3]], 1.5) } }),
    // main roads: two ink edges with the paper showing through, as if drawn with a ruling pen
    v("major-edge", { type: "line", "source-layer": "transportation", minzoom: 10, filter: ["all", lines, notTunnel, cls("primary", "secondary", "tertiary", "trunk")], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ink.ink, "line-width": w([[10, 1], [14, 4], [18, 16]]) } }),
    v("major-fill", { type: "line", "source-layer": "transportation", minzoom: 10, filter: ["all", lines, notTunnel, cls("primary", "secondary", "tertiary", "trunk")], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ink.road, "line-width": w([[10, 0.4], [14, 2.6], [18, 13]]) } }),
    v("highway-edge", { type: "line", "source-layer": "transportation", minzoom: 8, filter: ["all", lines, notTunnel, cls("motorway")], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ink.ink, "line-width": w([[8, 1.4], [14, 6], [18, 22]]) } }),
    v("highway-fill", { type: "line", "source-layer": "transportation", minzoom: 8, filter: ["all", lines, notTunnel, cls("motorway")], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ink.big, "line-width": w([[8, 0.6], [14, 4.2], [18, 18]]) } }),
    v("rail", { type: "line", "source-layer": "transportation", minzoom: 13, filter: ["all", lines, notTunnel, cls("rail", "transit")], paint: { "line-color": ink.ink, "line-width": w([[13, 0.8], [18, 2.4]]), "line-dasharray": [3, 2] } }),
    v("area-name", {
      type: "symbol",
      "source-layer": "place",
      minzoom: 12,
      maxzoom: 16,
      filter: ["match", ["get", "class"], ["suburb", "neighbourhood", "quarter"], true, false],
      layout: { "text-field": latinName, "text-font": FONT, "text-size": 12, "text-transform": "uppercase", "text-letter-spacing": 0.18, "text-max-width": 8 },
      paint: { "text-color": ink.inkSoft, "text-halo-color": ink.halo, "text-halo-width": 1.6 },
    }),
    v("road-name", {
      type: "symbol",
      "source-layer": "transportation_name",
      minzoom: 16,
      filter: ["all", lines, cls("minor", "service", "primary", "secondary", "tertiary", "trunk")],
      layout: { "symbol-placement": "line", "text-field": latinName, "text-font": FONT, "text-size": 12, "text-rotation-alignment": "map", "text-letter-spacing": 0.04 },
      paint: { "text-color": ink.label, "text-halo-color": ink.halo, "text-halo-width": 1.8 },
    }),
  ];
  return { version: 8, name: "Apni Galli", sources: { openmaptiles: { type: "vector", url: OFM_SOURCE } }, glyphs: OFM_GLYPHS, layers };
}
