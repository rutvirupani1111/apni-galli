// The visitor's own chit, order or booking, reached by its unguessable link. The ticket's share button sends a
// second, read-only link (share_token): it shows the same status but cannot cancel, reschedule or erase anything.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { withSystem } from "@/lib/db";
import { ampm, fmtDate, fmtTime, tzLabel } from "@/lib/time";
import { icsFile, orderCode, rupees, upiLink, UPI_RE } from "@/lib/money";
import type { LaneDoc } from "@/lib/doc";
import { triadVars } from "@/lib/palette";
import { dna } from "@/lib/dna";
import { HANDLE_RE, hoursOf, revalidateLane } from "@/lib/lane";
import { emailLive } from "@/lib/email";
import { EXPIRED_PREFIX, UNPAID_HOURS, cancelBooking } from "@/lib/visitor";
import { intervalsFor, type HoursRule, type Closure } from "@/lib/status";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your order or booking", robots: { index: false } };

type Chit = {
  kind: "chit";
  id: string;
  ck: "enquiry" | "order";
  status: string;
  fields: Record<string, string | number>;
  lines: { name: string; qty: number; price_paise: number }[] | null;
  total_paise: number | null;
  pickup_day: string | null;
  read_at: string | null;
  paid_marked_at: string | null;
  decline_reason: string | null;
  erased_at: string | null;
  created_at: string;
  handle: string;
  tz: string;
  doc: LaneDoc;
  is_demo: boolean;
  shared: boolean;
  /** the private token, used only to derive the order code; never rendered */
  pt: string;
  replies: { body: string; created_at: string }[];
  lane_id: string;
  hours: { hours: HoursRule[]; closures: Closure[] } | null;
};
type Booking = {
  kind: "booking";
  id: string;
  status: string;
  slot_s: string;
  slot_e: string;
  service: string;
  visitor_name: string;
  created_at: string;
  handle: string;
  tz: string;
  doc: LaneDoc;
  is_demo: boolean;
  shared: boolean;
  /** after a reschedule: the new booking's link (the share link when this page was opened through one) and start */
  moved_token: string | null;
  moved_s: string | null;
  /** a move the shop has not confirmed yet: the new request's link and start (this booking stays until then) */
  moving_token: string | null;
  moving_s: string | null;
  /** this booking is that new request: the start of the booking it would replace, and that booking's link */
  replaces_s: string | null;
  replaces_token: string | null;
  decline_reason: string | null;
  auto: boolean;
  public_token: string | null;
};

async function load(token: string): Promise<Chit | Booking | null> {
  if (!/^[\w-]{16,40}$/.test(token)) return null;
  return withSystem(async (q) => {
    const c = await q.query<Omit<Chit, "kind" | "replies" | "ck"> & { ck: Chit["ck"] }>(
      `select c.id, c.kind as ck, c.status, c.fields, c.lines, c.total_paise, to_char(c.pickup_day,'YYYY-MM-DD') as pickup_day, c.read_at, c.paid_marked_at,
              c.decline_reason, c.erased_at, c.created_at, l.handle, l.tz, v.doc, l.is_demo, c.public_token <> $1 as shared, c.public_token as pt, c.lane_id
         from chits c join lanes l on l.id = c.lane_id join lane_versions v on v.id = l.published_version_id where c.public_token = $1 or c.share_token = $1`,
      [token],
    );
    if (c[0]) {
      const replies = await q.query<{ body: string; created_at: string }>("select body, created_at from chit_replies where chit_id = $1 order by created_at", [c[0].id]);
      // an order's page says when pickup is open on its day
      const hours = c[0].ck === "order" ? await hoursOf(q, c[0].lane_id) : null;
      return { kind: "chit", ...c[0], replies, hours };
    }
    const b = await q.query<Omit<Booking, "kind">>(
      `select b.id, b.status, lower(b.slot) as slot_s, upper(b.slot) as slot_e, s.name->>'en' as service, b.visitor_name, b.created_at, l.handle, l.tz, v.doc, l.is_demo,
              b.public_token is distinct from $1 as shared,
              case when b.public_token is distinct from $1 then nb.share_token else nb.public_token end as moved_token, lower(nb.slot) as moved_s,
              case when b.public_token is distinct from $1 then mv.share_token else mv.public_token end as moving_token, lower(mv.slot) as moving_s,
              lower(ob.slot) as replaces_s, case when b.public_token is distinct from $1 then ob.share_token else ob.public_token end as replaces_token,
              b.decline_reason, s.auto_confirm as auto, b.public_token
         from bookings b join services s on s.id = b.service_id join lanes l on l.id = b.lane_id join lane_versions v on v.id = l.published_version_id
         left join bookings nb on nb.id = b.replaced_by and nb.status in ('pending','confirmed','done')
         left join lateral (select x.share_token, x.public_token, x.slot from bookings x where x.replaces = b.id and x.status = 'pending' order by x.created_at desc limit 1) mv on true
         left join bookings ob on ob.id = b.replaces and ob.status in ('pending','confirmed') and b.status in ('pending','declined','cancelled')
        where b.public_token = $1 or b.share_token = $1`,
      [token],
    );
    return b[0] ? { kind: "booking", ...b[0] } : null;
  });
}


