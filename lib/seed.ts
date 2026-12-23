// Three demo shops. Every name here is made up. Visitor actions on them land in the visitor's own demo inbox
// (scoped by a demo cookie). No email is sent.
//
// Demo text lives in the database, so editing this file alone never changes the live site. Bump
// DEMO_SEED_VERSION with every change here: the first connection after a deploy rewrites the demo shops
// (a new published version, services and menu items updated in place so their ids stay, links and hours replaced).
import type { Q, SystemRunner } from "./db";
import type { LaneDoc } from "./doc";
import { randomBytes } from "node:crypto";
import { baseUrl } from "./url";

export const DEMO_SEED_VERSION = "2026-12-23.2";

type Demo = {
  handle: string;
  trade: string;
  tz: string;
  seed: number;
  doc: LaneDoc;
  hours: [number, string, string][];
  services: { name: string; hi?: string; minutes: number; capacity: number; buffer_after: number; price_paise: number | null; auto_confirm: boolean; min_notice_min?: number }[];
  menu: { name: string; hi?: string; blurb: string; price_paise: number; daily_cap: number | null }[];
  /** url starting with "/" is a page of this site */
  notes: { label: string; url: string }[];
};

const DEMOS: Demo[] = [
  {
    handle: "meethi-rasoi",
    trade: "baker",
    tz: "Asia/Kolkata",
    seed: 20261101,
    hours: [2, 3, 4, 5, 6, 0].map((w) => [w, "09:00", "20:00"] as [number, string, string]),
    services: [],
    menu: [
      { name: "Kaju katli box", hi: "काजू कतली", blurb: "250 g with silver varq, made the morning you pick it up", price_paise: 48000, daily_cap: 12 },
      { name: "Gulab jamun tin", hi: "गुलाब जामुन", blurb: "12 pieces in light saffron syrup", price_paise: 26000, daily_cap: 8 },
      { name: "Eggless chocolate cake", blurb: "500 g, dark chocolate ganache, no fondant", price_paise: 65000, daily_cap: 4 },
      { name: "Methi thepla pack", hi: "मेथी थेपला", blurb: "10 theplas with chhundo on the side", price_paise: 14000, daily_cap: 20 },
      { name: "Mohanthal slab", hi: "मोहनथाल", blurb: "Gram flour, ghee and cardamom, cut in diamonds", price_paise: 42000, daily_cap: 6 },
    ],
    notes: [],
    doc: {
      name: "Meethi Rasoi",
      nameHi: "मीठी रसोई",
      kind: "Home bakery",
      tagline: "Mithai made to order in a Paldi home kitchen. Nothing is kept overnight.",
      city: "Ahmedabad",
      scenes: ["menu", "window", "postbox", "rooftop"],
      seed: 20261101,
      pins: { palette: 0, v_gate: 0, v_menu: 1, v_window: 0, v_postbox: 0, v_rooftop: 0, awning: 1, garland: 2, signBorder: 0, signMotif: 1, signLettering: 0 },
      counterMode: "enquiry",
      menuMode: "menu",
      chitFields: [
        { key: "name", label: "Your name", type: "text", required: true },
        { key: "contact", label: "WhatsApp number or email", type: "text", required: true },
        { key: "date", label: "When do you need it?", type: "date", required: true },
        { key: "count", label: "How many boxes?", type: "count" },
        { key: "msg", label: "What would you like?", type: "long", required: true },
      ],
      contact: { whatsapp: "910000000001", address: "Paldi, Ahmedabad. The exact address is shared on WhatsApp after you order.", mapQuery: "Paldi, Ahmedabad" },
      upi: { vpa: "meethirasoi.demo@okdemo", name: "Meethi Rasoi" },
      loft: {
        story: "It started with one tin of mohanthal for a neighbour's engagement. Now it is four burners, two ovens and a waiting list every Diwali. Everything is made the morning you pick it up.",
        steps: ["Ghee is made at home every Monday", "Orders close at 8 pm the day before", "Boxes are packed at 7 am with your name on them"],
        tools: ["A brass kadhai from Manek Chowk", "Two home ovens"],
      },
      window: {
        title: "From our kitchen",
        items: [
          { id: "w1", title: "Kaju katli with silver varq", blurb: "The box that sells out first", price_paise: 48000, stamp: null, motif: 8, tag: "Bestseller" },
          { id: "w2", title: "Gulab jamun tin", blurb: "Soft, and not too sweet", price_paise: 26000, stamp: null, motif: 9 },
          { id: "w3", title: "Winter chikki", blurb: "Sesame and peanut chikki, cut in slabs", price_paise: 32000, stamp: null, motif: 10, tag: "Winter" },
          { id: "w4", title: "Thepla for the train", blurb: "Keeps for three days without a fridge", price_paise: 14000, stamp: null, motif: 11 },
        ],
      },
      postbox: { pitch: "One email a week: what we are making, and when festival boxes open for orders." },
      rooftop: { note: "Pickup only, from our home kitchen in Paldi, 9 am to 8 pm. Closed on Mondays." },
      counter: { pitch: "" },
      menu: { pitch: "Fresh every morning. Each item has a daily limit, so order by 8 pm the day before.", pickupNote: "Pickup from Paldi, Ahmedabad.", cutoff: { daysBefore: 1, at: "20:00" } },
      notice: { pitch: "" },
      placeholders: [],
    },
  },
  {
    handle: "taal-studio",
    trade: "tutor",
    tz: "Asia/Kolkata",
    seed: 20261102,
    hours: [
      [1, "16:00", "20:30"],
      [2, "16:00", "20:30"],
      [3, "16:00", "20:30"],
      [4, "16:00", "20:30"],
      [5, "16:00", "20:30"],
      [6, "16:00", "20:30"],
      [0, "08:00", "11:00"],
    ],
    services: [
      { name: "Trial class", hi: "पहली क्लास", minutes: 45, capacity: 1, buffer_after: 15, price_paise: null, auto_confirm: true, min_notice_min: 60 },
      { name: "Group class (ages 8+)", hi: "ग्रुप क्लास", minutes: 60, capacity: 6, buffer_after: 0, price_paise: 40000, auto_confirm: true, min_notice_min: 60 },
      { name: "Private lesson", hi: "निजी क्लास", minutes: 60, capacity: 1, buffer_after: 15, price_paise: 120000, auto_confirm: false, min_notice_min: 180 },
    ],
    menu: [],
    notes: [
      { label: "Book a free trial class", url: "/w/taal-studio/counter" },
      { label: "What is Kathak? (Wikipedia)", url: "https://en.wikipedia.org/wiki/Kathak" },
      { label: "Teen taal, the 16-beat cycle we practise (Wikipedia)", url: "https://en.wikipedia.org/wiki/Tintal" },
      { label: "How to find the studio", url: "/w/taal-studio/rooftop" },
    ],
    doc: {
      name: "Taal Studio",
      nameHi: "ताल स्टूडियो",
      kind: "Kathak classes",
      tagline: "Kathak classes for children and adults in Kothrud, Pune. Your first trial class is free.",
      city: "Pune",
      scenes: ["counter", "loft", "notice", "rooftop"],
      seed: 20261102,
      pins: { palette: 3, v_gate: 2, v_counter: 1, v_loft: 1, v_notice: 0, v_rooftop: 1, awning: 2, garland: 0, signBorder: 2, signMotif: 3, signLettering: 1 },
      counterMode: "booking",
      menuMode: "catalogue",
      chitFields: [
        { key: "name", label: "Your name", type: "text", required: true },
        { key: "contact", label: "WhatsApp number or email", type: "text", required: true },
        { key: "level", label: "Which level?", type: "chips", options: ["Beginner", "Some experience", "Advanced"] },
        { key: "msg", label: "Your question", type: "long" },
      ],
      contact: { whatsapp: "910000000002", phone: "+910000000002", address: "Kothrud, Pune. First-floor verandah.", mapQuery: "Kothrud, Pune" },
      upi: {},
      loft: {
        story: "Twelve years of training in the Lucknow gharana. Classes are small: six students at most, in a wooden-floored verandah, with a tabla player on Sundays.",
        steps: ["Tatkar: footwork until it comes without thinking", "Hastak: hand movements that tell the story", "Your first short piece, with the tabla"],
        tools: ["Ghungroos, 100 bells on each foot", "A tanpura app for daily practice", "Mirrors along one wall"],
      },
      window: { title: "", items: [] },
      postbox: { pitch: "" },
      rooftop: { note: "Kothrud, near the old water tank. Ring the bell twice; the verandah is upstairs." },
      counter: { pitch: "Pick a class and a time. We hold your time for 10 minutes while you add your name." },
      menu: { pitch: "", pickupNote: "" },
      notice: { pitch: "Class notes and useful links." },
      placeholders: [],
    },
  },
  {
    handle: "rangrez-mehendi",
    trade: "mehendi",
    tz: "Asia/Kolkata",
    seed: 20261103,
    hours: [0, 1, 2, 4, 5, 6].map((w) => [w, "11:00", "19:00"] as [number, string, string]),
    services: [{ name: "Design trial", hi: "डिज़ाइन ट्रायल", minutes: 30, capacity: 1, buffer_after: 15, price_paise: 30000, auto_confirm: false, min_notice_min: 240 }],
    menu: [],
    notes: [],
    doc: {
      name: "Rangrez Mehendi",
      nameHi: "रंगरेज़ मेहंदी",
      kind: "Mehendi artist",
      tagline: "Bridal and festive mehendi from Johari Bazaar, Jaipur. Organic cones and a dark stain, with no chemical black.",
      city: "Jaipur",
      scenes: ["window", "counter", "postbox", "rooftop"],
      seed: 20261103,
      pins: { palette: 5, v_gate: 1, v_window: 2, v_counter: 2, v_postbox: 2, v_rooftop: 2, awning: 0, garland: 1, signBorder: 3, signMotif: 0, signLettering: 2 },
      counterMode: "enquiry",
      menuMode: "catalogue",
      chitFields: [
        { key: "name", label: "Your name", type: "text", required: true },
        { key: "contact", label: "WhatsApp number or email", type: "text", required: true },
        { key: "event_date", label: "Wedding or function date", type: "date", required: true },
        { key: "venue", label: "Venue or area", type: "text", required: true },
        { key: "hands", label: "How many hands?", type: "count" },
        { key: "style", label: "Style", type: "chips", options: ["Bridal", "Arabic", "Minimal", "Kids"] },
      ],
      contact: { whatsapp: "910000000003", address: "Johari Bazaar, Jaipur. Home visits across the city.", mapQuery: "Johari Bazaar, Jaipur" },
      upi: { vpa: "rangrez.demo@okdemo", name: "Rangrez Mehendi" },
      loft: { story: "", steps: [], tools: [] },
      window: {
        title: "Designs",
        items: [
          { id: "w1", title: "Doli bridal", blurb: "Full arms with doli and baraat panels, about 6 hours", price_paise: 1100000, stamp: null, motif: 0, tag: "Bridal" },
          { id: "w2", title: "Jharokha back hand", blurb: "Palace windows climbing to the wrist", price_paise: 250000, stamp: null, motif: 1 },
          { id: "w3", title: "Arabic vine", blurb: "A bold trail that dries quickly", price_paise: 80000, stamp: null, motif: 2 },
          { id: "w4", title: "Mandala palm", blurb: "One circle, eight rings", price_paise: 60000, stamp: null, motif: 3 },
          { id: "w5", title: "Teej peacock", blurb: "A peacock on the back of the hand, its tail open across the fingers", price_paise: 150000, stamp: "booked", motif: 4, tag: "Festive" },
          { id: "w6", title: "Minimal finger caps", blurb: "Neat enough for the office the next day", price_paise: 30000, stamp: null, motif: 5 },
          { id: "w7", title: "Kids' little sun", blurb: "Done in ten minutes", price_paise: 15000, stamp: null, motif: 6 },
          { id: "w8", title: "Groom's initials", blurb: "Hidden in the bride's palm", price_paise: 50000, stamp: null, motif: 7 },
        ],
      },
      postbox: { pitch: "Wedding season dates open in batches. Get an email the day they open." },
      rooftop: { note: "Studio in Johari Bazaar, with home visits anywhere in Jaipur. Travel outside the city on request." },
      counter: { pitch: "Send your date, the venue and how many hands. We reply with a price, and a UPI deposit holds the date." },
      menu: { pitch: "", pickupNote: "" },
      notice: { pitch: "" },
      placeholders: [],
    },
  },
];

