// The lane document: everything the editor changes as text and composition.
// Relational things that need guarantees (hours, services, bookings, menu stock, notes and their clicks)
// live in their own tables.
import type { AnyScene, Pins, SceneSlug } from "./dna";

export type FieldType = "text" | "long" | "date" | "count" | "chips" | "phone" | "email";
export type ChitField = { key: string; label: string; type: FieldType; options?: string[]; required?: boolean };

export type WindowItem = {
  id: string;
  title: string;
  blurb: string;
  price_paise?: number | null;
  stamp?: "sold" | "booked" | null;
  motif: number; // code-drawn cover art, 0..11 (COVER_MOTIFS in components/art/kit.tsx)
  tag?: string;
};

/** The shop's own door, placed once by the owner on the Rooftop map. note is the landmark line visitors read. */
export type MapPin = { lat: number; lon: number; note?: string };

export type LaneDoc = {
  name: string;
  nameHi?: string;
  /** what the shop is, in the owner's own words ("Home bakery", "Kathak classes"); the trade's word when empty */
  kind?: string;
  tagline: string;
  city: string;
  scenes: SceneSlug[];
  seed: number;
  pins: Pins;
  counterMode: "booking" | "enquiry";
  menuMode: "menu" | "catalogue";
  chitFields: ChitField[];
  contact: { whatsapp?: string; phone?: string; email?: string; address?: string; mapQuery?: string; instagram?: string; mapPin?: MapPin };
  upi: { vpa?: string; name?: string };
  loft: { story: string; steps: string[]; tools: string[] };
  window: { title: string; items: WindowItem[] };
  postbox: { pitch: string };
  rooftop: { note: string };
  counter: { pitch: string };
  /** cutoff: orders for a pickup day close this many days before it, at this local time ("20:00"). */
  menu: { pitch: string; pickupNote: string; cutoff?: { daysBefore: number; at: string } };
  notice: { pitch: string };
  placeholders: string[]; // doc paths still holding starter text; publish waits until empty
  showRemixes?: boolean;
};

/** Gallery words that fit the trade: a boutique reserves and sells pieces; a service is asked about, never "sold". */
export function galleryWords(trade: string, price: boolean) {
  const goods = trade === "boutique";
  return {
    ask: goods && price ? "Reserve this piece" : trade === "mehendi" ? "Ask about this design" : "Ask about this",
    sold: goods ? "Sold" : "Not available now",
    booked: "Booked up",
  };
}

export const DENY_LABEL = /(pass(word)?|otp|one.?time|card\s*(no|number)|cvv|cvc|aadhaa?r|\bpan\b|pin\s*code\s*of\s*card|atm\s*pin|upi\s*pin|bank\s*account)/i;

export function validateChitFields(fields: ChitField[]): string | null {
  if (fields.length > 10) return "Too many fields";
  const keys = new Set<string>();
  for (const f of fields) {
    if (DENY_LABEL.test(f.label)) return `"${f.label}" asks for something Apni Galli never collects`;
    if (!/^[a-z][a-z0-9_]{0,23}$/.test(f.key) || keys.has(f.key)) return "Bad field key";
    keys.add(f.key);
  }
  return null;
}

/** Plain-words diff between two docs, for the publish sheet. */
export function diffSummary(a: LaneDoc | null, b: LaneDoc): string {
  if (!a) return "First publish";
  const parts: string[] = [];
  const text = (x: LaneDoc) => ({
    Home: [x.name, x.nameHi ?? "", x.tagline, x.city].join("|"),
    About: [x.loft.story, ...x.loft.steps, ...x.loft.tools].join("|"),
    "Email updates": x.postbox.pitch,
    Contact: [x.rooftop.note, JSON.stringify({ ...x.contact, mapPin: undefined })].join("|"),
    "Bookings or questions": x.counter.pitch,
    Orders: [x.menu.pitch, x.menu.pickupNote, JSON.stringify(x.menu.cutoff ?? null)].join("|"),
    Links: x.notice.pitch,
  });
  const ta = text(a);
  const tb = text(b);
  for (const k of Object.keys(tb) as (keyof typeof tb)[]) if (ta[k] !== tb[k]) parts.push(`text changed on ${k}`);
  const ia = new Map(a.window.items.map((i) => [i.id, i]));
  const added = b.window.items.filter((i) => !ia.has(i.id)).length;
  const removed = a.window.items.filter((i) => !b.window.items.some((j) => j.id === i.id)).length;
  const edited = b.window.items.filter((i) => ia.has(i.id) && JSON.stringify(ia.get(i.id)) !== JSON.stringify(i)).length;
  if (added) parts.push(`${added} new item${added > 1 ? "s" : ""}`);
  if (removed) parts.push(`${removed} item${removed > 1 ? "s" : ""} removed`);
  if (edited) parts.push(`${edited} item${edited > 1 ? "s" : ""} edited`);
  const pa = a.contact.mapPin;
  const pb = b.contact.mapPin;
  if (!pa && pb) parts.push("map pin placed");
  else if (pa && !pb) parts.push("map pin removed");
  else if (pa && pb && (pa.lat !== pb.lat || pa.lon !== pb.lon)) parts.push("map pin moved");
  else if (pa && pb && (pa.note ?? "") !== (pb.note ?? "")) parts.push("landmark changed");
  if (a.seed !== b.seed) parts.push("new street drawing");
  if (JSON.stringify(a.pins) !== JSON.stringify(b.pins)) parts.push("drawing details changed");
  if (a.scenes.join() !== b.scenes.join()) parts.push("pages changed");
  if (JSON.stringify(a.upi) !== JSON.stringify(b.upi)) parts.push("UPI changed");
  return parts.length ? parts.join(", ") : "No visible changes";
}

