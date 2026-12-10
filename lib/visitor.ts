// Visitor writes: holds, bookings, orders, enquiry chits and newsletter sign-ups.
// Every function here runs under withSystem, after the route handler has validated input with zod,
// checked the honeypot, Turnstile (when configured) and the token-bucket rate limit.
import { withSystem, pgCode, type Q } from "./db";
import { laneForWrite, hoursOf, type LaneRow, type ServiceRow } from "./lane";
import { generateSlots, blockedRange, type Taken } from "./slots";
import { addDays, localDate, zonedToUtc, fmtDate, fmtTime, tzLabel, isFutureDate } from "./time";
import { intervalsFor } from "./status";
import { rand, senderHash, signToken, ipHash } from "./crypto";
import { queueMail, isEmail } from "./email";
import { icsFile, rupees, orderCode, type Line } from "./money";
import type { LaneDoc } from "./doc";
import type { Gate } from "./ratelimit";
import { isValidContact, CONTACT_ERROR } from "./contact";
import { MSG } from "./messages";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    msg: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(msg);
  }
}

export { baseUrl } from "./url";
import { baseUrl } from "./url";

async function publishedDoc(q: Q, lane: LaneRow): Promise<LaneDoc> {
  const v = await q.query<{ doc: LaneDoc }>("select doc from lane_versions where id = $1", [lane.published_version_id]);
  return v[0].doc;
}
async function ownerEmail(q: Q, ownerId: string) {
  const r = await q.query<{ email: string; is_demo: boolean }>("select email, is_demo from owners where id = $1", [ownerId]);
  return r[0];
}
/** WhatsApp number or email: the same rule the forms use (lib/contact.ts). */
export function assertContact(c: string) {
  if (!isValidContact(c)) throw new HttpError(400, "contact", CONTACT_ERROR, { field: "contact" });
}

/** Conversions are counted here, inside the write that made them, never from a browser beacon. */
async function metric(q: Q, lane: LaneRow, scene: string, event: string) {
  const day = localDate(new Date(), lane.tz);
  await q.query(
    `insert into daily_metrics (lane_id, owner_id, day, scene, event, n) values ($1,$2,$3,$4,$5,1)
     on conflict (lane_id, day, scene, event) do update set n = daily_metrics.n + 1`,
    [lane.id, lane.owner_id, day, scene.slice(0, 20), event],
  );
}

/** A demo lane block holds only for the demo session that made it; a real lane block holds for everyone. */
async function assertNotBlocked(q: Q, lane: LaneRow, sh: string, demoSid: string | null) {
  const b = lane.is_demo
    ? await q.query("select 1 from blocked_senders where lane_id = $1 and sender_hash = $2 and demo_sid = $3", [lane.id, sh, demoSid ?? "-"])
    : await q.query("select 1 from blocked_senders where lane_id = $1 and sender_hash = $2 and demo_sid is null", [lane.id, sh]);
  if (b.length) throw new HttpError(403, "blocked", "This shop is not taking messages from you.");
}
async function requireLane(q: Q, handle: string) {
  const lane = await laneForWrite(q, handle);
  if (!lane) throw new HttpError(404, "no_lane", MSG.noShop);
  return lane;
}

/**
 * The demo scope of a taken-read: real lanes read only real bookings (''), a demo visitor reads only their own
 * session's bookings, and a demo visitor with no session yet reads none ('-', which no row carries).
 */
export function bookingScope(lane: { is_demo: boolean }, demoSid: string | null) {
  return lane.is_demo ? (demoSid ?? "-") : "";
}

/** Active bookings on a resource in a time window, within one demo scope (see bookingScope). */
export async function takenFor(q: Q, resourceId: string, from: Date, to: Date, scope: string): Promise<Taken[]> {
  const rows = await q.query<{ seat: number; s: Date; e: Date; service_id: string; slot_s: Date }>(
    `select seat, lower(blocked) as s, upper(blocked) as e, service_id, lower(slot) as slot_s from bookings
      where resource_id = $1 and status in ('hold','pending','confirmed')
        and (status <> 'hold' or expires_at > now())
        and blocked && tstzrange($2, $3)
        and coalesce(demo_sid, '') = $4`,
    [resourceId, from.toISOString(), to.toISOString(), scope],
  );
  return rows.map((r) => ({
    seat: r.seat,
    start: new Date(r.s).getTime(),
    end: new Date(r.e).getTime(),
    service: r.service_id,
    slotStart: new Date(r.slot_s).getTime(),
  }));
}