export const DEMO_HANDLES = DEMOS.map((d) => d.handle);

/** A demo link to "/w/..." is a page of this site, written out in full so the link redirect can follow it. */
const noteUrl = (u: string) => (u.startsWith("/") ? `${baseUrl()}${u}` : u);

async function writeServices(q: Q, laneId: string, ownerId: string, resourceId: string, d: Demo) {
  let i = 0;
  for (const s of d.services) {
    const sort = i++;
    // updated in place by position, so bookings and their links keep pointing at the same service
    const up = await q.query(
      `update services set name = $3, minutes = $4, capacity = $5, buffer_after = $6, price_paise = $7, auto_confirm = $8, min_notice_min = $9, active = true
        where lane_id = $1 and sort = $2 returning id`,
      [laneId, sort, JSON.stringify({ en: s.name, hi: s.hi }), s.minutes, s.capacity, s.buffer_after, s.price_paise, s.auto_confirm, s.min_notice_min ?? 120],
    );
    if (!up.length) {
      await q.query(
        `insert into services (lane_id, owner_id, resource_id, name, minutes, capacity, buffer_after, price_paise, auto_confirm, min_notice_min, sort)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [laneId, ownerId, resourceId, JSON.stringify({ en: s.name, hi: s.hi }), s.minutes, s.capacity, s.buffer_after, s.price_paise, s.auto_confirm, s.min_notice_min ?? 120, sort],
      );
    }
  }
  await q.query("update services set active = false where lane_id = $1 and sort >= $2", [laneId, d.services.length]);
}

async function writeMenu(q: Q, laneId: string, ownerId: string, d: Demo) {
  let i = 0;
  for (const m of d.menu) {
    const sort = i++;
    const up = await q.query("update menu_items set name = $3, blurb = $4, price_paise = $5, daily_cap = $6, active = true where lane_id = $1 and sort = $2 returning id", [
      laneId,
      sort,
      JSON.stringify({ en: m.name, hi: m.hi }),
      m.blurb,
      m.price_paise,
      m.daily_cap,
    ]);
    if (!up.length) {
      await q.query("insert into menu_items (lane_id, owner_id, name, blurb, price_paise, daily_cap, sort) values ($1,$2,$3,$4,$5,$6,$7)", [
        laneId,
        ownerId,
        JSON.stringify({ en: m.name, hi: m.hi }),
        m.blurb,
        m.price_paise,
        m.daily_cap,
        sort,
      ]);
    }
  }
  await q.query("update menu_items set active = false where lane_id = $1 and sort >= $2", [laneId, d.menu.length]);
}

async function writeHoursAndNotes(q: Q, laneId: string, ownerId: string, d: Demo) {
  await q.query("delete from hours_rules where lane_id = $1", [laneId]);
  for (const [w, o, c] of d.hours) {
    await q.query("insert into hours_rules (lane_id, owner_id, weekday, opens, closes) values ($1,$2,$3,$4,$5)", [laneId, ownerId, w, o, c]);
  }
  await q.query("delete from notes where lane_id = $1", [laneId]);
  let i = 0;
  for (const n of d.notes) {
    await q.query("insert into notes (lane_id, owner_id, label, url, sort) values ($1,$2,$3,$4,$5)", [laneId, ownerId, n.label, noteUrl(n.url), i++]);
  }
}

async function insertDemo(q: Q, ownerId: string, d: Demo) {
  const l = await q.query<{ id: string }>(
    `insert into lanes (owner_id, handle, tz, trade, draft, seed, pins, is_demo, listed)
     values ($1,$2,$3,$4,$5,$6,$7,true,true) returning id`,
    [ownerId, d.handle, d.tz, d.trade, JSON.stringify(d.doc), d.seed, JSON.stringify(d.doc.pins)],
  );
  const laneId = l[0].id;
  const r = await q.query<{ id: string }>("insert into resources (lane_id, owner_id, name) values ($1,$2,'Main') returning id", [laneId, ownerId]);
  await writeServices(q, laneId, ownerId, r[0].id, d);
  await writeMenu(q, laneId, ownerId, d);
  await writeHoursAndNotes(q, laneId, ownerId, d);
  const v = await q.query<{ id: string }>("insert into lane_versions (lane_id, owner_id, doc, diff_summary) values ($1,$2,$3,'First publish') returning id", [
    laneId,
    ownerId,
    JSON.stringify(d.doc),
  ]);
  await q.query("update lanes set published_version_id = $1 where id = $2", [v[0].id, laneId]);
}

async function setVersion(q: Q) {
  await q.query("insert into app_secrets (k, v) values ('demo_seed_version', $1) on conflict (k) do update set v = excluded.v", [DEMO_SEED_VERSION]);
}

export async function ensureDemos(run: SystemRunner) {
  await run(async (q) => {
    await q.query("select pg_advisory_xact_lock(515151)");
    const existing = await q.query<{ handle: string }>("select handle from lanes where is_demo");
    const have = new Set(existing.map((e) => e.handle));
    if (DEMOS.every((d) => have.has(d.handle))) return;
    let owner = await q.query<{ id: string }>("select id from owners where is_demo limit 1");
    if (!owner.length) {
      owner = await q.query<{ id: string }>(
        "insert into owners (email, password_hash, display_name, is_demo) values ('demo@apnigalli.invalid', $1, 'Demo shops', true) returning id",
        ["disabled$" + randomBytes(24).toString("hex")],
      );
    }
    for (const d of DEMOS) if (!have.has(d.handle)) await insertDemo(q, owner[0].id, d);
    // a fresh database has every demo at the current text already
    if (have.size === 0) await setVersion(q);
  });
}

/** Rewrites the demo shops when DEMO_SEED_VERSION is newer than what the database has. Cheap when it is not. */
export async function refreshDemos(run: SystemRunner) {
  await run(async (q) => {
    const cur = await q.query<{ v: string }>("select v from app_secrets where k = 'demo_seed_version'");
    if (cur[0]?.v === DEMO_SEED_VERSION) return;
    await q.query("select pg_advisory_xact_lock(515152)");
    const again = await q.query<{ v: string }>("select v from app_secrets where k = 'demo_seed_version'");
    if (again[0]?.v === DEMO_SEED_VERSION) return;
    for (const d of DEMOS) {
      const l = await q.query<{ id: string; owner_id: string }>("select id, owner_id from lanes where handle = $1 and is_demo", [d.handle]);
      if (!l[0]) continue;
      const { id, owner_id } = l[0];
      const res = await q.query<{ id: string }>("select id from resources where lane_id = $1 order by name limit 1", [id]);
      const resourceId = res[0]?.id ?? (await q.query<{ id: string }>("insert into resources (lane_id, owner_id, name) values ($1,$2,'Main') returning id", [id, owner_id]))[0].id;
      await writeServices(q, id, owner_id, resourceId, d);
      await writeMenu(q, id, owner_id, d);
      await writeHoursAndNotes(q, id, owner_id, d);
      const v = await q.query<{ id: string }>("insert into lane_versions (lane_id, owner_id, doc, diff_summary) values ($1,$2,$3,'Demo text updated') returning id", [
        id,
        owner_id,
        JSON.stringify(d.doc),
      ]);
      await q.query("update lanes set draft = $2, tz = $3, trade = $4, seed = $5, pins = $6, published_version_id = $7, updated_at = now() where id = $1", [
        id,
        JSON.stringify(d.doc),
        d.tz,
        d.trade,
        d.seed,
        JSON.stringify(d.doc.pins),
        v[0].id,
      ]);
    }
    await setVersion(q);
  });
}
