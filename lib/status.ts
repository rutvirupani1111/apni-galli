// computeStatus: a pure function shared by the server render and the live island.
import { addDays, ampm, hm, localDate, tzParts, weekdayOf, WEEKDAYS, WEEKDAYS_SHORT } from "./time";

export type HoursRule = { weekday: number; opens: string; closes: string };
export type Closure = { from: string; to: string; note?: string | null }; // inclusive local dates
export type Hours = { tz: string; hours: HoursRule[]; closures: Closure[] };

export type Status = {
  open: boolean;
  until?: number; // minutes after local midnight (may exceed 1440 for overnight)
  nextOpen?: { date: string; min: number; dayOffset: number };
  reason: "open" | "later-today" | "closed-today" | "closed-days" | "holiday" | "no-hours";
  line: string; // one sentence for the home page and the contact page
  short: string; // a few words for the header
};

function closedOn(date: string, closures: Closure[]) {
  return closures.find((c) => c.from <= date && date <= c.to);
}

/** Open intervals that touch `date`, in minutes from that date's midnight. */
export function intervalsFor(date: string, h: Hours): [number, number][] {
  const out: [number, number][] = [];
  if (!closedOn(date, h.closures)) {
    for (const r of h.hours) {
      if (r.weekday !== weekdayOf(date)) continue;
      const o = hm(r.opens);
      const c = hm(r.closes);
      if (c > o) out.push([o, c]);
      else if (c < o) out.push([o, 1440 + c]); // overnight, runs past midnight
    }
  }
  const prev = addDays(date, -1);
  if (!closedOn(prev, h.closures)) {
    for (const r of h.hours) {
      if (r.weekday !== weekdayOf(prev)) continue;
      const o = hm(r.opens);
      const c = hm(r.closes);
      if (c < o && c > 0) out.push([0, c]); // tail of yesterday's overnight hours
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** "4 pm", "midnight", "noon". */
function clock(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  if (m === 0) return "midnight";
  if (m === 720) return "noon";
  return ampm(m);
}

export function computeStatus(h: Hours, now: Date): Status {
  if (!h.hours.length) {
    return { open: false, reason: "no-hours", line: "By appointment", short: "By appointment" };
  }
  const p = tzParts(now, h.tz);
  const today = localDate(now, h.tz);
  const min = p.h * 60 + p.mi;
  const todays = intervalsFor(today, h);
  const cur = todays.find(([a, b]) => a <= min && min < b);
  if (cur) {
    let until = cur[1];
    // merge with an interval that starts exactly when this one ends (e.g. 18:00-24:00 then 00:00-02:00)
    if (until >= 1440) {
      const tomorrow = intervalsFor(addDays(today, 1), h).find(([a]) => a === 0);
      if (tomorrow && until === 1440) until = 1440 + tomorrow[1];
    }
    const left = until - min;
    const line = left <= 45 ? `Open now, closes in ${left} min` : `Open now, until ${clock(until)}`;
    return { open: true, until, reason: "open", line, short: "Open now" };
  }
  const later = todays.find(([a]) => a > min);
  if (later) {
    return {
      open: false,
      reason: "later-today",
      nextOpen: { date: today, min: later[0], dayOffset: 0 },
      line: `Closed now. Opens at ${clock(later[0])}.`,
      short: `Opens ${clock(later[0])}`,
    };
  }
  const holiday = closedOn(today, h.closures);
  for (let i = 1; i <= 14; i++) {
    const d = addDays(today, i);
    const iv = intervalsFor(d, h);
    const first = iv.find(([a]) => a > 0) ?? iv[0];
    if (first) {
      const wd = weekdayOf(d);
      const when = i === 1 ? `tomorrow at ${clock(first[0])}` : `${WEEKDAYS[wd]} at ${clock(first[0])}`;
      const reason = holiday ? "holiday" : i === 1 ? "closed-today" : "closed-days";
      const lead = holiday ? (holiday.note ? `Closed today: ${holiday.note.replace(/[.\s]+$/, "")}.` : "Closed today for a holiday.") : "Closed now.";
      return {
        open: false,
        reason,
        nextOpen: { date: d, min: first[0], dayOffset: i },
        line: `${lead} Opens ${when}.`,
        short: i === 1 ? `Opens tomorrow, ${clock(first[0])}` : `Opens ${WEEKDAYS_SHORT[wd]}, ${clock(first[0])}`,
      };
    }
  }
  return { open: false, reason: "closed-days", line: "Closed for now.", short: "Closed" };
}

/** "9 to 11 am", "4 to 8:30 pm", "11 am to 7 pm", "6 pm to midnight". */
function range(o: number, c: number): string {
  const co = ((c % 1440) + 1440) % 1440;
  const sameHalf = o !== 0 && co !== 0 && o !== 720 && co !== 720 && (o < 720) === (co < 720) && c > o && c <= 1440;
  if (sameHalf) return `${ampm(o).replace(/ (am|pm)$/, "")} to ${ampm(co)}`;
  return `${clock(o)} to ${clock(co)}`;
}

const MON_FIRST = (d: number) => (d + 6) % 7;

/** "Mon to Fri", "Sat to Mon" (wrapping round the week), or "Mon, Wed and Fri". */
function dayList(days: number[]): string {
  const s = [...new Set(days)].sort((a, b) => MON_FIRST(a) - MON_FIRST(b));
  if (s.length === 7) return "Every day";
  // find a rotation in which the days run without a gap: that is a single range, possibly across Sunday
  for (let k = 0; k < s.length; k++) {
    const r = [...s.slice(k), ...s.slice(0, k)];
    if (r.length > 2 && r.every((d, i) => i === 0 || (r[i - 1] + 1) % 7 === d)) return `${WEEKDAYS_SHORT[r[0]]} to ${WEEKDAYS_SHORT[r[r.length - 1]]}`;
  }
  const names = s.map((d) => WEEKDAYS_SHORT[d]);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
}

function joinAnd(xs: string[]) {
  return xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0];
}

/**
 * Opening hours in plain words: "Open 11 am to 7 pm, closed Wednesday", "Mon to Sat 4 to 8:30 pm, Sun 8 to 11 am",
 * "Open every day, 10 am to 7 pm", "By appointment".
 */
export function hoursSummary(h: HoursRule[]): string {
  if (!h.length) return "By appointment";
  const perDay = new Map<number, [number, number][]>();
  for (const r of h) perDay.set(r.weekday, [...(perDay.get(r.weekday) ?? []), [hm(r.opens), hm(r.closes) <= hm(r.opens) ? hm(r.closes) + 1440 : hm(r.closes)]]);
  const groups = new Map<string, { days: number[]; text: string }>();
  for (const [d, iv] of perDay) {
    const sorted = iv.sort((a, b) => a[0] - b[0]);
    const key = sorted.map(([a, b]) => `${a}-${b}`).join(",");
    const text = sorted.map(([a, b]) => range(a, b)).join(" and ");
    const g = groups.get(key) ?? { days: [], text };
    g.days.push(d);
    groups.set(key, g);
  }
  const list = [...groups.values()].sort((a, b) => Math.min(...a.days.map(MON_FIRST)) - Math.min(...b.days.map(MON_FIRST)));
  if (list.length === 1) {
    const g = list[0];
    if (g.days.length === 7) return `Open every day, ${g.text}`;
    if (g.days.length >= 5) {
      const closed = [0, 1, 2, 3, 4, 5, 6].filter((d) => !g.days.includes(d)).sort((a, b) => MON_FIRST(a) - MON_FIRST(b));
      return `Open ${g.text}, closed ${joinAnd(closed.map((d) => WEEKDAYS[d]))}`;
    }
  }
  return list.map((g) => `${dayList(g.days)} ${g.text}`).join(", ");
}

/** schema.org openingHours: ["Tu-Su 09:00-20:00", "Mo 16:00-20:30"]. */
export function schemaOpeningHours(h: HoursRule[]): string[] {
  const code = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  return h.map((r) => `${code[r.weekday]} ${r.opens.slice(0, 5)}-${r.closes.slice(0, 5)}`);
}