export async function slotsFor(handle: string, serviceId: string, date: string, demoSid: string | null = null) {
  return withSystem(async (q) => {
    const lane = await requireLane(q, handle);
    const svc = (await q.query<ServiceRow>("select * from services where id = $1 and lane_id = $2 and active", [serviceId, lane.id]))[0];
    if (!svc) throw new HttpError(404, "no_service", "This service is no longer offered. Please refresh the page.");
    const h = { tz: lane.tz, ...(await hoursOf(q, lane.id)) };
    const dayStart = zonedToUtc(date, 0, lane.tz);
    const dayEnd = zonedToUtc(addDays(date, 1), 0, lane.tz);
    const taken = await takenFor(q, svc.resource_id, new Date(dayStart.getTime() - 6 * 3600000), new Date(dayEnd.getTime() + 6 * 3600000), bookingScope(lane, demoSid));
    const slots = generateSlots(h, svc, date, new Date(), taken);
    // every bookable time of the day, including full ones, so the picker can show them as "Full"
    const all = generateSlots(h, svc, date, new Date(), []).map((s) => {
      const free = slots.find((f) => f.start === s.start);
      return { start: s.start, end: s.end, seatsLeft: free?.seatsLeft ?? 0 };
    });
    return { tz: lane.tz, capacity: svc.capacity, slots: all };
  });
}

export async function createHold(handle: string, serviceId: string, startIso: string, demoSid: string | null, gate?: Gate) {
  return withSystem(async (q) => {
    const lane = await requireLane(q, handle);
    const svc = (await q.query<ServiceRow>("select * from services where id = $1 and lane_id = $2 and active", [serviceId, lane.id]))[0];
    if (!svc) throw new HttpError(404, "no_service", "This service is no longer offered. Please refresh the page.");
    const start = new Date(startIso);
    if (isNaN(start.getTime())) throw new HttpError(400, "bad_time", MSG.pickTime);
    // expired holds go first: expiry needs no cron
    await q.query("delete from bookings where resource_id = $1 and status = 'hold' and expires_at < now()", [svc.resource_id]);
    const h = { tz: lane.tz, ...(await hoursOf(q, lane.id)) };
    const date = localDate(start, lane.tz);
    const valid = generateSlots(h, svc, date, new Date(), []).some((s) => s.start === start.toISOString());
    if (!valid) throw new HttpError(400, "not_a_slot", "That time is not available. Please choose another time.");
    // rate tokens are spent only on a request that could become a booking
    await gate?.(q, null);
    const { s, e } = blockedRange(start.getTime(), svc);
    const end = new Date(start.getTime() + svc.minutes * 60000);
    const token = rand(18);
    const sid = lane.is_demo ? (demoSid ?? "-") : null;
    for (let seat = 1; seat <= svc.capacity; seat++) {
      await q.query("savepoint seat_try");
      try {
        const r = await q.query<{ id: string; expires_at: string }>(
          `insert into bookings (lane_id, owner_id, service_id, resource_id, seat, slot, blocked, status, expires_at, hold_token, demo_sid)
           values ($1,$2,$3,$4,$5,tstzrange($6,$7),tstzrange($8,$9),'hold', now() + interval '10 minutes', $10, $11)
           returning id, expires_at`,
          [lane.id, lane.owner_id, svc.id, svc.resource_id, seat, start.toISOString(), end.toISOString(), s.toISOString(), e.toISOString(), token, sid],
        );
        await q.query("release savepoint seat_try");
        await metric(q, lane, "counter", "hold");
        return { holdToken: token, expiresAt: r[0].expires_at, seat, start: start.toISOString(), end: end.toISOString() };
      } catch (err) {
        await q.query("rollback to savepoint seat_try");
        if (pgCode(err) !== "23P01") throw err;
        // another service, or another batch start, holds this time: no seat number can change that
        const c = (err as { constraint?: string }).constraint;
        if (c && c !== "no_double_booking") break;
      }
    }
    // name the next free time so the refusal can say where to go
    const day0 = zonedToUtc(date, 0, lane.tz);
    const later = generateSlots(h, svc, date, new Date(), await takenFor(q, svc.resource_id, new Date(day0.getTime() - 6 * 3600000), new Date(zonedToUtc(addDays(date, 1), 0, lane.tz).getTime() + 6 * 3600000), bookingScope(lane, demoSid))).find(
      (x) => x.start > start.toISOString(),
    );
    const msg = later ? `This time was just taken. The next free time is ${fmtTime(new Date(later.start), lane.tz)}.` : "This time was just taken. Please choose another day.";
    throw new HttpError(409, "slot_full", msg, { next: later?.start ?? null });
  });
}

