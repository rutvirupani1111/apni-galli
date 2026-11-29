// The owner's door on the map, and the links that hand a visitor over to a maps app. None of these needs the
// page's geolocation (Permissions-Policy keeps it off): the phone's own maps app knows where the visitor is.
import type { MapPin } from "./doc";

/** 6 decimal places, about 10 cm. Anything finer is noise from a finger drag. */
export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export const pinText = (p: Pick<MapPin, "lat" | "lon">) => `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`;

export function directionLinks(p: Pick<MapPin, "lat" | "lon">, name: string) {
  const at = `${p.lat},${p.lon}`;
  return {
    // Google Maps opens the app on a phone, the website on a laptop, with the door as the destination
    google: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(at)}`,
    // Android shows its map app chooser for geo: links; the label is the shop's name
    geo: `geo:${at}?q=${at}(${encodeURIComponent(name.replace(/[()]/g, " ").replace(/\s+/g, " ").trim())})`,
    // iPhones have no geo: handler; Apple Maps takes the same destination
    apple: `https://maps.apple.com/?daddr=${encodeURIComponent(at)}&q=${encodeURIComponent(name)}`,
    osm: `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=19/${p.lat}/${p.lon}`,
  };
}

/** "23.0225, 72.5714" as copied from Google Maps (long-press a place), or a Google Maps link carrying @lat,lon. */
export function parseLatLon(s: string): { lat: number; lon: number } | null {
  // no lookbehind: older iPhone Safari cannot parse it, and this module ships to every visitor
  const m = s.match(/(?:^|[^\d.])(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)(?![\d.])/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) return null;
  return { lat: round6(lat), lon: round6(lon) };
}
