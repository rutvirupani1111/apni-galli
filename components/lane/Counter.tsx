"use client";
// Booking: choose a service, a day and a time. Tapping a time holds it for 10 minutes while the visitor adds
// their name. The database's exclusion constraints are the final guard: two phones on the same second cannot
// both win, and the loser is told the next free time.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isValidContact, CONTACT_ERROR } from "@/lib/contact";
import { addDays, localDate, tzLabel, weekdayOf, WEEKDAYS, WEEKDAYS_SHORT } from "@/lib/time";
import { intervalsFor, type Hours } from "@/lib/status";
import { calmNow, reveal } from "./client";

type Svc = { id: string; name: string; minutes: number; capacity: number; price: string | null; auto: boolean };
type SlotT = { start: string; end: string; seatsLeft: number };
type Hold = { holdToken: string; expiresAt: string; start: string; end: string; service: string; day: string };
type Booked = { publicToken: string; shareToken: string; status: string; start: string; end: string; service: string; ics: string; tz: string; keptOld?: string | null };
/** The booking a "Change time" link is moving: its class stays, its time is marked, its name is filled in. */
type Moving = { service: string; start: string; name: string; contact: string; status: string };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "4:00 pm" in a zone (the visitor's own when tz is left out). */
const fmtT = (iso: string, tz?: string) =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }).format(new Date(iso)).replace(" AM", " am").replace(" PM", " pm");
/** "Sat, 26 Dec" in a zone. */
const fmtD = (iso: string, tz?: string) => {
  const p = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz }).formatToParts(new Date(iso));
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${get("weekday")}, ${get("day")} ${get("month")}`;
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
/** "30 min · ₹300 · up to 6 people", and who confirms, when the shop must say yes to each request. */
function svcLine(s: Svc, confirmsBy?: string) {
  return [`${s.minutes} min`, s.price ?? "Free", s.capacity > 1 ? `up to ${s.capacity} people` : "", confirmsBy && !s.auto ? `${confirmsBy} confirms each request` : ""].filter(Boolean).join(" · ");
}
const KEY = (handle: string) => `ag-hold:${handle}`;

function readHold(handle: string): Hold | null {
  try {
    const h = JSON.parse(sessionStorage.getItem(KEY(handle)) ?? "null") as Hold | null;
    return h && new Date(h.expiresAt).getTime() > Date.now() + 5000 ? h : null;
  } catch {
    return null;
  }
}
function saveHold(handle: string, h: Hold | null) {
  try {
    if (h) sessionStorage.setItem(KEY(handle), JSON.stringify(h));
    else sessionStorage.removeItem(KEY(handle));
  } catch {}
}

export function Counter({
  handle,
  services,
  tz,
  hours,
  laneName,
  replaces: replacesProp,
  emailEnabled,
  demo,
  noun = "service",
  serverToday,
}: {
  handle: string;
  services: Svc[];
  tz: string;
  hours: Hours;
  laneName: string;
  replaces?: string | null;
  emailEnabled?: boolean;
  demo?: boolean;
  noun?: "class" | "service";
  /** The shop's date when the page was made. The first render uses it so the browser draws what the server drew. */
  serverToday: string;
}) {
  // the page is cached for everyone, so a reschedule link's ?reschedule=<token> is read here, in the browser
  const [replaces, setReplaces] = useState<string | null>(replacesProp ?? null);
  const [svc, setSvc] = useState(services[0]?.id ?? "");
  const [today, setToday] = useState(serverToday);
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(today, i)), [today]);
  const [day, setDay] = useState(today);
  const [slots, setSlots] = useState<SlotT[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [hold, setHold] = useState<Hold | null>(null);
  const [left, setLeft] = useState(600);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", contact: "", note: "" });
  const [errs, setErrs] = useState<{ name?: string; contact?: string; form?: string }>({});
  const [booked, setBooked] = useState<Booked | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  // the visitor's own time zone is known only in the browser: the server renders as if it were the shop's
  const [sameZone, setSameZone] = useState(true);
  useEffect(() => {
    try {
      const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
      setSameZone(here === tz || (/^Asia\/(Kolkata|Calcutta)$/.test(here) && /^Asia\/(Kolkata|Calcutta)$/.test(tz)));
    } catch {}
  }, [tz]);
  const [slotsKey, setSlotsKey] = useState("");
  const daysRef = useRef<HTMLDivElement>(null);
  // on arrival, and after a change of class, the picker moves on to the first day that still has a free time
  const autoPick = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);
  const ticketRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("reschedule");
    if (t && /^[\w-]{16,40}$/.test(t)) setReplaces(t);
    // the day as the shop sees it now, not as it was when the page was cached (a cached page can be a day old)
    const now = localDate(new Date(), tz);
    setToday(now);
    setDay((d) => (d < now ? now : d));
    // a hold made before a reload or a Back comes back, with its own time still running
    const h = readHold(handle);
    if (h && services.some((s) => s.id === h.service)) {
      autoPick.current = false;
      setSvc(h.service);
      setDay(h.day);
      setHold(h);
    }
  }, [handle, tz, services]);

  // a change of time keeps the booking's own class: read it, and fill in the name and contact again
  useEffect(() => {
    if (!replaces) return;
    let stale = false;
    fetch(`/api/w/${handle}/booking?token=${replaces}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (stale) return;
        if (!r.ok || !services.some((x) => x.id === j.service)) {
          setReplaces(null);
          setMsg(j.error ?? "This booking can no longer be changed.");
          return;
        }
        setMoving(j);
        setSvc(j.service);
        // open on the booking's own day, where its time is marked "Your booking"
        const own = localDate(new Date(j.start), tz);
        autoPick.current = false;
        setDay((d) => (own >= localDate(new Date(), tz) && own <= addDays(localDate(new Date(), tz), 13) ? own : d));
        setForm((f) => ({ ...f, name: f.name || j.name, contact: f.contact || j.contact }));
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [replaces, handle, services, tz]);

  const closed = useCallback((d: string) => hours.hours.length > 0 && intervalsFor(d, hours).length === 0, [hours]);

  // only the answer for the day and class on screen now is used: a slow answer for an earlier tap is dropped,
  // so it can never show one day's times under another day
  const loadId = useRef(0);
  const load = useCallback(async () => {
    if (!svc) return;
    const id = ++loadId.current;
    setSlots(null);
    setLoadErr(false);
    try {
      const r = await fetch(`/api/w/${handle}/slots?service=${svc}&date=${day}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      if (id !== loadId.current) return;
      setSlots(j.slots ?? []);
      setSlotsKey(`${svc}|${day}`);
    } catch {
      if (id !== loadId.current) return;
      setLoadErr(true);
      setSlots([]);
      setSlotsKey(`${svc}|${day}`);
    }
  }, [handle, svc, day]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    // only an answer for the day and class on screen counts: a day's old, empty answer must not skip the next day too
    if (!autoPick.current || slots === null || loadErr || slotsKey !== `${svc}|${day}`) return;
    if (slots.some((s) => s.seatsLeft > 0)) {
      autoPick.current = false;
      return;
    }
    const next = days.slice(days.indexOf(day) + 1).find((d) => !closed(d));
    if (next) setDay(next);
    else autoPick.current = false;
  }, [slots, slotsKey, svc, loadErr, days, day, closed]);
  // keep the chosen day in view in the scrolling row
  useEffect(() => {
    // sideways only: the page itself never jumps
    const row = daysRef.current;
    const chip = row?.querySelector<HTMLElement>(`[data-day="${day}"]`);
    if (!row || !chip) return;
    const l = chip.offsetLeft - row.offsetLeft;
    // the row fades out over its last 20 px, so a chosen day must sit clear of that edge
    if (l < row.scrollLeft || l + chip.offsetWidth > row.scrollLeft + row.clientWidth - 28) row.scrollTo({ left: Math.max(0, l - 8), behavior: calmNow() ? "auto" : "smooth" });
  }, [day]);

  // the hold's 10 minutes, counted down; when they run out the time goes back to everyone
  useEffect(() => {
    if (!hold) return;
    const tick = () => {
      const s = Math.max(0, Math.round((new Date(hold.expiresAt).getTime() - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) {
        setHold(null);
        saveHold(handle, null);
        setMsg("Your 10-minute hold ran out. Please pick the time again.");
        load();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [hold, load, handle]);

  const cur = services.find((s) => s.id === svc) ?? services[0];

  /** Let go of the held time on the server too, so it frees at once. */
  const release = useCallback(
    (h: Hold | null = hold) => {
      if (!h) return;
      fetch(`/api/w/${handle}/hold`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ holdToken: h.holdToken }) })
        .catch(() => {})
        .finally(load);
      setHold(null);
      saveHold(handle, null);
    },
    [hold, handle, load],
  );

  const pick = async (slot: SlotT) => {
    if (busy) return;
    if (hold?.start === slot.start && hold.service === svc) return;
    if (hold) release(hold);
    setBusy(slot.start);
    setMsg("");
    setErrs({});
    try {
      const r = await fetch(`/api/w/${handle}/hold`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ service: svc, start: slot.start, website: "" }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 201) {
        const h: Hold = { holdToken: j.holdToken, expiresAt: j.expiresAt, start: j.start, end: j.end, service: svc, day };
        setHold(h);
        saveHold(handle, h);
        setMsg(`${fmtT(h.start, tz)} is held for you for 10 minutes.`);
        window.setTimeout(() => {
          reveal(formRef.current);
          formRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
        }, 60);
      } else {
        setMsg(j.error ?? "Something went wrong. Please try again.");
        load();
      }
    } catch {
      setMsg("No internet connection. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hold) return;
    const next: typeof errs = {};
    if (form.name.trim().length < 2) next.name = "Please enter your name.";
    if (!isValidContact(form.contact)) next.contact = CONTACT_ERROR;
    setErrs(next);
    if (next.name || next.contact) {
      formRef.current?.querySelector<HTMLInputElement>(next.name ? "#bk-name" : "#bk-contact")?.focus();
      return;
    }
    setBusy("book");
    try {
      const r = await fetch(`/api/w/${handle}/book`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ holdToken: hold.holdToken, ...form, replaces: replaces ?? null, website: "" }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 201) {
        saveHold(handle, null);
        setHold(null);
        setBooked(j);
        window.setTimeout(() => reveal(ticketRef.current, calmNow()), 30);
      } else {
        setErrs(j.field === "name" || j.field === "contact" ? { [j.field]: j.error } : { form: j.error ?? "Something went wrong. Please try again." });
        if (r.status === 410) {
          setHold(null);
          saveHold(handle, null);
          load();
        }
      }
    } catch {
      setErrs({ form: "No internet connection. Your time is still held; please try again." });
    } finally {
      setBusy(null);
    }
  };

  const scrollDays = (dir: 1 | -1) => {
    const el = daysRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: calmNow() ? "auto" : "smooth" });
  };

  if (!services.length) return <p className="text-[var(--muted)]">There is nothing to book yet.</p>;

  if (booked) {
    const ok = booked.status === "confirmed";
    const bookedSvc = services.find((x) => x.name === booked.service);
    const differs = fmtD(booked.start, booked.tz) + fmtT(booked.start, booked.tz) !== fmtD(booked.start) + fmtT(booked.start);
    const ics = `data:text/calendar;charset=utf-8,${encodeURIComponent(booked.ics)}`;
    // the shared link is read-only: whoever gets it in the chat can see the booking, not cancel it
    const link = `${location.origin}/c/${booked.shareToken}`;
    return (
      <div ref={ticketRef} className="ticket mx-auto max-w-md scroll-mt-24 rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] p-5 text-[#1e1b18]" role="status" aria-live="polite" style={{ boxShadow: "var(--shadow-paper)" }}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-[#4a4038]">{laneName}</p>
            <p className="mt-1 text-2xl font-semibold leading-tight">{booked.service}</p>
          </div>
          <span className={`stamp stamp-in shrink-0 text-xl ${ok ? "" : "!text-[var(--enamel-blue)]"}`}>{ok ? "CONFIRMED" : "WAITING"}</span>
        </div>
        <p className="mt-4 text-lg font-semibold">
          {fmtD(booked.start, booked.tz)}, {fmtT(booked.start, booked.tz)} to {fmtT(booked.end, booked.tz)}
        </p>
        {differs && (
          <p className="text-sm text-[#4a4038]">
            Your time: {fmtD(booked.start)}, {fmtT(booked.start)}
          </p>
        )}
        {bookedSvc && <p className="text-sm text-[#4a4038]">{svcLine(bookedSvc)}</p>}
        <p className="mt-3">
          {ok
            ? emailEnabled
              ? "Your booking is confirmed. If you gave an email, we will remind you before your time."
              : "Your booking is confirmed. Keep the link below: any change shows there."
            : `Waiting for confirmation from ${laneName}. The answer shows on your booking page.`}
        </p>
        {booked.keptOld && (
          <p className="mt-2 rounded border-2 border-dashed border-[#1e1b18] p-2 text-sm">
            Your booking on {fmtD(booked.keptOld, booked.tz)} at {fmtT(booked.keptOld, booked.tz)} stays until {laneName} confirms this new time.
          </p>
        )}
        {!ok && demo && <p className="mt-2 text-sm">This is a demo. Open the demo inbox, open the booking and tap Confirm to answer as the shop.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <a className="cta" href={`/c/${booked.publicToken}`}>
            See your booking
          </a>
          {ok && (
            <a className="btn" href={ics} download="booking.ics">
              Add to calendar
            </a>
          )}
          <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(`${booked.service}, ${fmtD(booked.start, booked.tz)} ${fmtT(booked.start, booked.tz)}: ${link}`)}`} target="_blank" rel="noreferrer">
            Share on WhatsApp
          </a>
          {demo && !ok && (
            <a className="btn" href="/demo/galla">
              Open the demo inbox
            </a>
          )}
        </div>
      </div>
    );
  }

  const heldHere = hold && hold.service === svc && hold.day === day;
  const s1 = noun === "class" ? "Choose a class" : "Choose a service";
  // a change of time keeps its class; a single service is shown as a line, never hidden
  const picker = services.length > 1 && !replaces;
  const keepsOld = !!moving && moving.status === "confirmed" && !cur.auto;
  let n = 0;
  const stepN = () => ++n;
  return (
    <div className="booking space-y-7">
      {replaces && (
        <p className="rounded-md border-2 border-dashed border-[var(--soot)] px-3 py-2" role="status">
          {moving
            ? `Choose a new time for your ${cur.name}, now on ${fmtD(moving.start, tz)} at ${fmtT(moving.start, tz)}. `
            : "Choose a new time. "}
          {keepsOld ? `Your booking stays until ${laneName} confirms the new time.` : "Your old booking is cancelled when the new one is booked."}
        </p>
      )}

      {!picker && (
        <p className="rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] px-3 py-2 text-[#1e1b18]">
          <span className="font-semibold">{cur.name}</span>
          <span className="block text-sm sm:inline sm:before:content-['_·_']">{svcLine(cur, laneName)}</span>
        </p>
      )}

      {picker && (
        <fieldset className="min-w-0">
          <legend className="step-h">
            <span className="step-n" aria-hidden="true">1</span>
            {s1}
          </legend>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {services.map((s) => (
              <label key={s.id} className="choice-card">
                <input
                  type="radio"
                  name="bk-service"
                  className="sr-only"
                  checked={svc === s.id}
                  onChange={() => {
                    if (hold) release(hold);
                    setMsg("");
                    autoPick.current = true;
                    setSvc(s.id);
                  }}
                />
                <span className="block font-semibold leading-tight">{s.name}</span>
                <span className="mt-1 block text-sm">{svcLine(s)}</span>
                {!s.auto && <span className="mt-1 block text-sm text-[#4a4038]">{laneName} confirms each request</span>}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset className="min-w-0">
        <legend className="step-h">
          <span className="step-n" aria-hidden="true">{picker ? 2 : stepN()}</span>
          Choose a day
        </legend>
        <div className="relative mt-3 flex items-center gap-2">
          <button type="button" className="day-arrow" aria-label="Earlier days" onClick={() => scrollDays(-1)}>
            <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
              <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <div ref={daysRef} className="day-row no-scrollbar flex min-w-0 flex-1 snap-x gap-2 overflow-x-auto py-1" data-noswipe>
            {days.map((d, i) => {
              const wd = weekdayOf(d);
              const [, m, dd] = d.split("-").map(Number);
              const shut = closed(d);
              const name = i === 0 ? "Today" : i === 1 ? "Tomorrow" : WEEKDAYS[wd];
              return (
                <label key={d} data-day={d} className={`day-chip snap-start ${shut ? "is-closed" : ""}`}>
                  <input
                    type="radio"
                    name="bk-day"
                    className="sr-only"
                    checked={d === day}
                    aria-label={`${name}, ${i < 2 ? `${WEEKDAYS[wd]} ` : ""}${dd} ${MONTHS_LONG[m - 1]}${shut ? ", closed" : ""}`}
                    onChange={() => {
                      autoPick.current = false;
                      setMsg("");
                      setDay(d);
                    }}
                  />
                  <span className="text-sm font-semibold" aria-hidden="true">
                    {i === 0 ? "Today" : WEEKDAYS_SHORT[wd]}
                  </span>
                  <span className="text-xl font-semibold leading-none tabular-nums" aria-hidden="true">
                    {dd}
                  </span>
                  <span className="text-sm" aria-hidden="true">
                    {shut ? "Closed" : MONTHS[m - 1]}
                  </span>
                </label>
              );
            })}
          </div>
          <button type="button" className="day-arrow" aria-label="Later days" onClick={() => scrollDays(1)}>
            <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
              <path d="M7.5 4.5 13 10l-5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </fieldset>

      <section aria-labelledby="bk-times-h" className="min-w-0">
        <h2 id="bk-times-h" className="step-h">
          <span className="step-n" aria-hidden="true">{picker ? 3 : stepN()}</span>
          Choose a time
        </h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {cur.name}, {fmtD(`${day}T12:00:00Z`, "UTC")}.{sameZone ? "" : ` Times are in ${tzLabel(tz)}.`}
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4" aria-busy={slots === null}>
          {slots === null && Array.from({ length: 8 }, (_, i) => <span key={i} className="skel h-14 rounded-md" aria-hidden="true" />)}
          {slots?.map((s) => {
            const mine = !!heldHere && hold!.start === s.start;
            // the booking being moved: its own time, shown as the customer's, not as someone else's "Full"
            const current = !!moving && moving.service === svc && moving.start === s.start;
            const full = s.seatsLeft <= 0 && !mine;
            return (
              <button
                key={s.start}
                type="button"
                className={`time-btn ${mine ? "is-mine" : ""} ${current ? "is-current" : ""}`}
                disabled={full || current || busy !== null}
                aria-pressed={mine}
                aria-label={`${fmtT(s.start, tz)}, ${mine ? "held for you" : current ? "your booking now" : full ? "full" : cur.capacity > 1 ? `${s.seatsLeft} of ${cur.capacity} places left` : "available"}`}
                onClick={() => pick(s)}
              >
                <span className="font-semibold tabular-nums">{busy === s.start ? "Holding…" : fmtT(s.start, tz)}</span>
                <span className="text-sm">{mine ? "Yours" : current ? "Your booking" : full ? "Full" : cur.capacity > 1 ? `${s.seatsLeft} of ${cur.capacity} left` : "Available"}</span>
              </button>
            );
          })}
        </div>
        {slots?.length === 0 && (
          <p className="mt-3 rounded-md border-2 border-dashed border-[var(--line)] p-3">
            {loadErr ? "Could not load the times. Please check your connection and try again." : closed(day) ? "Closed on this day. Please choose another day." : "No free times on this day. Please choose another day."}
            {loadErr && (
              <button type="button" className="btn ml-2" onClick={load}>
                Try again
              </button>
            )}
          </p>
        )}
        <p className="mt-3 min-h-6" role="status" aria-live="polite">
          {msg}
        </p>
      </section>

      {hold && (
        <form ref={formRef} onSubmit={confirm} noValidate className="booking-form scroll-mt-24 rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] p-4 text-[#1e1b18] sm:p-5" style={{ boxShadow: "var(--shadow-paper)" }}>
          <p className="text-lg font-semibold [text-wrap:balance]">
            {services.find((s) => s.id === hold.service)?.name}, {fmtD(hold.start, tz)} at {fmtT(hold.start, tz)}
          </p>
          <p className="text-sm text-[#4a4038]">{svcLine(services.find((s) => s.id === hold.service) ?? cur, laneName)}</p>
          <p className="mt-1">
            We are holding this time for you for <span className="font-semibold tabular-nums">{mmss(left)}</span>.
          </p>
          <label className="lbl" htmlFor="bk-name">
            Your name
          </label>
          <input id="bk-name" className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" required minLength={2} maxLength={80} aria-invalid={!!errs.name} aria-describedby={errs.name ? "bk-name-err" : undefined} />
          {errs.name && (
            <p id="bk-name-err" className="err mt-1">
              {errs.name}
            </p>
          )}
          <label className="lbl" htmlFor="bk-contact">
            WhatsApp number or email
          </label>
          <input id="bk-contact" className="field" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} autoComplete="on" required maxLength={120} aria-invalid={!!errs.contact} aria-describedby={errs.contact ? "bk-contact-err" : "bk-contact-help"} />
          {errs.contact ? (
            <p id="bk-contact-err" className="err mt-1">
              {errs.contact}
            </p>
          ) : (
            <p id="bk-contact-help" className="mt-1 text-sm text-[#4a4038]">
              {laneName} uses this to reach you about the booking.
            </p>
          )}
          <label className="lbl" htmlFor="bk-note">
            Note for {laneName} (optional)
          </label>
          <input id="bk-note" className="field" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={300} />
          {errs.form && (
            <p className="err mt-3" role="alert">
              {errs.form}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="cta" disabled={busy !== null}>
              {busy === "book" ? "Booking…" : services.find((s) => s.id === hold.service)?.auto ? "Confirm booking" : "Send request"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                release();
                setMsg("The time is free again. Choose another time.");
              }}
            >
              Choose another time
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