export async function confirmHold(
  handle: string,
  o: { holdToken: string; name: string; contact: string; note?: string; replaces?: string | null },
  gate?: Gate,
) {
  assertContact(o.contact);
  return withSystem(async (q) => {
    const lane = await requireLane(q, handle);
    const sh = await senderHash(o.contact);
    const svcRow = await q.query<ServiceRow & { b_id: string; b_demo: string | null }>(
      `select s.*, b.id as b_id, b.demo_sid as b_demo from bookings b join services s on s.id = b.service_id
        where b.hold_token = $1 and b.lane_id = $2 and b.status = 'hold' and b.expires_at > now()`,
      [o.holdToken, lane.id],
    );
    const svc = svcRow[0];
    if (!svc) throw new HttpError(410, "hold_expired", MSG.holdExpired);
    await assertNotBlocked(q, lane, sh, svc.b_demo);
    await gate?.(q, sh);
    const publicToken = rand(18);
    const shareToken = "v" + rand(15);
    const status = svc.auto_confirm ? "confirmed" : "pending";
    const r = await q.query<{ slot_s: string; slot_e: string; demo_sid: string | null }>(
      `update bookings set status = $1, expires_at = null, hold_token = null, visitor_name = $2, visitor_contact = $3,
         note = $4, public_token = $5, sender_hash = $6, share_token = $8, updated_at = now()
       where id = $7 returning lower(slot) as slot_s, upper(slot) as slot_e, demo_sid`,
      [status, o.name, o.contact, o.note ?? null, publicToken, sh, svc.b_id, shareToken],
    );
    await metric(q, lane, "counter", "booked");
    if (o.replaces) {
      // reschedule: the old booking is cancelled in the same transaction as the new one is made, and points forward
      await q.query(
        "update bookings set status = 'cancelled', replaced_by = $3, updated_at = now() where public_token = $1 and lane_id = $2 and status in ('pending','confirmed')",
        [o.replaces, lane.id, svc.b_id],
      );
    }
    const doc = await publishedDoc(q, lane);
    const start = new Date(r[0].slot_s);
    const end = new Date(r[0].slot_e);
    const url = `${baseUrl()}/c/${publicToken}`;
    const ics = icsFile({ uid: publicToken, start, end, title: `${svc.name.en}, ${doc.name}`, where: doc.contact.address, url });
    if (!lane.is_demo) {
      const when = `${fmtDate(start, lane.tz)}, ${fmtTime(start, lane.tz)} ${tzLabel(lane.tz)}`;
      if (isEmail(o.contact)) {
        await queueMail(q, {
          laneId: lane.id,
          ownerId: lane.owner_id,
          to: o.contact.trim(),
          kind: "booking",
          subject: `${status === "confirmed" ? "Booking confirmed" : "Booking request sent"}: ${svc.name.en}, ${when}`,
          text: `${doc.name}\n${svc.name.en}\n${when}\nStatus: ${status === "confirmed" ? "Confirmed" : "Waiting for the shop to confirm"}\n\nSee it: ${url}\nReschedule: ${baseUrl()}/b/${publicToken}/reschedule\nCancel: ${baseUrl()}/b/${publicToken}/cancel`,
          ics,
        });
      }
      const oe = await ownerEmail(q, lane.owner_id);
      if (oe && !oe.is_demo) {
        await queueMail(q, {
          laneId: lane.id,
          ownerId: lane.owner_id,
          to: oe.email,
          kind: "owner-booking",
          subject: `New booking: ${o.name}, ${svc.name.en}, ${when}`,
          text: `${o.name} booked ${svc.name.en} for ${when}.\nStatus: ${status}.\nOpen your inbox: ${baseUrl()}/studio/${lane.id}/galla`,
        });
      }
    }
    return { publicToken, shareToken, status, start: start.toISOString(), end: end.toISOString(), service: svc.name.en, ics, tz: lane.tz, demo: lane.is_demo };
  });
}

