// Plain Lane: the same content and actions as semantic HTML, no art. Every form works with JavaScript off
// (server actions with progressive forms). It is where no-JS visitors land.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { loadPublicLane } from "@/lib/lane";
import { computeStatus, hoursSummary } from "@/lib/status";
import { sceneInfo } from "@/lib/doc";
import { MSG } from "@/lib/messages";
import { rupees } from "@/lib/money";
import { addDays, localDate, fmtDate, fmtTime, tzLabel } from "@/lib/time";
import { confirmHold, createEnquiry, createHold, createOrder, pickupDays, slotsFor, subscribe, HttpError } from "@/lib/visitor";
import { PER_SENDER_MAX } from "@/lib/orderrules";
import { demoSid } from "@/lib/demo";
import { floodOk, visitorGate } from "@/lib/ratelimit";
import { rand } from "@/lib/crypto";
import { emailLive } from "@/lib/email";
import { directionLinks } from "@/lib/mappin";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  const lane = await loadPublicLane(handle);
  return lane ? { title: `${lane.doc.name} (plain)`, description: lane.doc.tagline } : {};
}

/** The same limits as the API routes: a flood check now, and the per-IP, per-sender and lane budgets inside the write, after validation. */
async function guard(handle: string, lane: { id: string; isDemo: boolean }, route: string) {
  const h = await headers();
  const req = new Request("http://x", { headers: { "x-forwarded-for": h.get("x-forwarded-for") ?? "" } });
  if (!(await floodOk(req))) redirect(`/w/${handle}/plain?err=rate`);
  return visitorGate(req, { id: lane.id, is_demo: lane.isDemo }, route);
}
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** An error travels in the link as a code and a few plain values, never as words: a link cannot put its own text on the page. */
function errQuery(e: unknown): string {
  if (!(e instanceof HttpError)) return "err=server";
  const p = new URLSearchParams({ err: /^[a-z_]{2,20}$/.test(e.code) ? e.code : "server" });
  const x = e.extra as { next?: unknown; item?: unknown; left?: unknown; field?: unknown };
  if (typeof x.next === "string") p.set("next", x.next);
  if (typeof x.item === "string") p.set("item", x.item);
  if (typeof x.left === "number") p.set("left", String(x.left));
  if (typeof x.field === "string") p.set("field", x.field);
  return p.toString();
}

function errText(sp: Record<string, string | undefined>, lane: NonNullable<Awaited<ReturnType<typeof loadPublicLane>>>): string | null {
  if (!sp.err) return null;
  const left = Number(sp.left);
  const item = lane.menu.find((m) => m.id === sp.item)?.name.en;
  const field = lane.doc.chitFields.find((f) => f.key === sp.field);
  const next = sp.next && !isNaN(Date.parse(sp.next)) ? fmtTime(sp.next, lane.tz) : null;
  switch (sp.err) {
    case "rate":
      return MSG.rate;
    case "slot_full":
      return next ? `This time was just taken. The next free time is ${next}.` : "This time was just taken. Please choose another day.";
    case "hold_expired":
      return MSG.holdExpired;
    case "bad_day":
      return MSG.badDay;
    case "stock":
      return item ? (left > 0 ? `${item}: only ${left} left for that day.` : `${item} is sold out for that day.`) : "One item is sold out for that day.";
    case "per_sender":
      return "You can order up to 5 of an item per day.";
    case "empty":
      return MSG.emptyOrder;
    case "email":
    case "bad_email":
      return MSG.email;
    case "blocked":
      return "This shop is not taking messages from you.";
    case "not_a_slot":
      return "That time is not available. Please choose another time.";
    case "no_service":
      return "This service is no longer offered. Please refresh the page.";
    case "contact":
      return MSG.contact;
    case "missing":
    case "bad":
    case "invalid":
      return sp.field === "name" ? MSG.name : sp.field === "contact" ? MSG.contact : field ? `Please check: ${field.label}.` : "Please check the form and try again.";
    default:
      return MSG.server;
  }
}