/**
 * What each page is called, in plain words. One source for the nav, page titles, buttons, the Studio and share
 * images. The booking page and the order page change name with what the shop does (bookings or questions,
 * a menu or pieces to reserve). hi is an optional Devanagari sub-label, used only as decoration on door art.
 */
export type SceneInfo = { label: string; title: string; action: string; blurb: string; hi: string };
type Modes = { counterMode: LaneDoc["counterMode"]; menuMode: LaneDoc["menuMode"]; trade?: string };

export function sceneInfo(s: AnyScene, m: Modes): SceneInfo {
  switch (s) {
    case "gate":
      return { label: "Home", title: "Home", action: "Go to the home page", blurb: "", hi: "मुख्य पेज" };
    case "counter":
      return m.counterMode === "booking"
        ? { label: "Book", title: m.trade === "tutor" ? "Book a class" : "Book a slot", action: m.trade === "tutor" ? "Book a class" : "Book a slot", blurb: "Choose a time and book it.", hi: "बुकिंग" }
        : { label: "Ask", title: "Ask a question", action: "Ask a question", blurb: "Send your date and details. The reply comes to your own page.", hi: "सवाल पूछें" };
    case "menu":
      return m.menuMode === "menu"
        ? { label: "Order", title: "Order", action: "Order for pickup", blurb: "Order for pickup. Each item has a daily limit.", hi: "ऑर्डर" }
        : { label: "Shop", title: "Reserve a piece", action: "Reserve a piece", blurb: "Reserve a piece before it sells.", hi: "ख़रीदें" };
    case "window":
      return { label: "Gallery", title: "Gallery", action: "See our work", blurb: "See what we make.", hi: "हमारा काम" };
    case "postbox":
      return { label: "Updates", title: "Get updates by email", action: "Get updates", blurb: "Get an email when there is news.", hi: "अपडेट" };
    case "notice":
      return { label: "Links", title: "Links", action: "Open links", blurb: "Useful links in one place.", hi: "लिंक" };
    case "loft":
      return { label: "About", title: "About us", action: "Read our story", blurb: "Our story and how we work.", hi: "हमारे बारे में" };
    case "rooftop":
      return { label: "Contact", title: "Contact and map", action: "Get directions", blurb: "WhatsApp, call, address and map.", hi: "संपर्क" };
  }
}

/** The page names an owner sees in the Studio, where one page can do either of two jobs. */
export const SCENE_NAME: Record<AnyScene, string> = {
  gate: "Home",
  window: "Gallery",
  counter: "Bookings or questions",
  menu: "Orders",
  postbox: "Email updates",
  notice: "Links",
  loft: "About",
  rooftop: "Contact",
};

// Starter text only blocks publish on buildings the lane actually has. A tutor who drops the
// Postbox should not be stopped by the Postbox starter pitch they can no longer see.
const SCENE_KEYS = new Set(["window", "counter", "menu", "postbox", "notice", "loft", "rooftop"]);
export function livePlaceholders(doc: Pick<LaneDoc, "placeholders" | "scenes">): string[] {
  return doc.placeholders.filter((p) => {
    const head = p.split(".")[0];
    return !SCENE_KEYS.has(head) || (doc.scenes as string[]).includes(head);
  });
}