/** Pickup days the menu offers: the next 7 days the lane is open (today only while still open). */
export function pickupDays(h: { tz: string; hours: { weekday: number; opens: string; closes: string }[]; closures: { from: string; to: string }[] }, now = new Date()) {
  const today = localDate(now, h.tz);
  const out: string[] = [];
  for (let i = 0; i < 14 && out.length < 7; i++) {
    const d = addDays(today, i);
    const iv = intervalsFor(d, h);
    if (!iv.length && h.hours.length) continue;
    if (i === 0 && h.hours.length) {
      const endToday = zonedToUtc(d, Math.min(1440, Math.max(...iv.map((x) => x[1]))), h.tz);
      if (endToday.getTime() - now.getTime() < 60 * 60000) continue;
    }
    out.push(d);
  }
  return out;
}

/** One person can hold at most this many of a stock-capped item per pickup day (or the cap, if smaller). */
export const PER_SENDER_MAX = 5;
/** An order nobody confirmed or marked paid gives its stock back after this long. */
export const UNPAID_HOURS = { real: 12, demo: 2 };
export const EXPIRED_PREFIX = "Not confirmed in time";

/**
 * Orders that were never confirmed or marked paid release their stock and close, so nobody can sit on a
 * seller's whole day. Runs inside each order, from the live island and from the tick: it needs no cron.
 */
export async function releaseStaleOrders(q: Q, laneId: string | null) {
  const r = await q.query<{ n: number }>(
    `with x as (
       select c.id, c.lines, c.pickup_day, l.is_demo from chits c join lanes l on l.id = c.lane_id
        where c.kind = 'order' and c.status in ('new','read','replied') and c.paid_marked_at is null
          and c.created_at < now() - case when l.is_demo then make_interval(hours => $2) else make_interval(hours => $3) end
          and ($1::uuid is null or c.lane_id = $1)
        order by c.id limit 500 for update of c skip locked
     ), back as (
       update item_day_stock st set sold = greatest(0, st.sold - agg.qty)
         from (select (ln->>'item_id')::uuid as item_id, x.pickup_day as day, sum((ln->>'qty')::int) as qty
                 from x, jsonb_array_elements(x.lines) ln group by 1, 2) agg
        where st.item_id = agg.item_id and st.day = agg.day
        returning 1
     ), closed as (
       update chits c set status = 'declined', decline_reason = case when x.is_demo then $5 else $4 end, updated_at = now() from x where c.id = x.id returning 1
     )
     select (select count(*)::int from closed) as n`,
    [
      laneId,
      UNPAID_HOURS.demo,
      UNPAID_HOURS.real,
      `${EXPIRED_PREFIX}: the shop did not confirm within ${UNPAID_HOURS.real} hours, so the order was cancelled`,
      `${EXPIRED_PREFIX}: the shop did not confirm within ${UNPAID_HOURS.demo} hours, so the order was cancelled`,
    ],
  );
  return r[0]?.n ?? 0;
}

/** Units of one item already held for a pickup day: by one sender, or (demo lanes) by one demo session. */
async function heldQty(q: Q, laneId: string, day: string, itemId: string, by: { sender?: string; demoSid?: string | null }) {
  const r = await q.query<{ n: number }>(
    `select coalesce(sum((ln->>'qty')::int), 0)::int as n from chits c, jsonb_array_elements(c.lines) ln
      where c.lane_id = $1 and c.kind = 'order' and c.pickup_day = $2 and ln->>'item_id' = $3 and c.status <> 'declined'
        and ($4::text is null or c.sender_hash = $4) and ($5::text is null or c.demo_sid = $5)`,
    [laneId, day, itemId, by.sender ?? null, by.demoSid ?? null],
  );
  return r[0]?.n ?? 0;
}

