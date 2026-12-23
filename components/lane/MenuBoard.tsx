"use client";
// Ordering: choose a pickup day, then items, then add a name. Stock is per item per pickup day, enforced on the
// server in one UPDATE ... WHERE sold + n <= cap; the list shows what is left for the chosen day.
import { useEffect, useMemo, useRef, useState } from "react";
import { PER_SENDER_MAX } from "@/lib/orderrules";
import { addDays, ampm, localDate, WEEKDAYS, weekdayOf } from "@/lib/time";
import { intervalsFor } from "@/lib/status";
import { cutoffFor, pickupDays, type Cutoff } from "@/lib/pickup";
import type { Hours } from "@/lib/status";
import { idemKey, reveal } from "./client";
import { isValidContact, CONTACT_ERROR } from "@/lib/contact";

type Item = { id: string; name: string; hi?: string; blurb: string; price_paise: number; cap: number | null };
const rs = (p: number) => "₹" + (p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** One person can take at most this many of a capped item per pickup day. */
const PER_PERSON = PER_SENDER_MAX;

const dayLabel = (d: string) => {
  const [, m, dd] = d.split("-").map(Number);
  return `${WEEKDAYS[weekdayOf(d)].slice(0, 3)}, ${dd} ${MONTHS[m - 1]}`;
};
const clock = (d: Date, tz: string) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }).format(d).replace(":00", "").replace(" AM", " am").replace(" PM", " pm");

