// Pickup days for orders. Pure, so the order page can recompute them in the browser: the page itself is cached,
// and a day that was open when the page was rendered may have closed since.
import { addDays, hm, localDate, zonedToUtc } from "./time";
import { intervalsFor, type Hours } from "./status";

/** Orders for a pickup day close `daysBefore` days earlier, at `at` local time ("20:00"). */
export type Cutoff = { daysBefore: number; at: string };

export function validCutoff(c: unknown): c is Cutoff {
  const x = c as Cutoff | null;
  return !!x && Number.isInteger(x.daysBefore) && x.daysBefore >= 0 && x.daysBefore <= 7 && /^\d{2}:\d{2}$/.test(x.at) && hm(x.at) < 1440;
}

/** The moment orders close for pickup day `day`. */
export function cutoffFor(day: string, tz: string, c: Cutoff): Date {
  return zonedToUtc(addDays(day, -c.daysBefore), hm(c.at), tz);
}

/**
 * The next 7 open days a customer can still order for. With a cutoff, a day drops out once its cutoff has passed.
 * Without one, today counts only while the shop is open for at least another hour.
 */
export function pickupDays(h: Hours, now = new Date(), cutoff?: Cutoff | null): string[] {
  const today = localDate(now, h.tz);
  const out: string[] = [];
  const cut = validCutoff(cutoff) ? cutoff : null;
  for (let i = 0; i < 21 && out.length < 7; i++) {
    const d = addDays(today, i);
    const iv = intervalsFor(d, h);
    if (!iv.length && h.hours.length) continue;
    if (cut) {
      if (cutoffFor(d, h.tz, cut).getTime() <= now.getTime()) continue;
    } else if (i === 0 && h.hours.length) {
      const endToday = zonedToUtc(d, Math.min(1440, Math.max(...iv.map((x) => x[1]))), h.tz);
      if (endToday.getTime() - now.getTime() < 60 * 60000) continue;
    }
    out.push(d);
  }
  return out;
}