export async function createOrder(
  handle: string,
  o: { lines: { item_id: string; qty: number }[]; pickupDay: string; name: string; contact: string; note?: string; idem: string; demoSid: string | null },
  gate?: Gate,
) {
  assertContact(o.contact);
  return withSystem(async (q) => {
    const prior = await q.query<{ public_token: string; total_paise: number }>("select public_token, total_paise from chits where idempotency_key = $1", [o.idem]);
    if (prior.length) return { publicToken: prior[0].public_token, total: prior[0].total_paise, replay: true };
    const lane = await requireLane(q, handle);
    const sid = lane.is_demo ? o.demoSid : null;
    const sh = await senderHash(o.contact);
    await assertNotBlocked(q, lane, sh, sid);
    const h = { tz: lane.tz, ...(await hoursOf(q, lane.id)) };
    if (!pickupDays(h).includes(o.pickupDay)) throw new HttpError(400, "bad_day", MSG.badDay);
    const ids = o.lines.map((l) => l.item_id);
    const items = await q.query<{ id: string; name: { en: string }; price_paise: number; daily_cap: number | null }>(
      "select id, name, price_paise, daily_cap from menu_items where lane_id = $1 and active and id = any($2::uuid[])",
      [lane.id, ids],
    );
    if (items.length !== new Set(ids).size) throw new HttpError(400, "bad_item", "The menu has changed. Please refresh the page.");
    for (const l of o.lines) {
      const it = items.find((i) => i.id === l.item_id)!;
      if (it.daily_cap === null) continue;
      const limit = Math.min(it.daily_cap, PER_SENDER_MAX);
      const mine = await heldQty(q, lane.id, o.pickupDay, it.id, { sender: sh, demoSid: sid });
      if (mine + l.qty > limit)
        throw new HttpError(400, "per_sender", mine ? `${it.name.en}: you can order up to ${limit} per day, and you already have ${mine}.` : `${it.name.en}: you can order up to ${limit} of this item per day.`, { field: "qty", max: Math.max(0, limit - mine) });
    }
    await releaseStaleOrders(q, lane.id);
    await gate?.(q, sh);
    const lines: Line[] = [];
    for (const l of o.lines) {
      const it = items.find((i) => i.id === l.item_id)!;
      if (it.daily_cap !== null && lane.is_demo) {
        // demo stock belongs to this demo session alone: the cap minus only its own orders
        const held = await heldQty(q, lane.id, o.pickupDay, it.id, { demoSid: sid ?? "-" });
        if (held + l.qty > it.daily_cap) {
          const left = Math.max(0, it.daily_cap - held);
          throw new HttpError(409, "stock", left ? `${it.name.en}: only ${left} left for that day.` : `${it.name.en} is sold out for that day.`, { item: it.id, left });
        }
      } else if (it.daily_cap !== null) {
        await q.query("insert into item_day_stock (item_id, day, owner_id, sold, cap) values ($1,$2,$3,0,$4) on conflict do nothing", [it.id, o.pickupDay, lane.owner_id, it.daily_cap]);
        const up = await q.query<{ sold: number }>(
          "update item_day_stock set sold = sold + $3 where item_id = $1 and day = $2 and sold + $3 <= cap returning sold",
          [it.id, o.pickupDay, l.qty],
        );
        if (!up.length) {
          const left = await q.query<{ left: number }>("select cap - sold as left from item_day_stock where item_id = $1 and day = $2", [it.id, o.pickupDay]);
          const n = Math.max(0, left[0]?.left ?? 0);
          throw new HttpError(409, "stock", n ? `${it.name.en}: only ${n} left for that day.` : `${it.name.en} is sold out for that day.`, { item: it.id, left: n });
        }
      }
      lines.push({ item_id: it.id, name: it.name.en, qty: l.qty, price_paise: it.price_paise });
    }
    const total = lines.reduce((s, l) => s + l.qty * l.price_paise, 0);
    const publicToken = rand(18);
    const shareToken = "v" + rand(15);
    const fields = { name: o.name, contact: o.contact, note: o.note ?? "" };
    const hay = [o.name, o.contact, o.note ?? "", ...lines.map((l) => l.name)].join(" ");
    await q.query(
      `insert into chits (lane_id, owner_id, kind, scene, fields, lines, total_paise, pickup_day, public_token, sender_hash, idempotency_key, demo_sid, search, search_text, share_token)
       values ($1,$2,'order','menu',$3,$4,$5,$6,$7,$8,$9,$10, to_tsvector('simple', $11), lower($11), $12)`,
      [lane.id, lane.owner_id, JSON.stringify(fields), JSON.stringify(lines), total, o.pickupDay, publicToken, sh, o.idem, sid, hay, shareToken],
    );
    await metric(q, lane, "menu", "ordered");
    if (!lane.is_demo) {
      const doc = await publishedDoc(q, lane);
      const url = `${baseUrl()}/c/${publicToken}`;
      if (isEmail(o.contact))
        await queueMail(q, {
          laneId: lane.id,
          ownerId: lane.owner_id,
          to: o.contact.trim(),
          kind: "order",
          subject: `Order ${orderCode(publicToken)} sent to ${doc.name}`,
          text: `${lines.map((l) => `${l.qty} x ${l.name}`).join("\n")}\nTotal ${rupees(total)}\nPickup ${fmtDate(o.pickupDay)}\n\nPayment is confirmed only when ${doc.name} marks it received.\nStatus: ${url}`,
        });
      const oe = await ownerEmail(q, lane.owner_id);
      if (oe && !oe.is_demo)
        await queueMail(q, {
          laneId: lane.id,
          ownerId: lane.owner_id,
          to: oe.email,
          kind: "owner-order",
          subject: `New order ${orderCode(publicToken)}: ${rupees(total)} from ${o.name}`,
          text: `${lines.map((l) => `${l.qty} x ${l.name}`).join("\n")}\nPickup ${fmtDate(o.pickupDay)}\nInbox: ${baseUrl()}/studio/${lane.id}/galla`,
        });
    }
    return { publicToken, total, replay: false };
  });
}