export default async function Plain({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { handle } = await params;
  const sp = await searchParams;
  const lane = await loadPublicLane(handle);
  if (!lane) notFound();
  const doc = lane.doc;
  const st = computeStatus({ tz: lane.tz, hours: lane.hours, closures: lane.closures }, new Date());
  const today = localDate(new Date(), lane.tz);
  const svcId = sp.service ?? lane.services[0]?.id;
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const slots = svcId && doc.scenes.includes("counter") && lane.services.length ? await slotsFor(handle, svcId, date, lane.isDemo ? await demoSid(false) : null).catch(() => null) : null;
  const days = pickupDays({ tz: lane.tz, hours: lane.hours, closures: lane.closures }, new Date(), doc.menu.cutoff);
  const modes = { counterMode: doc.counterMode, menuMode: doc.menuMode, trade: lane.trade };
  // the counter section here always books a time; questions have their own section at the end
  const bookTitle = doc.counterMode === "booking" ? sceneInfo("counter", modes).title : "Book a time";

  async function sendChit(f: FormData) {
    "use server";
    if (s(f, "website")) redirect(`/w/${handle}/plain`);
    const l = await loadPublicLane(handle);
    if (!l) notFound();
    const gate = await guard(handle, l, "enquiry");
    const fields: Record<string, string> = {};
    for (const fl of l.doc.chitFields) fields[fl.key] = s(f, `f_${fl.key}`);
    let token = "";
    try {
      token = (await createEnquiry(handle, { scene: "plain", fields, idem: s(f, "idem") || rand(12), demoSid: l.isDemo ? await demoSid(true) : null }, gate)).publicToken;
    } catch (e) {
      redirect(`/w/${handle}/plain?${errQuery(e)}#chit`);
    }
    redirect(`/c/${token}`);
  }

  async function placeOrder(f: FormData) {
    "use server";
    if (s(f, "website")) redirect(`/w/${handle}/plain`);
    const l = await loadPublicLane(handle);
    if (!l) notFound();
    const gate = await guard(handle, l, "order");
    const lines = l.menu.map((m) => ({ item_id: m.id, qty: Math.max(0, Math.min(50, Number(s(f, `q_${m.id}`)) || 0)) })).filter((x) => x.qty > 0);
    let token = "";
    try {
      if (!lines.length) throw new HttpError(400, "empty", MSG.emptyOrder);
      token = (await createOrder(handle, { lines, pickupDay: s(f, "day"), name: s(f, "name"), contact: s(f, "contact"), note: s(f, "note"), idem: s(f, "idem") || rand(12), demoSid: l.isDemo ? await demoSid(true) : null }, gate)).publicToken;
    } catch (e) {
      redirect(`/w/${handle}/plain?${errQuery(e)}#menu`);
    }
    redirect(`/c/${token}`);
  }

  async function book(f: FormData) {
    "use server";
    if (s(f, "website")) redirect(`/w/${handle}/plain`);
    const l = await loadPublicLane(handle);
    if (!l) notFound();
    const gate = await guard(handle, l, "hold");
    const bookGate = await guard(handle, l, "book");
    let token = "";
    try {
      const name = s(f, "name");
      const contact = s(f, "contact");
      if (name.length < 2) throw new HttpError(400, "missing", MSG.name);
      const h = await createHold(handle, s(f, "service"), s(f, "start"), l.isDemo ? await demoSid(true) : null, gate);
      token = (await confirmHold(handle, { holdToken: h.holdToken, name, contact, note: s(f, "note") }, bookGate)).publicToken;
    } catch (e) {
      redirect(`/w/${handle}/plain?service=${encodeURIComponent(s(f, "service"))}&date=${encodeURIComponent(s(f, "date"))}&${errQuery(e)}#counter`);
    }
    redirect(`/c/${token}`);
  }

  async function join(f: FormData) {
    "use server";
    const l = await loadPublicLane(handle);
    if (!l) notFound();
    const gate = await guard(handle, l, "subscribe");
    const email = s(f, "email");
    let url: string | null = null;
    try {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new HttpError(400, "bad_email", MSG.email);
      const h = await headers();
      url = (await subscribe(handle, email, h.get("x-forwarded-for") ?? "local", l.isDemo ? await demoSid(true) : null, gate)).confirmUrl;
    } catch (e) {
      redirect(`/w/${handle}/plain?${errQuery(e)}#postbox`);
    }
    // only the token travels: the page builds the link itself, so a link to this page can never point somewhere else
    const tok = url ? url.split("/n/confirm/")[1] : "";
    redirect(`/w/${handle}/plain?subscribed=1${tok ? `&confirm=${encodeURIComponent(tok)}` : ""}#postbox`);
  }

  const idem = rand(12);
  const errMsg = errText(sp, lane);
  return (
    <main className="plain-lane mx-auto max-w-2xl px-4 py-8 leading-relaxed">
      <p>
        <a href={`/w/${handle}`}>Full website with pictures</a>
      </p>
      {lane.isDemo && (
        <p>
          Demo shop: anything you send appears in the <a href="/demo/galla">demo inbox</a>.
        </p>
      )}
      <h1 className="mt-4 text-3xl font-semibold">{doc.name}</h1>
      {doc.nameHi && (
        <p lang="hi" className="deva text-xl">
          {doc.nameHi}
        </p>
      )}
      <p>{doc.tagline}</p>
      <p>
        <strong>{st.line}</strong> Hours: {hoursSummary(lane.hours)} ({tzLabel(lane.tz)}).
      </p>
      {errMsg && (
        <p role="alert" className="mt-3 border-2 border-[var(--sindoor)] p-2">
          {errMsg}
        </p>
      )}
      <nav aria-label="Pages" className="mt-4">
        <ul className="list-disc pl-6">
          {doc.scenes
            .filter((sc) => (sc === "counter" ? lane.services.length > 0 : sc === "menu" ? lane.menu.length > 0 : sc === "postbox" ? lane.isDemo || emailLive() : true))
            .map((sc) => (
              <li key={sc}>
                <a href={`#${sc}`}>{sc === "counter" ? bookTitle : sceneInfo(sc, modes).title}</a>
              </li>
            ))}
          <li>
            <a href="#chit">Ask a question</a>
          </li>
        </ul>
      </nav>

      {doc.scenes.includes("window") && (
        <section id="window" className="mt-8">
          <h2 className="text-2xl font-semibold">{doc.window.title || "Our work"}</h2>
          <ul className="list-disc pl-6">
            {doc.window.items.map((i) => (
              <li key={i.id}>
                <a href={`/w/${handle}/window/${i.id}`}>{i.title}</a>: {i.blurb}
                {i.price_paise ? `, ${rupees(i.price_paise)}` : ""}
                {i.stamp ? ` (${i.stamp === "sold" ? "sold" : "booked up"})` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}

      {doc.scenes.includes("counter") && lane.services.length > 0 && (
        <section id="counter" className="mt-8">
          <h2 className="text-2xl font-semibold">{bookTitle}</h2>
          <form method="get" action={`/w/${handle}/plain#counter`} className="mt-2 flex flex-wrap items-end gap-2">
            <label>
              Service{" "}
              <select name="service" defaultValue={svcId} className="input">
                {lane.services.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name.en} ({x.minutes} min{x.price_paise ? `, ${rupees(x.price_paise)}` : ""})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Date <input type="date" name="date" defaultValue={date} min={today} max={addDays(today, 30)} className="input" />
            </label>
            <button className="btn">Show free times</button>
          </form>
          {slots && (
            <form action={book} className="mt-3">
              <input type="hidden" name="service" value={svcId} />
              <input type="hidden" name="date" value={date} />
              <fieldset>
                <legend>Free times on {fmtDate(date)} ({tzLabel(lane.tz)})</legend>
                {slots.slots.filter((x) => x.seatsLeft > 0).length === 0 && <p>No free times on that day.</p>}
                {slots.slots
                  .filter((x) => x.seatsLeft > 0)
                  .map((x, i) => (
                    <label key={x.start} className="mr-3 inline-flex min-h-11 items-center gap-1">
                      <input type="radio" name="start" value={x.start} required defaultChecked={i === 0} /> {fmtTime(x.start, lane.tz)}
                    </label>
                  ))}
              </fieldset>
              <label className="mt-2 block">
                Your name <input name="name" required minLength={2} className="input" autoComplete="name" />
              </label>
              <label className="mt-2 block">
                WhatsApp number or email <input name="contact" required className="input" />
              </label>
              <label className="mt-2 block">
                Note (optional) <input name="note" className="input" />
              </label>
              <input type="text" name="website" tabIndex={-1} autoComplete="off" className="absolute -left-[9999px]" aria-hidden="true" />
              <button className="cta mt-3">Book this time</button>
            </form>
          )}
        </section>
      )}

      {doc.scenes.includes("menu") && lane.menu.length > 0 && (
        <section id="menu" className="mt-8">
          <h2 className="text-2xl font-semibold">{sceneInfo("menu", modes).title}</h2>
          <form action={placeOrder}>
            <input type="hidden" name="idem" value={idem} />
            <table className="w-full">
              <tbody>
                {lane.menu.map((m) => (
                  <tr key={m.id}>
                    <td className="py-1">
                      {m.name.en} <small className="text-sm">({m.blurb})</small>
                      {m.daily_cap !== null && <small className="text-sm"> Up to {Math.min(PER_SENDER_MAX, m.daily_cap)} per person.</small>}
                    </td>
                    <td>{rupees(m.price_paise)}</td>
                    <td>
                      <label>
                        <span className="sr-only">Quantity of {m.name.en}</span>
                        <input type="number" name={`q_${m.id}`} min={0} max={50} defaultValue={0} className="input w-20" />
                      </label>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <label className="mt-2 block">
              Pickup day{" "}
              <select name="day" className="input">
                {days.map((d) => (
                  <option key={d} value={d}>
                    {fmtDate(d)}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-2 block">
              Your name <input name="name" required minLength={2} className="input" autoComplete="name" />
            </label>
            <label className="mt-2 block">
              WhatsApp number or email <input name="contact" required className="input" />
            </label>
            <label className="mt-2 block">
              Note (optional) <input name="note" className="input" />
            </label>
            <input type="text" name="website" tabIndex={-1} autoComplete="off" className="absolute -left-[9999px]" aria-hidden="true" />
            <button className="cta mt-3">Place order</button>
          </form>
        </section>
      )}

      {doc.scenes.includes("postbox") && (lane.isDemo || emailLive()) && (
        <section id="postbox" className="mt-8">
          <h2 className="text-2xl font-semibold">Email updates</h2>
          <p>{doc.postbox.pitch}</p>
          {sp.subscribed ? (
            <p role="status">
              {sp.confirm && /^[\w.-]{10,400}$/.test(sp.confirm) ? (
                <>
                  This is a demo shop, so no email was sent. <a href={`/n/confirm/${sp.confirm}`}>Confirm your sign-up here</a>.
                </>
              ) : emailLive() ? (
                "Check your inbox to confirm."
              ) : (
                "Saved. Email updates have not started yet. Nothing is sent to you until you confirm by email."
              )}
            </p>
          ) : (
            <form action={join} className="flex flex-wrap items-end gap-2">
              <label>
                Your email <input type="email" name="email" required className="input" autoComplete="email" />
              </label>
              <button className="btn">Sign up</button>
            </form>
          )}
        </section>
      )}

      {doc.scenes.includes("notice") && (
        <section id="notice" className="mt-8">
          <h2 className="text-2xl font-semibold">Links</h2>
          <ul className="list-disc pl-6">
            {lane.notes.map((n) => (
              <li key={n.id}>
                <a href={`/go/${n.id}`}>{n.label}</a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {doc.scenes.includes("loft") && (
        <section id="loft" className="mt-8">
          <h2 className="text-2xl font-semibold">About us</h2>
          <p>{doc.loft.story}</p>
          <ol className="list-decimal pl-6">
            {doc.loft.steps.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
        </section>
      )}

      {doc.scenes.includes("rooftop") && (
        <section id="rooftop" className="mt-8">
          <h2 className="text-2xl font-semibold">Contact</h2>
          <p>{doc.rooftop.note}</p>
          <ul className="list-disc pl-6">
            {lane.isDemo && (doc.contact.whatsapp || doc.contact.phone || doc.contact.email) && <li>On a real shop, its WhatsApp, phone and email links show here.</li>}
            {!lane.isDemo && doc.contact.whatsapp && (
              <li>
                <a href={`https://wa.me/${doc.contact.whatsapp.replace(/\D/g, "")}`}>WhatsApp</a>
              </li>
            )}
            {!lane.isDemo && doc.contact.phone && (
              <li>
                <a href={`tel:${doc.contact.phone}`}>{doc.contact.phone}</a>
              </li>
            )}
            {!lane.isDemo && doc.contact.email && (
              <li>
                <a href={`mailto:${doc.contact.email}`}>{doc.contact.email}</a>
              </li>
            )}
            {doc.contact.address && <li>{doc.contact.address}</li>}
            {doc.contact.mapPin && (
              <>
                {doc.contact.mapPin.note && <li>Landmark: {doc.contact.mapPin.note}</li>}
                <li>
                  <a href={directionLinks(doc.contact.mapPin, doc.name).google}>Directions in Google Maps</a>
                </li>
                <li>
                  <a href={directionLinks(doc.contact.mapPin, doc.name).osm}>Open on OpenStreetMap</a>
                </li>
              </>
            )}
          </ul>
        </section>
      )}

      <section id="chit" className="mt-8">
        <h2 className="text-2xl font-semibold">Ask a question</h2>
        <form action={sendChit}>
          <input type="hidden" name="idem" value={idem + "c"} />
          {doc.chitFields.map((f) => (
            <label key={f.key} className="mt-2 block">
              {f.label}
              {f.required ? " *" : ""}{" "}
              {f.type === "long" ? (
                <textarea name={`f_${f.key}`} required={f.required} className="input" rows={3} />
              ) : f.type === "chips" ? (
                <select name={`f_${f.key}`} className="input" required={f.required}>
                  <option value="">Choose</option>
                  {f.options?.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              ) : (
                <input name={`f_${f.key}`} type={f.type === "date" ? "date" : f.type === "count" ? "number" : "text"} required={f.required} className="input" />
              )}
            </label>
          ))}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" className="absolute -left-[9999px]" aria-hidden="true" />
          <button className="cta mt-3">Send</button>
        </form>
      </section>
      <p className="mt-10 text-sm">
        <a href="/privacy">Privacy</a> · <a href={`/report?lane=${handle}`}>Report</a>
      </p>
    </main>
  );
}