export function MenuBoard({
  handle,
  items,
  days: initialDays,
  hours,
  cutoff,
  pickupNote,
  mode,
  laneName,
  isDemo,
  upiName,
  whatsapp,
}: {
  handle: string;
  items: Item[];
  days: string[];
  hours: Hours;
  cutoff: Cutoff | null;
  pickupNote: string;
  mode: "menu" | "catalogue";
  laneName: string;
  isDemo: boolean;
  upiName: string | null;
  whatsapp?: string | null;
}) {
  const [days, setDays] = useState(initialDays);
  const [day, setDay] = useState(initialDays[0] ?? "");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [stock, setStock] = useState<Record<string, number> | null>(null);
  const [form, setForm] = useState({ name: "", contact: "", note: "" });
  const [err, setErr] = useState<{ field?: "name" | "contact" | "items"; msg: string } | null>(null);
  const [itemMsg, setItemMsg] = useState<{ id: string; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ token: string; total: number; code: string; upi: string | null; day: string } | null>(null);
  const [qr, setQr] = useState<string>("");
  const [idem, setIdem] = useState("");
  // "today" and "tomorrow" depend on the visitor's clock, so they are worked out in the browser only:
  // a cached page from yesterday must not disagree with the browser while it loads
  const [clientNow, setClientNow] = useState<Date | null>(null);
  useEffect(() => setClientNow(new Date()), []);
  const doneRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // the page is cached: the days a customer can still order for are worked out again in the browser
  useEffect(() => {
    const fresh = pickupDays(hours, new Date(), cutoff);
    setDays(fresh);
    setDay((d) => (fresh.includes(d) ? d : (fresh[0] ?? "")));
  }, [hours, cutoff]);
  useEffect(() => setIdem(idemKey()), []);
  // the confirmation is much shorter than the form it replaces: bring it into view
  useEffect(() => {
    if (done) reveal(doneRef.current);
  }, [done]);

  useEffect(() => {
    if (!day) return;
    let stale = false;
    setStock(null);
    fetch(`/api/w/${handle}/live?day=${day}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => !stale && setStock(j.stock ?? {}))
      .catch(() => !stale && setStock({}));
    return () => {
      stale = true;
    };
  }, [handle, day]);

  const lines = useMemo(() => items.filter((i) => (qty[i.id] ?? 0) > 0).map((i) => ({ ...i, qty: qty[i.id] })), [items, qty]);
  const total = lines.reduce((s, l) => s + l.qty * l.price_paise, 0);
  const leftOf = (i: Item) => (i.cap === null ? null : (stock?.[i.id] ?? i.cap));
  const limitOf = (i: Item) => (i.cap === null ? 50 : Math.min(PER_PERSON, i.cap));
  /** ", 9 am to 8 pm": when pickup is open on that day. */
  const pickupHours = (d: string) => {
    const iv = intervalsFor(d, hours);
    return iv.length ? `, ${iv.map(([a, b]) => `${ampm(a)} to ${ampm(b)}`).join(" and ")}` : "";
  };

  useEffect(() => {
    if (!done?.upi) return;
    if (/Android|iPhone|iPad/i.test(navigator.userAgent)) return;
    import("qrcode").then((Q) => Q.toString(done.upi!, { type: "svg", margin: 1, color: { dark: "#1e1b18", light: "#fff4e0" } }).then(setQr));
  }, [done]);

  // a smaller stock for a newly chosen day trims what is already in the order
  useEffect(() => {
    if (!stock) return;
    setQty((q) => {
      const next = { ...q };
      for (const i of items) {
        const l = i.cap === null ? null : (stock[i.id] ?? i.cap);
        if (l !== null && (next[i.id] ?? 0) > Math.max(0, l)) next[i.id] = Math.max(0, l);
      }
      return next;
    });
  }, [stock, items]);

  const bump = (i: Item, d: number) => {
    const left = leftOf(i);
    const now = qty[i.id] ?? 0;
    const next = Math.max(0, now + d);
    if (d > 0 && i.cap !== null && next > limitOf(i)) {
      setItemMsg({ id: i.id, msg: `You can order up to ${limitOf(i)} of this item per day.` });
      return;
    }
    if (d > 0 && left !== null && next > left) {
      setItemMsg({ id: i.id, msg: left > 0 ? `Only ${left} left for that day.` : "Sold out for that day." });
      return;
    }
    setItemMsg(null);
    if (err?.field === "items") setErr(null);
    setQty({ ...qty, [i.id]: Math.min(50, next) });
  };

  async function order(e: React.FormEvent) {
    e.preventDefault();
    if (!lines.length) return setErr({ field: "items", msg: "Add at least one item first." });
    if (form.name.trim().length < 2) return setErr({ field: "name", msg: "Please enter your name." });
    if (!isValidContact(form.contact)) return setErr({ field: "contact", msg: CONTACT_ERROR });
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/w/${handle}/order`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lines: lines.map((l) => ({ item_id: l.id, qty: l.qty })), pickupDay: day, ...form, idem, website: "" }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 201 || r.status === 200) {
        setDone({ token: j.token, total: j.total, code: j.code, upi: j.upi, day });
      } else if (r.status === 409 && j.item) {
        setStock((s) => ({ ...(s ?? {}), [j.item]: j.left }));
        setQty((q) => ({ ...q, [j.item]: Math.min(q[j.item] ?? 0, j.left) }));
        setErr({ msg: j.error });
        setIdem(idemKey());
      } else {
        setErr({ field: j.field === "name" || j.field === "contact" ? j.field : undefined, msg: j.error ?? "Something went wrong. Please try again." });
        if (j.code === "bad_day") setDays(pickupDays(hours, new Date(), cutoff));
      }
    } catch {
      setErr({ msg: "No internet connection. Your order was not sent; please try again." });
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div ref={doneRef} className="mx-auto max-w-md scroll-mt-24 rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] p-5 text-[#1e1b18]" role="status" style={{ boxShadow: "var(--shadow-paper)" }}>
        <p className="text-sm text-[#4a4038]">Order {done.code}</p>
        <p className="mt-1 text-2xl font-semibold">Order sent to {laneName}</p>
        <ul className="mt-3 space-y-1">
          {lines.map((l) => (
            <li key={l.id} className="flex justify-between gap-3">
              <span>
                {l.qty} × {l.name}
              </span>
              <span className="tabular-nums">{rs(l.qty * l.price_paise)}</span>
            </li>
          ))}
          <li className="flex justify-between border-t-2 border-dashed border-[#1e1b18] pt-1 font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{rs(done.total)}</span>
          </li>
        </ul>
        <p className="mt-2 font-semibold">
          Pickup: {dayLabel(done.day)}
          {pickupHours(done.day)}
        </p>
        {pickupNote && <p className="mt-1 text-sm">{pickupNote}</p>}
        {done.upi ? (
          <div className="mt-4">
            <a href={done.upi} className="cta w-full">
              Pay {rs(done.total)} by UPI
            </a>
            {qr && <div className="mx-auto mt-3 w-44 border-2 border-[#1e1b18] p-1" role="img" aria-label="UPI QR code to pay the shop" dangerouslySetInnerHTML={{ __html: qr }} />}
            <p className="mt-2 text-sm">Your UPI app opens, and the money goes straight to {upiName ?? laneName}.</p>
          </div>
        ) : isDemo ? (
          <div className="mt-4 rounded-md border-2 border-dashed border-[#1e1b18] p-3 text-sm" aria-disabled="true">
            <p className="font-semibold">Pay by UPI</p>
            <p>On a real shop, the customer pays the owner directly by UPI here.</p>
          </div>
        ) : (
          <p className="mt-3 text-sm">{laneName} will tell you how to pay on WhatsApp.</p>
        )}
        <p className="mt-3 text-sm">
          Your order is confirmed when {laneName} confirms it, and shows as paid when they mark the money as received.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a className="btn" href={`/c/${done.token}`}>
            See your order
          </a>
          {whatsapp && (
            <a
              className="btn"
              href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(`Hello ${laneName}, about my order ${done.code}`)}`}
              target="_blank"
              rel="noreferrer"
              {...(isDemo ? { "data-demo-link": "whatsapp" } : {})}
            >
              Message {laneName} on WhatsApp
            </a>
          )}
          {isDemo && (
            <a className="btn" href="/demo/galla">
              Open the demo inbox
            </a>
          )}
        </div>
      </div>
    );
  }

  if (!days.length) {
    return <p className="rounded-md border-2 border-dashed border-[var(--line)] p-4">No pickup days are open for orders right now. Please check again later, or ask {laneName} a question.</p>;
  }

  const cut = cutoff && day ? cutoffFor(day, hours.tz, cutoff) : null;
  // "today" and "tomorrow" when they apply, so a Wednesday cutoff on a Wednesday never reads as next week
  const cutDay = (() => {
    if (!cut) return "";
    if (!clientNow) return `on ${new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: hours.tz }).format(cut)}`;
    const today = localDate(clientNow, hours.tz);
    const d = localDate(cut, hours.tz);
    if (d === today) return "today";
    if (d === addDays(today, 1)) return "tomorrow";
    return `on ${new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: hours.tz }).format(cut)}`;
  })();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start">
      <div className="min-w-0 space-y-7">
        <fieldset className="min-w-0">
          <legend className="step-h">
            <span className="step-n" aria-hidden="true">1</span>
            Choose a pickup day
          </legend>
          {pickupNote && <p className="mt-1 text-sm text-[var(--muted)]">{pickupNote}</p>}
          {/* every pickup day in view at once: a short list wraps instead of hiding days off the edge */}
          <div className="mt-3 grid grid-cols-3 gap-2 py-1 sm:flex sm:flex-wrap">
            {days.map((d) => (
              <label key={d} className="day-chip !min-h-12 !min-w-0 sm:!min-w-[6.5rem]">
                <input type="radio" name="o-day" className="sr-only" checked={d === day} onChange={() => setDay(d)} aria-label={dayLabel(d)} />
                <span className="font-semibold" aria-hidden="true">
                  {dayLabel(d)}
                </span>
              </label>
            ))}
          </div>
          {cut && (
            <p className="mt-2 text-sm">
              Orders for {dayLabel(day)} close {cutDay} at {clock(cut, hours.tz)}.
            </p>
          )}
        </fieldset>

        <section aria-labelledby="o-items-h" className="min-w-0">
          <h2 id="o-items-h" className="step-h">
            <span className="step-n" aria-hidden="true">2</span>
            {mode === "menu" ? "Choose items" : "Choose pieces"}
          </h2>
          <ul className="mt-3 divide-y-2 divide-dashed divide-[var(--line)] rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] text-[#1e1b18]">
            {items.map((i) => {
              const left = leftOf(i);
              const out = left !== null && left <= 0;
              const n = qty[i.id] ?? 0;
              // the most this person can add: the per-person limit, or what is left for the day
              const most = Math.min(limitOf(i), left ?? Infinity);
              const atMost = n > 0 && n >= most;
              return (
                <li key={i.id} className="menu-row grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-3 sm:px-4">
                  <div className="min-w-0">
                    <p className="font-semibold leading-snug">{i.name}</p>
                    {i.hi && (
                      <p lang="hi" className="deva text-sm leading-snug text-[#4a4038]">
                        {i.hi}
                      </p>
                    )}
                    <p className="mt-0.5 text-sm leading-snug text-[#4a4038]">{i.blurb}</p>
                    <p className="mt-1 font-semibold tabular-nums">{rs(i.price_paise)}</p>
                    {left !== null && (
                      <p className="mt-1 flex flex-wrap gap-1.5 text-sm">
                        <span className={`badge ${out ? "badge-out" : left <= 3 ? "badge-low" : ""}`}>{stock === null ? "Checking stock…" : out ? "Sold out for this day" : `${left} left`}</span>
                        {!out && <span className="badge">Up to {limitOf(i)} per person</span>}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1" role="group" aria-label={`Quantity of ${i.name}`}>
                    <button type="button" className="stepper" aria-label={`Remove one ${i.name}`} onClick={() => bump(i, -1)} disabled={!n}>
                      −
                    </button>
                    <span className="w-8 text-center text-lg font-semibold tabular-nums" aria-live="polite" aria-label={`${n} in your order`}>
                      {n}
                    </span>
                    <button type="button" className="stepper" aria-label={`Add one ${i.name}`} onClick={() => bump(i, 1)} disabled={out || stock === null || atMost}>
                      +
                    </button>
                  </div>
                  {atMost && !itemMsg && (
                    <p className="col-span-2 text-sm font-semibold" role="status">
                      {most === limitOf(i) && i.cap !== null ? `${most} is the most one person can order.` : `That is all that is left for ${dayLabel(day)}.`}
                    </p>
                  )}
                  {itemMsg?.id === i.id && (
                    <p className="err col-span-2" role="alert">
                      {itemMsg.msg}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <form ref={formRef} onSubmit={order} noValidate className="order-form rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] p-4 text-[#1e1b18] sm:p-5 lg:sticky lg:bottom-4 lg:self-end" style={{ boxShadow: "var(--shadow-paper)" }}>
        <h2 className="step-h">
          <span className="step-n" aria-hidden="true">3</span>
          Your order
        </h2>
        {lines.length ? (
          <ul className="mt-3 space-y-1">
            {lines.map((l) => (
              <li key={l.id} className="flex justify-between gap-3">
                <span className="min-w-0">
                  {l.qty} × {l.name}
                </span>
                <span className="shrink-0 tabular-nums">{rs(l.qty * l.price_paise)}</span>
              </li>
            ))}
            <li className="flex justify-between border-t-2 border-dashed border-[#1e1b18] pt-1 font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{rs(total)}</span>
            </li>
          </ul>
        ) : (
          <p className="mt-2 text-[#4a4038]">Tap + next to an item to add it.</p>
        )}
        <p className="mt-2 text-sm">Pickup: {dayLabel(day)}</p>
        {err?.field === "items" && (
          <p className="err mt-2" role="alert">
            {err.msg}
          </p>
        )}
        {/* side by side on a laptop, so the total and the button stay on the first screen */}
        <div className="lg:grid lg:grid-cols-2 lg:items-end lg:gap-x-3">
          <div>
            <label className="lbl" htmlFor="o-name">
              Your name
            </label>
            <input id="o-name" className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" required minLength={2} maxLength={80} aria-invalid={err?.field === "name"} aria-describedby={err?.field === "name" ? "o-err" : undefined} />
          </div>
          <div>
            <label className="lbl" htmlFor="o-contact">
              WhatsApp or email
            </label>
            <input id="o-contact" className="field" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} autoComplete="on" required maxLength={120} aria-invalid={err?.field === "contact"} aria-describedby={err?.field === "contact" ? "o-err" : undefined} />
          </div>
        </div>
        <label className="lbl" htmlFor="o-note">
          Note for {laneName} (optional)
        </label>
        <input id="o-note" className="field" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={300} />
        {err && err.field !== "items" && (
          <p id="o-err" className="err mt-2" role="alert">
            {err.msg}
          </p>
        )}
        <button className="cta mt-4 w-full" disabled={busy}>
          {busy ? "Sending…" : lines.length ? `Place order, ${rs(total)}` : "Place order"}
        </button>
        <p className="mt-2 text-sm text-[#4a4038]">You pay {laneName} directly. Nothing is charged here.</p>
      </form>
    </div>
  );
}