export async function createEnquiry(
  handle: string,
  o: { scene: string; fields: Record<string, string | number>; idem: string; demoSid: string | null; file?: { data: Buffer; mime: string } | null },
  gate?: Gate,
) {
  return withSystem(async (q) => {
    const prior = await q.query<{ public_token: string }>("select public_token from chits where idempotency_key = $1", [o.idem]);
    if (prior.length) return { publicToken: prior[0].public_token, replay: true };
    const lane = await requireLane(q, handle);
    const doc = await publishedDoc(q, lane);
    const clean: Record<string, string | number> = {};
    for (const f of doc.chitFields) {
      const v = o.fields[f.key];
      const empty = v === undefined || v === null || String(v).trim() === "";
      if (empty) {
        if (f.required) throw new HttpError(400, "missing", f.key === "name" ? MSG.name : f.key === "contact" ? CONTACT_ERROR : `Please fill in: ${f.label}.`, { field: f.key });
        continue;
      }
      if (f.type === "count") {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 0 || n > 999) throw new HttpError(400, "bad", `${f.label}: please enter a number.`, { field: f.key });
        clean[f.key] = n;
      } else if (f.type === "chips") {
        if (!f.options?.includes(String(v))) throw new HttpError(400, "bad", `${f.label}: please choose one of the options.`, { field: f.key });
        clean[f.key] = String(v);
      } else if (f.type === "date") {
        if (!isFutureDate(String(v), lane.tz)) throw new HttpError(400, "bad", `${f.label}: please choose a date from today up to 2 years ahead.`, { field: f.key });
        clean[f.key] = String(v);
      } else {
        const s = String(v).trim();
        if (s.length > (f.type === "long" ? 2000 : 200)) throw new HttpError(400, "bad", `${f.label} is too long. Please shorten it.`, { field: f.key });
        clean[f.key] = s;
      }
    }
    if (typeof o.fields.about === "string" && o.fields.about.trim()) clean.about = o.fields.about.trim().slice(0, 160);
    const contact = String(clean.contact ?? "");
    if (!contact) throw new HttpError(400, "missing", CONTACT_ERROR, { field: "contact" });
    assertContact(contact);
    const sid = lane.is_demo ? o.demoSid : null;
    const sh = await senderHash(contact);
    await assertNotBlocked(q, lane, sh, sid);
    await gate?.(q, sh);
    const publicToken = rand(18);
    const shareToken = "v" + rand(15);
    const hay = Object.values(clean).join(" ");
    const c = await q.query<{ id: string }>(
      `insert into chits (lane_id, owner_id, kind, scene, fields, public_token, sender_hash, idempotency_key, demo_sid, search, search_text, share_token)
       values ($1,$2,'enquiry',$3,$4,$5,$6,$7,$8, to_tsvector('simple', $9), lower($9), $10) returning id`,
      [lane.id, lane.owner_id, o.scene, JSON.stringify(clean), publicToken, sh, o.idem, sid, hay, shareToken],
    );
    await metric(q, lane, o.scene, "chit_sent");
    if (o.file) {
      await q.query("insert into attachments (chit_id, owner_id, data, bytes, mime) values ($1,$2,$3,$4,$5)", [c[0].id, lane.owner_id, o.file.data, o.file.data.length, o.file.mime]);
    }
    if (!lane.is_demo) {
      const oe = await ownerEmail(q, lane.owner_id);
      if (oe && !oe.is_demo)
        await queueMail(q, {
          laneId: lane.id,
          ownerId: lane.owner_id,
          to: oe.email,
          kind: "owner-chit",
          subject: `New question from ${clean.name ?? "a visitor"}`,
          text: `${Object.entries(clean)
            .map(([k, v]) => `${k}: ${v}`)
            .join("\n")}\n\nReply from your inbox: ${baseUrl()}/studio/${lane.id}/galla`,
        });
    }
    return { publicToken, replay: false };
  });
}

