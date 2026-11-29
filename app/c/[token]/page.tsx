// The visitor's own chit, order or booking, reached by its unguessable link. The ticket's share button sends a
// second, read-only link (share_token): it shows the same status but cannot cancel, reschedule or erase anything.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { withSystem } from "@/lib/db";
import { fmtInTz } from "@/lib/time";
import { orderCode, rupees, upiLink, UPI_RE } from "@/lib/money";
import type { LaneDoc } from "@/lib/doc";
import { triadVars } from "@/lib/palette";
import { dna } from "@/lib/dna";
import { HANDLE_RE, revalidateLane } from "@/lib/lane";
import { emailLive } from "@/lib/email";
import { EXPIRED_PREFIX } from "@/lib/visitor";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Aapki chit", robots: { index: false } };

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
};
type Booking = { kind: "booking"; id: string; status: string; slot_s: string; slot_e: string; service: string; visitor_name: string; created_at: string; handle: string; tz: string; doc: LaneDoc; is_demo: boolean; shared: boolean };

async function load(token: string): Promise<Chit | Booking | null> {
  if (!/^[\w-]{16,40}$/.test(token)) return null;
  return withSystem(async (q) => {
    const c = await q.query<Omit<Chit, "kind" | "replies" | "ck"> & { ck: Chit["ck"] }>(
      `select c.id, c.kind as ck, c.status, c.fields, c.lines, c.total_paise, to_char(c.pickup_day,'YYYY-MM-DD') as pickup_day, c.read_at, c.paid_marked_at,
              c.decline_reason, c.erased_at, c.created_at, l.handle, l.tz, v.doc, l.is_demo, c.public_token <> $1 as shared, c.public_token as pt
         from chits c join lanes l on l.id = c.lane_id join lane_versions v on v.id = l.published_version_id where c.public_token = $1 or c.share_token = $1`,
      [token],
    );
    if (c[0]) {
      const replies = await q.query<{ body: string; created_at: string }>("select body, created_at from chit_replies where chit_id = $1 order by created_at", [c[0].id]);
      return { kind: "chit", ...c[0], replies };
    }
    const b = await q.query<Omit<Booking, "kind">>(
      `select b.id, b.status, lower(b.slot) as slot_s, upper(b.slot) as slot_e, s.name->>'en' as service, b.visitor_name, b.created_at, l.handle, l.tz, v.doc, l.is_demo,
              b.public_token is distinct from $1 as shared
         from bookings b join services s on s.id = b.service_id join lanes l on l.id = b.lane_id join lane_versions v on v.id = l.published_version_id
        where b.public_token = $1 or b.share_token = $1`,
      [token],
    );
    return b[0] ? { kind: "booking", ...b[0] } : null;
  });
}

/** "Sun, 29 Nov" for a plain YYYY-MM-DD pickup day. */
const fmtDay = (d: string) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

function Gone({ title, line, handle }: { title: string; line: string; handle?: string }) {
  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <h1 className="mast t-mast">{title}</h1>
      <p className="mt-3">{line}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        {handle && (
          <a className="cta" href={`/w/${handle}`}>
            Galli pe wapas
          </a>
        )}
        <a className="cta cta-ghost" href="/">
          Apni Galli
        </a>
      </div>
    </main>
  );
}

