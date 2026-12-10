// generateSlots: free slots for one local day, in the owner's zone, returned as UTC ISO.
// The rule is the database's rule (see migration 0007): on one resource, an overlapping booking of a
// different service, or of the same service at a different start, makes a time unavailable. Overlapping
// bookings of the same service at the same start are one batch, and each takes one seat.
import { addDays, localDate, zonedToUtc } from "./time";
import { intervalsFor, type Hours } from "./status";

export type ServiceRule = {
  id?: string;
  minutes: number;
  capacity: number;
  buffer_before: number;
  buffer_after: number;
  min_notice_min: number;
  max_days_ahead: number;
};
/** An active booking on the resource: its blocked range (epoch ms, [start, end)), seat, service and slot start. */
export type Taken = { start: number; end: number; seat: number; service?: string; slotStart?: number };
export type Slot = { start: string; end: string; seatsLeft: number };

/** A batch class (more than one seat) starts once per class length; a one-to-one slot every 30 minutes. */
export function stepFor(minutes: number, capacity = 1) {
  if (capacity > 1) return Math.max(30, minutes);
  return minutes <= 90 ? 30 : 60;
}

/** Seats still open at one candidate start, given what is already on the resource. 0 means unavailable. */
export function seatsAt(svc: ServiceRule, startMs: number, taken: Taken[]): number {
  const bs = startMs - svc.buffer_before * 60000;
  const be = startMs + (svc.minutes + svc.buffer_after) * 60000;
  let same = 0;
  for (const t of taken) {
    if (!(t.start < be && bs < t.end)) continue;
    const otherService = svc.id !== undefined && t.service !== undefined && t.service !== svc.id;
    const otherStart = t.slotStart !== undefined && t.slotStart !== startMs;
    if (otherService || otherStart) return 0;
    same++;
  }
  return Math.max(0, svc.capacity - same);
}

export function generateSlots(h: Hours, svc: ServiceRule, date: string, now: Date, taken: Taken[]): Slot[] {
  const today = localDate(now, h.tz);
  if (date < today || date > addDays(today, svc.max_days_ahead)) return [];
  const earliest = now.getTime() + svc.min_notice_min * 60000;
  const step = stepFor(svc.minutes, svc.capacity);
  const out: Slot[] = [];
  const seen = new Set<string>();
  for (const [a, b] of intervalsFor(date, h)) {
    const endCap = Math.min(b, 1440); // a slot never crosses midnight of this date
    for (let s = a; s + svc.minutes <= endCap; s += step) {
      const start = zonedToUtc(date, s, h.tz);
      const end = new Date(start.getTime() + svc.minutes * 60000);
      if (start.getTime() < earliest) continue;
      const seatsLeft = seatsAt(svc, start.getTime(), taken);
      if (seatsLeft <= 0) continue;
      const iso = start.toISOString();
      if (seen.has(iso)) continue;
      seen.add(iso);
      out.push({ start: iso, end: end.toISOString(), seatsLeft });
    }
  }
  return out.sort((x, y) => x.start.localeCompare(y.start));
}

/** The blocked range for a booking: the slot widened by the service buffers. */
export function blockedRange(startMs: number, svc: Pick<ServiceRule, "minutes" | "buffer_before" | "buffer_after">) {
  const s = startMs - svc.buffer_before * 60000;
  const e = startMs + (svc.minutes + svc.buffer_after) * 60000;
  return { s: new Date(s), e: new Date(e) };
}