export async function subscribe(handle: string, email: string, ip: string, demoSid: string | null, gate?: Gate) {
  return withSystem(async (q) => {
    const lane = await requireLane(q, handle);
    await gate?.(q, await senderHash(email));
    const r = await q.query<{ id: string; status: string }>(
      `insert into subscribers (lane_id, owner_id, email, status, demo_sid) values ($1,$2,$3,'pending',$4)
       on conflict (lane_id, lower(email), coalesce(demo_sid, '')) do update set
         status = case when subscribers.status = 'unsubscribed' then 'pending' else subscribers.status end,
         updated_at = now()
       returning id, status`,
      [lane.id, lane.owner_id, email.trim(), lane.is_demo ? (demoSid ?? "-") : null],
    );
    const sub = r[0];
    if (sub.status !== "confirmed") await metric(q, lane, "postbox", "subscribed");
    await q.query("insert into consents (subscriber_id, owner_id, action, ip_hash, form_version) values ($1,$2,'requested',$3,'postbox-v1')", [sub.id, lane.owner_id, await ipHash(ip)]);
    // the reply is the same whether or not the address was already signed up, so it reveals nothing
    const tok = await signToken({ s: sub.id, a: "confirm" }, 7);
    const confirmUrl = `${baseUrl()}/n/confirm/${tok}`;
    const doc = await publishedDoc(q, lane);
    if (!lane.is_demo && sub.status !== "confirmed") {
      await queueMail(q, {
        laneId: lane.id,
        ownerId: lane.owner_id,
        to: email.trim(),
        kind: "optin",
        subject: `Confirm: email updates from ${doc.name}`,
        text: `Someone (hopefully you) asked for email updates from ${doc.name}.\nConfirm here: ${confirmUrl}\n\nIf it was not you, ignore this email and nothing happens.`,
      });
    }
    return { status: "pending" as const, confirmUrl: lane.is_demo ? confirmUrl : null };
  });
}