export default async function ChitStatus({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { token } = await params;
  const sp = await searchParams;
  const back = sp.h && HANDLE_RE.test(sp.h) ? sp.h : undefined;
  if (sp.deleted) return <Gone title="Chit mita di" line="Aapki chit, uske jawab aur attachment database se hata diye gaye." handle={back} />;
  const x = await load(token);
  if (!x) notFound();
  const d = dna(x.doc.seed, x.doc.pins);
  const mail = emailLive() && !x.is_demo;

  async function del(f: FormData) {
    "use server";
    // A visitor can erase their own chit (DPDP / GDPR), and must type MITAO to do it. An open chit goes
    // completely. A confirmed, paid or finished order is the seller's record of a sale: its name, contact
    // and note are wiped, but the order, its total and its payment stamp stay, and its stock never comes back.
    if (String(f.get("confirm") ?? "").trim().toUpperCase() !== "MITAO") redirect(`/c/${token}?confirm=1#mitao`);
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
          `update chits set fields = jsonb_build_object('name', 'Naam mitaya gaya'), search = null, search_text = '', erased_at = now(),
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
    const h = await withSystem(async (q) => {
      const r = await q.query<{ handle: string }>(
        "update bookings b set status = 'cancelled', updated_at = now() from lanes l where b.public_token = $1 and l.id = b.lane_id and b.status in ('pending','confirmed') and lower(b.slot) > now() returning l.handle",
        [token],
      );
      return r[0]?.handle;
    });
    if (h) revalidateLane(h);
    redirect(`/c/${token}`);
  }

  const shell = (children: React.ReactNode) => (
    <main className="min-h-dvh px-4 py-8" style={{ ...(triadVars(d.palette) as React.CSSProperties), background: "linear-gradient(var(--sky-1), var(--chalk) 45%)" }}>
      <div className="mx-auto max-w-lg">
        <a href={`/w/${x.handle}`} className="sign inline-block rounded border-2 border-[#1e1b18] px-3 py-1 text-xl" style={{ background: "var(--lane-a)", color: "var(--on-lane-a)", boxShadow: "var(--shadow-paper-sm)" }}>
          {x.doc.name}
        </a>
        {x.is_demo && (
          <p className="mono mt-2 text-xs">
            Demo galli. Owner ki taraf se jawab dene ke liye{" "}
            <a className="tap underline" href="/demo/galla">
              demo Galla
            </a>{" "}
            kholo.
          </p>
        )}
        {x.shared && <p className="mono mt-2 rounded border-2 border-dashed border-[var(--soot)] px-2 py-1 text-xs">Yeh share kiya hua link hai: status dekh sakte ho, badal nahi sakte.</p>}
        {children}
      </div>
    </main>
  );

  if (x.kind === "booking") {
    const live = ["pending", "confirmed"].includes(x.status) && new Date(x.slot_s) > new Date();
    return shell(
      <div className="chit mt-6 px-5 pb-6 pt-7 text-[#1e1b18]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="mono text-[#4a4038]">BOOKING</p>
            <h1 className="sign mt-1 text-3xl">{x.service}</h1>
          </div>
          <span className={`stamp text-xl ${x.status === "confirmed" ? "" : "!text-[var(--enamel-blue)]"}`}>{{ confirmed: "PAKKA", pending: "PENDING", cancelled: "CANCELLED", declined: "DECLINED", done: "HO GAYA" }[x.status] ?? x.status}</span>
        </div>
        <p className="mono mt-4">
          {fmtInTz(x.slot_s, x.tz, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })} ({x.tz})
        </p>
        {!x.shared && <p className="mt-1">Naam: {x.visitor_name}</p>}
        {live && !x.shared && (
          <div className="mt-5 flex flex-wrap items-start gap-2">
            <a className="btn" href={`/w/${x.handle}/counter?reschedule=${token}`}>
              Reschedule
            </a>
            <details id="cancel" className="confirm-step" open={sp.cancel === "1" || undefined}>
              <summary className="btn">Cancel booking</summary>
              <form action={cancel} className="mt-2 rounded border-2 border-[var(--sindoor)] p-3">
                <input type="hidden" name="confirm" value="yes" />
                <p className="text-sm">Pakka cancel karna hai? Slot kisi aur ke liye khul jayega, aur yeh wapas nahi hoga.</p>
                <button className="btn mt-2" style={{ borderColor: "var(--sindoor)", color: "var(--sindoor)" }}>
                  Haan, cancel karo
                </button>
              </form>
            </details>
          </div>
        )}
      </div>,
    );
  }

  const paid = !!x.paid_marked_at;
  const order = x.ck === "order";
  const steps = [
    { k: "Bheji", on: true, at: x.created_at },
    { k: "Padha", on: !!x.read_at || x.status !== "new", at: x.read_at },
    { k: order ? "Pakka" : "Jawab aaya", on: order ? ["confirmed", "paid", "done"].includes(x.status) || x.replies.length > 0 : x.replies.length > 0, at: x.replies[0]?.created_at ?? null },
    ...(order ? [{ k: "Chukta", on: paid, at: x.paid_marked_at }] : []),
  ];
  const code = orderCode(x.pt);
  const vpa = x.doc.upi.vpa;
  const upi = order && vpa && UPI_RE.test(vpa) && x.total_paise ? upiLink({ vpa, name: x.doc.upi.name || x.doc.name, paise: x.total_paise, note: `Order ${code}` }) : null;
  const expired = x.status === "declined" && (x.decline_reason ?? "").startsWith(EXPIRED_PREFIX);
  const fields = Object.entries(x.fields).filter(([k, v]) => k !== "contact" && v !== null && String(v).trim() !== "" && !(x.shared && ["name", "note"].includes(k)));
  const keeps = paid || ["confirmed", "paid", "done"].includes(x.status) || (order && x.status === "archived");

  return shell(
    <>
      <h1 className="mast t-mast mt-6">{order ? `Order ${code}` : "Aapki chit"}</h1>
      <ol className="mt-5 grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0,1fr))` }} aria-label="Status">
        {steps.map((s, i) => (
          <li key={s.k} className="text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-full border-2 border-[var(--soot)] font-semibold" style={{ background: s.on ? "var(--lane-a)" : "transparent", color: s.on ? "var(--on-lane-a)" : "var(--muted)", animation: s.on ? `plane-land 330ms ${i * 90}ms var(--spring-ui) both` : undefined }}>
              {i + 1}
            </span>
            <span className="mono mt-1 block text-xs">{s.k}</span>
            <span className="sr-only">{s.on ? "done" : "not yet"}</span>
          </li>
        ))}
      </ol>
      {x.status === "declined" &&
        (expired ? (
          <p className="mt-4 rounded border-2 border-[var(--sindoor)] p-2">Yeh order time pe pakka nahi hua, isliye band ho gaya aur stock wapas chala gaya. Chahiye to dobara order karo.</p>
        ) : (
          <p className="mt-4 rounded border-2 border-[var(--sindoor)] p-2">Owner ne mana kiya{x.decline_reason ? `: ${x.decline_reason}` : "."}</p>
        ))}
      {x.erased_at && !x.shared && <p className="mt-4 rounded border-2 border-dashed border-[var(--soot)] p-2 text-sm">Aapka naam, contact aur note mita diye gaye. Order ka hisaab owner ke paas rehta hai.</p>}

      <div className="chit mt-6 px-5 pb-6 pt-7 text-[#1e1b18]">
        {order && (
          <>
            <ul className="mono space-y-0.5">
              {x.lines?.map((l, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>
                    {l.qty} × {l.name}
                  </span>
                  <span>{rupees(l.qty * l.price_paise)}</span>
                </li>
              ))}
              <li className="flex justify-between border-t-2 border-dashed border-[#1e1b18] pt-1 font-medium">
                <span>TOTAL</span>
                <span>{rupees(x.total_paise ?? 0)}</span>
              </li>
            </ul>
            {x.pickup_day && <p className="mono mt-2">PICKUP {fmtDay(x.pickup_day)}</p>}
          </>
        )}
        {fields.length > 0 && (
          <dl className="mt-3 space-y-1">
            {fields.map(([k, v]) => (
              <div key={k} className="flex gap-2">
                <dt className="mono shrink-0 text-[#4a4038]">{(x.doc.chitFields.find((f) => f.key === k)?.label ?? k).toUpperCase()}</dt>
                <dd className="hand min-w-0 break-words">{String(v)}</dd>
              </div>
            ))}
          </dl>
        )}
        {paid ? (
          <div className="mt-4 flex justify-end">
            <span className="stamp stamp-in text-3xl">चुकता / PAID</span>
          </div>
        ) : order && x.status !== "declined" ? (
          <p className="mt-4 text-sm font-semibold">Payment ki pushti baaki.</p>
        ) : null}
        {upi && !paid && x.status !== "declined" && (
          <a className="cta mt-3" href={upi}>
            UPI se {rupees(x.total_paise ?? 0)} bhejo
          </a>
        )}
      </div>

      <section className="mt-6">
        <h2 className="sign text-2xl">Jawab</h2>
        {x.replies.length === 0 ? (
          <p className="text-[var(--muted)]">{mail ? "Abhi jawab nahi aaya. Yeh page wapas kholo, ya email diya hai to wahan bhi aayega." : "Abhi jawab nahi aaya. Yeh link sambhal ke rakho; jawab yahin dikhega."}</p>
        ) : (
          <ul className="mt-2 space-y-3">
            {x.replies.map((r, i) => (
              <li key={i} className="rounded-md border-2 border-[var(--soot)] bg-[var(--chalk)] p-3" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
                <p className="whitespace-pre-wrap">{r.body}</p>
                <p className="mono mt-1 text-xs text-[var(--muted)]">{fmtInTz(r.created_at, x.tz, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="mt-6">
        <a className="tap underline" href={`/w/${x.handle}`}>
          ← Galli pe wapas
        </a>
      </p>
      {!x.shared && !x.erased_at && (
        <details id="mitao" className="confirm-step mt-10 border-t-2 border-dashed border-[var(--line)] pt-4" open={sp.confirm === "1" || undefined}>
          <summary className="btn">{keeps ? "Meri details mitao" : "Meri chit mitao"}</summary>
          <form action={del} className="mt-3 rounded border-2 border-[var(--sindoor)] p-3">
            <p className="text-sm">
              {keeps
                ? "Yeh order pakka ya chukta ho chuka hai, isliye dukaan ka hisaab rahega. Aapka naam, contact aur note hamesha ke liye mit jayenge."
                : "Chit, uske jawab aur attachment hamesha ke liye mit jayenge. Yeh wapas nahi hoga."}
            </p>
            <label className="lbl" htmlFor="mitao-word">
              Pakka karne ke liye MITAO likho
            </label>
            <input id="mitao-word" name="confirm" className="input mt-1 max-w-[12rem] uppercase" autoComplete="off" required pattern="[Mm][Ii][Tt][Aa][Oo]" aria-invalid={sp.confirm === "1" || undefined} />
            {sp.confirm === "1" && <p className="err mt-1">MITAO likhna zaroori hai</p>}
            <button className="btn mt-3" style={{ borderColor: "var(--sindoor)", color: "var(--sindoor)" }}>
              Hamesha ke liye mitao
            </button>
          </form>
        </details>
      )}
      {sp.erased && <p className="mt-4 text-sm" role="status">Ho gaya: aapki details mita di gayi.</p>}
    </>,
  );
}