function Gone({ title, line, handle }: { title: string; line: string; handle?: string }) {
  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <h1 className="mast t-mast">{title}</h1>
      <p className="mt-3">{line}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        {handle && (
          <a className="cta" href={`/w/${handle}`}>
            Back to the shop
          </a>
        )}
        <a className="cta cta-ghost" href="/">
          Apni Galli home
        </a>
      </div>
    </main>
  );
}

export default async function ChitStatus({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { token } = await params;
  const sp = await searchParams;
  const back = sp.h && HANDLE_RE.test(sp.h) ? sp.h : undefined;
  if (sp.deleted) return <Gone title="Deleted" line="Your message, its replies and any attachment have been removed from our database." handle={back} />;
  const x = await load(token);
  if (!x) notFound();
  const d = dna(x.doc.seed, x.doc.pins);
  const mail = emailLive() && !x.is_demo;
  const tzNote = tzLabel(x.tz);

  async function del(f: FormData) {
    "use server";
    // A visitor can erase their own message or order (DPDP / GDPR), and must type DELETE to do it. An open one goes
    // completely. A confirmed, paid or finished order is the seller's record of a sale: its name, contact
    // and note are wiped, but the order, its total and its payment stamp stay, and its stock never comes back.
    if (String(f.get("confirm") ?? "").trim().toUpperCase() !== "DELETE") redirect(`/c/${token}?confirm=1#erase`);
    const out = await withSystem(async (q) => {
      const c = await q.query<{ id: string; kind: string; lines: { item_id: string; qty: number }[] | null; pickup_day: string | null; status: string; paid: boolean; handle: string; is_demo: boolean }>(
        `select c.id, c.kind, c.lines, to_char(c.pickup_day,'YYYY-MM-DD') as pickup_day, c.status, c.paid_marked_at is not null as paid, l.handle, l.is_demo
           from chits c join lanes l on l.id = c.lane_id where c.public_token = $1 for update of c`,
        [token],
      );
      const ch = c[0];
      if (!ch) return null;
      const keep = ch.paid || ["confirmed", "paid", "done"].includes(ch.status) || (ch.kind === "order" && ch.status === "archived");
      if (keep) {
        await q.query(
          `update chits set fields = jsonb_build_object('name', 'Name removed'), search = null, search_text = '', erased_at = now(),
                  sender_hash = 'erased:' || id::text, updated_at = now() where id = $1`,
          [ch.id],
        );
        await q.query("delete from attachments where chit_id = $1", [ch.id]);
        return { kept: true, handle: ch.handle };
      }
      if (ch.kind === "order" && ch.lines && ch.pickup_day && ["new", "read", "replied"].includes(ch.status) && !ch.is_demo) {
        for (const l of ch.lines) await q.query("update item_day_stock set sold = greatest(0, sold - $3) where item_id = $1 and day = $2", [l.item_id, ch.pickup_day, l.qty]);
      }
      await q.query("delete from chits where id = $1", [ch.id]);
      return { kept: false, handle: ch.handle };
    });
    if (!out) redirect(`/c/${token}`);
    if (out.kept) redirect(`/c/${token}?erased=1`);
    redirect(`/c/${token}?deleted=1&h=${out.handle}`);
  }
  async function cancel(f: FormData) {
    "use server";
    if (f.get("confirm") !== "yes") redirect(`/c/${token}#cancel`);
    // the shop is told: the cancellation shows in its inbox until it has been seen
    const h = await cancelBooking(token);
    if (h) revalidateLane(h);
    redirect(`/c/${token}`);
  }

  const shell = (children: React.ReactNode) => (
    <main className="min-h-dvh px-4 py-8" style={{ ...(triadVars(d.palette) as React.CSSProperties), background: "linear-gradient(var(--sky-1), var(--chalk) 45%)" }}>
      <div className="mx-auto max-w-lg">
        <a href={`/w/${x.handle}`} className="sign name-plate inline-block rounded border-2 border-[#1e1b18] px-3 py-1 text-xl" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
          {x.doc.name}
        </a>
        {x.is_demo && (
          <p className="mt-3 text-sm">
            This is a demo shop. To answer as the shop owner, open the{" "}
            <a className="font-semibold underline underline-offset-2" href="/demo/galla">
              demo inbox
            </a>
            .
          </p>
        )}
        {x.shared && <p className="mt-3 rounded border-2 border-dashed border-[var(--soot)] px-2 py-1 text-sm">This is a shared link. You can see the status, but you cannot change anything.</p>}
        {children}
      </div>
    </main>
  );

  if (x.kind === "booking") {
    const live = ["pending", "confirmed"].includes(x.status) && new Date(x.slot_s) > new Date();
    const label: Record<string, string> = { confirmed: "CONFIRMED", pending: "WAITING", cancelled: "CANCELLED", declined: "DECLINED", done: "DONE" };
    const at = (iso: string) => `${fmtDate(iso, x.tz)}, ${fmtTime(iso, x.tz)}`;
    // a calendar file only once the time is confirmed
    const ics =
      x.status === "confirmed" && live
        ? `data:text/calendar;charset=utf-8,${encodeURIComponent(icsFile({ uid: x.public_token ?? x.id, start: new Date(x.slot_s), end: new Date(x.slot_e), title: `${x.service}, ${x.doc.name}`, where: x.doc.contact.address }))}`
        : null;
    return shell(
      <>
      {x.status === "pending" && <AutoRefresh />}
      <div className="chit mt-6 px-5 pb-6 pt-7 text-[#1e1b18]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[#4a4038]">Booking</p>
            <h1 className="sign mt-1 text-3xl">{x.service}</h1>
          </div>
          <span className={`stamp text-xl ${x.status === "confirmed" ? "" : "!text-[var(--enamel-blue)]"}`}>{x.status === "cancelled" && x.moved_token ? "MOVED" : (label[x.status] ?? x.status.toUpperCase())}</span>
        </div>
        <p className="mt-4 font-semibold">
          {fmtDate(x.slot_s, x.tz, { long: true })}, {fmtTime(x.slot_s, x.tz)} to {fmtTime(x.slot_e, x.tz)} {tzNote}
        </p>
        {x.status === "pending" && <p className="mt-1">Waiting for confirmation from {x.doc.name}. This page updates when they answer.</p>}
        {x.status === "pending" && x.replaces_s && (
          <p className="mt-2 rounded border-2 border-dashed border-[#1e1b18] p-2 text-sm">
            This is a change of time. Your booking on {at(x.replaces_s)} stays until {x.doc.name} confirms this new time.
          </p>
        )}
        {live && x.moving_token && x.moving_s && (
          <p className="mt-2 rounded border-2 border-dashed border-[#1e1b18] p-2 text-sm">
            You asked to move this to{" "}
            <a className="font-semibold underline" href={`/c/${x.moving_token}`}>
              {at(x.moving_s)}
            </a>
            . This booking stays until {x.doc.name} confirms the new time.
          </p>
        )}
        {x.status === "declined" && (
          <p className="mt-2 rounded border-2 border-[var(--sindoor)] p-2">
            {x.doc.name} declined {x.replaces_s ? "this change of time" : "this booking"}
            {x.decline_reason ? `: ${x.decline_reason}` : "."}
          </p>
        )}
        {["declined", "cancelled"].includes(x.status) && x.replaces_s && x.replaces_token && (
          <p className="mt-2">
            Your booking on{" "}
            <a className="font-semibold underline underline-offset-2" href={`/c/${x.replaces_token}`}>
              {at(x.replaces_s)}
            </a>{" "}
            is still on.
          </p>
        )}
        {x.status === "cancelled" && x.moved_token && x.moved_s && (
          <p className="mt-2">
            Moved to{" "}
            <a className="tap font-semibold underline" href={`/c/${x.moved_token}`}>
              {fmtDate(x.moved_s, x.tz)}, {fmtTime(x.moved_s, x.tz)}
            </a>
          </p>
        )}
        {!x.shared && <p className="mt-1">Name: {x.visitor_name}</p>}
        {live && !x.shared && (
          <div className="mt-5 flex flex-wrap items-start gap-2">
            {ics && (
              <a className="btn" href={ics} download="booking.ics">
                Add to calendar
              </a>
            )}
            {!x.moving_token && (
              <a className="btn" href={`/w/${x.handle}/counter?reschedule=${token}`}>
                Change time
              </a>
            )}
            <details id="cancel" className="confirm-step" open={sp.cancel === "1" || undefined}>
              <summary className="btn">Cancel booking</summary>
              <form action={cancel} className="mt-2 rounded border-2 border-[var(--sindoor)] p-3">
                <input type="hidden" name="confirm" value="yes" />
                <p className="text-sm">Cancel this booking? The time opens up for someone else, and this cannot be undone.</p>
                <button className="btn mt-2" style={{ borderColor: "var(--sindoor)", color: "var(--sindoor)" }}>
                  Yes, cancel it
                </button>
              </form>
            </details>
          </div>
        )}
      </div>
      <p className="mt-6 flex flex-wrap gap-x-6 gap-y-2">
        {["cancelled", "declined"].includes(x.status) && !x.moved_token && !x.replaces_s && !x.shared && (
          <a className="tap font-semibold underline" href={`/w/${x.handle}/counter`}>
            Book another time
          </a>
        )}
        <a className="tap underline" href={`/w/${x.handle}`}>
          ← Back to {x.doc.name}
        </a>
      </p>
    </>,
    );
  }

  const paid = !!x.paid_marked_at;
  const order = x.ck === "order";
  const steps = [
    { k: "Sent", on: true },
    { k: "Seen", on: !!x.read_at || x.status !== "new" },
    // an order is confirmed only by the shop confirming it (or marking it paid): a reply alone confirms nothing
    order ? { k: "Confirmed", on: ["confirmed", "paid", "done"].includes(x.status) } : { k: "Replied", on: x.replies.length > 0 },
    ...(order ? [{ k: "Paid", on: paid }] : []),
  ];
  const code = orderCode(x.pt);
  const vpa = x.doc.upi.vpa;
  const open = order && ["new", "read", "replied"].includes(x.status) && !paid;
  const upi = order && !x.is_demo && vpa && UPI_RE.test(vpa) && x.total_paise ? upiLink({ vpa, name: x.doc.upi.name || x.doc.name, paise: x.total_paise, note: `Order ${code}` }) : null;
  const deadline = new Date(new Date(x.created_at).getTime() + (x.is_demo ? UNPAID_HOURS.demo : UNPAID_HOURS.real) * 3600000);
  const reason = x.decline_reason ?? "";
  const expired = x.status === "declined" && (reason.startsWith(EXPIRED_PREFIX) || reason.startsWith("Samay khatam"));
  // the shop's form order (the database keeps its own key order); keys the form no longer has come last
  const formRank = (k: string) => {
    const i = order ? ["name", "note"].indexOf(k) : x.doc.chitFields.findIndex((f) => f.key === k);
    return i === -1 ? 99 : i;
  };
  const fields = Object.entries(x.fields)
    .filter(([k, v]) => k !== "contact" && k !== "about" && v !== null && String(v).trim() !== "" && !(x.shared && ["name", "note"].includes(k)))
    .sort(([a], [b]) => formRank(a) - formRank(b));
  const about = typeof x.fields.about === "string" && x.fields.about ? x.fields.about : null;
  const pickupHours = order && x.pickup_day && x.hours ? intervalsFor(x.pickup_day, { tz: x.tz, ...x.hours }) : [];
  const wa = x.doc.contact.whatsapp?.replace(/\D/g, "");
  const waiting = x.status !== "declined" && !x.erased_at && (order ? open : x.replies.length === 0);
  const keeps = paid || ["confirmed", "paid", "done"].includes(x.status) || (order && x.status === "archived");
  // an order's own fields are fixed; an enquiry's labels come from the shop's form
  const fieldLabel = (k: string) => (order ? ({ name: "Name", note: "Note" } as Record<string, string>)[k] : undefined) ?? x.doc.chitFields.find((f) => f.key === k)?.label ?? k.replace(/_/g, " ");
  const fieldValue = (k: string, v: string | number) => (x.doc.chitFields.find((f) => f.key === k)?.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? fmtDate(String(v), x.tz, { year: true }) : String(v));

  return shell(
    <>
      {waiting && !x.shared && <AutoRefresh />}
      <h1 className="mast t-mast mt-6">{order ? `Order ${code}` : "Your question"}</h1>
      <ol className="mt-5 grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0,1fr))` }} aria-label="Progress">
        {steps.map((s, i) => (
          <li key={s.k} className="text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-full border-2 border-[var(--soot)] font-semibold" style={{ background: s.on ? "color-mix(in srgb, var(--lane-a) 72%, #1e1b18)" : "transparent", color: s.on ? "#fff4e0" : "var(--muted)", borderStyle: s.on ? "solid" : "dashed" }} aria-hidden="true">
              {s.on ? "✓" : i + 1}
            </span>
            <span className="mt-1 block text-sm font-semibold">{s.k}</span>
            <span className="sr-only">{s.on ? "done" : "not yet"}</span>
          </li>
        ))}
      </ol>
      {open && (
        <p className="mt-4 rounded border-2 border-dashed border-[var(--soot)] p-2 text-sm">
          Not confirmed yet. If {x.doc.name} does not confirm by {fmtDate(deadline, x.tz)}, {fmtTime(deadline, x.tz)} {tzNote}, this order is cancelled and the stock goes back.
        </p>
      )}
      {x.status === "declined" &&
        (expired ? (
          <p className="mt-4 rounded border-2 border-[var(--sindoor)] p-2">This order was not confirmed in time, so it was cancelled and the stock went back. You can place a new order.</p>
        ) : reason === "Closed by the shop" ? (
          <p className="mt-4 rounded border-2 border-[var(--sindoor)] p-2">{x.doc.name} closed this order without confirming it.</p>
        ) : (
          <p className="mt-4 rounded border-2 border-[var(--sindoor)] p-2">
            {x.doc.name} declined this {order ? "order" : "request"}
            {reason ? `: ${reason}` : "."}
          </p>
        ))}
      {x.erased_at && !x.shared && <p className="mt-4 rounded border-2 border-dashed border-[var(--soot)] p-2 text-sm">Your name, contact and note were deleted. The shop keeps the order itself for its accounts.</p>}

      <div className="chit mt-6 px-5 pb-6 pt-7 text-[#1e1b18]">
        {order && (
          <>
            <ul className="space-y-0.5">
              {x.lines?.map((l, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>
                    {l.qty} × {l.name}
                  </span>
                  <span className="tabular-nums">{rupees(l.qty * l.price_paise)}</span>
                </li>
              ))}
              <li className="flex justify-between border-t-2 border-dashed border-[#1e1b18] pt-1 font-semibold">
                <span>Total</span>
                <span className="tabular-nums">{rupees(x.total_paise ?? 0)}</span>
              </li>
            </ul>
            {x.pickup_day && (
              <p className="mt-2 font-semibold">
                Pickup: {fmtDate(x.pickup_day)}
                {pickupHours.length > 0 && `, ${pickupHours.map(([a, b]) => `${ampm(a)} to ${ampm(b)}`).join(" and ")}`}
              </p>
            )}
            {x.doc.menu.pickupNote && <p className="mt-1 text-sm">{x.doc.menu.pickupNote}</p>}
          </>
        )}
        {about && <p className="mt-3 font-semibold">About: {about}</p>}
        {fields.length > 0 && (
          <dl className="mt-3 grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5">
            {fields.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="font-semibold text-[#4a4038]">{fieldLabel(k)}</dt>
                <dd className="min-w-0 break-words">{fieldValue(k, v)}</dd>
              </div>
            ))}
          </dl>
        )}
        {paid ? (
          <div className="mt-4 flex justify-end">
            <span className="stamp stamp-in text-3xl">PAID</span>
          </div>
        ) : order && x.status !== "declined" ? (
          <p className="mt-4 text-sm font-semibold">Payment not received yet. It shows here as paid once {x.doc.name} marks it.</p>
        ) : null}
        {upi && !paid && x.status !== "declined" && (
          <a className="cta mt-3" href={upi}>
            Pay {rupees(x.total_paise ?? 0)} by UPI
          </a>
        )}
        {order && x.is_demo && !paid && x.status !== "declined" && (
          <div className="mt-3 rounded border-2 border-dashed border-[#1e1b18] p-3 text-sm" aria-disabled="true">
            <p className="font-semibold">Pay by UPI (sample)</p>
            <p>On a real shop, the customer pays the owner directly by UPI here.</p>
          </div>
        )}
        {order && wa && !x.shared && x.status !== "declined" && (
          x.is_demo ? (
            <p className="mt-3 text-sm">On a real shop, a button here opens WhatsApp with a message to {x.doc.name}.</p>
          ) : (
            <a className="btn mt-3" href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hello ${x.doc.name}, about my order ${code}`)}`} target="_blank" rel="noreferrer">
              Message {x.doc.name} on WhatsApp
            </a>
          )
        )}
      </div>

      <section className="mt-6">
        <h2 className="sign text-2xl">Replies</h2>
        {x.replies.length === 0 ? (
          <p className="text-[var(--muted)]">{mail ? "No reply yet. Come back to this page, or check your email." : "No reply yet. Keep this link: the reply will appear here."}</p>
        ) : (
          <ul className="mt-2 space-y-3">
            {x.replies.map((r, i) => (
              <li key={i} className="rounded-md border-2 border-[var(--soot)] bg-[var(--chalk)] p-3" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
                <p className="whitespace-pre-wrap">{r.body}</p>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  {fmtDate(r.created_at, x.tz)}, {fmtTime(r.created_at, x.tz)} {tzNote}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="mt-6">
        <a className="tap underline" href={`/w/${x.handle}`}>
          ← Back to {x.doc.name}
        </a>
      </p>
      {!x.shared && !x.erased_at && (
        <details id="erase" className="confirm-step mt-10 border-t-2 border-dashed border-[var(--line)] pt-4" open={sp.confirm === "1" || undefined}>
          <summary className="btn">{keeps ? "Delete my details" : order ? "Delete this order" : "Delete this message"}</summary>
          <form action={del} className="mt-3 rounded border-2 border-[var(--sindoor)] p-3">
            <p className="text-sm">
              {keeps
                ? "This order is confirmed or paid, so the shop keeps it for its accounts. Your name, contact and note will be deleted for good."
                : "This, its replies and any attachment will be deleted for good. This cannot be undone."}
            </p>
            <label className="lbl" htmlFor="erase-word">
              Type DELETE to confirm
            </label>
            <input id="erase-word" name="confirm" className="input mt-1 max-w-[12rem] uppercase" autoComplete="off" required pattern="[Dd][Ee][Ll][Ee][Tt][Ee]" aria-invalid={sp.confirm === "1" || undefined} />
            {sp.confirm === "1" && <p className="err mt-1">Please type DELETE to confirm.</p>}
            <button className="btn mt-3" style={{ borderColor: "var(--sindoor)", color: "var(--sindoor)" }}>
              Delete for good
            </button>
          </form>
        </details>
      )}
      {sp.erased && (
        <p className="mt-4 text-sm" role="status">
          Done. Your details were deleted.
        </p>
      )}
    </>,
  );
}
