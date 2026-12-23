// The tick: every job is idempotent and every sweep runs in chunks of 2,000 rows that commit between chunks.
// Vercel Schedules calls it every 15 minutes (the "galli-tick" schedule in vercel.json: GET with Bearer CRON_SECRET).
// On Hobby each run can land up to 15 minutes late, so two runs can be up to about 30 minutes apart; the reminder
// windows below are 30 minutes wide for that reason. A run delivered twice carries the same ce-id and is skipped.
import { withSystem, type Q } from "@/lib/db";
import { queueMail, isEmail } from "@/lib/email";
import { fmtDate, fmtTime, localDate, tzLabel, tzParts } from "@/lib/time";
import { baseUrl, releaseStaleOrders } from "@/lib/visitor";
import { signToken } from "@/lib/crypto";

export const maxDuration = 60;

async function chunked(sql: string, params: unknown[] = []) {
  let total = 0;
  for (let i = 0; i < 50; i++) {
    const r = await withSystem((q) => q.query<{ n: number }>(sql, params));
    const n = r[0]?.n ?? 0;
    total += n;
    if (n < 2000) break;
  }
  return total;
}

async function claim(q: Q, job: string, key: string) {
  const r = await q.query("insert into job_runs (job, run_key) values ($1,$2) on conflict do nothing returning job", [job, key]);
  return r.length > 0;
}

async function tick() {
  const out: Record<string, number> = {};
  out.expired_holds = await chunked(
    `with x as (select id from bookings where status = 'hold' and expires_at < now() order by id limit 2000 for update skip locked)
     , d as (delete from bookings b using x where b.id = x.id returning 1) select count(*)::int as n from d`,
  );
  out.demo_cleanup =
    (await chunked(`with x as (select id from chits where demo_sid is not null and created_at < now() - interval '24 hours' limit 2000 for update skip locked), d as (delete from chits c using x where c.id = x.id returning 1) select count(*)::int as n from d`)) +
    (await chunked(`with x as (select id from bookings where demo_sid is not null and created_at < now() - interval '24 hours' limit 2000 for update skip locked), d as (delete from bookings b using x where b.id = x.id returning 1) select count(*)::int as n from d`)) +
    (await chunked(`with x as (select id from subscribers where demo_sid is not null and created_at < now() - interval '24 hours' limit 2000 for update skip locked), d as (delete from subscribers s using x where s.id = x.id returning 1) select count(*)::int as n from d`));
  // demo stock is counted per demo session from its own orders, so no demo lane keeps stock rows
  await withSystem((q) => q.query("delete from item_day_stock s using menu_items m, lanes l where s.item_id = m.id and m.lane_id = l.id and l.is_demo"));
  // demo blocks hold for one demo session and one day; the demo desk's op log goes after a day too
  out.demo_blocks = await chunked(`with x as (select b.lane_id, b.sender_hash, b.demo_sid from blocked_senders b join lanes l on l.id = b.lane_id where l.is_demo and (b.demo_sid is null or b.created_at < now() - interval '24 hours') limit 2000), d as (delete from blocked_senders b using x where b.lane_id = x.lane_id and b.sender_hash = x.sender_hash and b.demo_sid is not distinct from x.demo_sid returning 1) select count(*)::int as n from d`);
  out.demo_ops = await chunked(`with x as (select g.op_id from galla_ops g join owners o on o.id = g.owner_id where o.is_demo and g.applied_at < now() - interval '24 hours' limit 2000), d as (delete from galla_ops g using x where g.op_id = x.op_id returning 1) select count(*)::int as n from d`);
  // unpaid, unconfirmed orders past their time give their stock back
  out.stale_orders = 0;
  for (let i = 0; i < 20; i++) {
    const n = await withSystem((q) => releaseStaleOrders(q, null));
    out.stale_orders += n;
    if (n < 500) break;
  }
  out.sessions = await chunked(`with x as (select id from sessions where expires_at < now() limit 2000), d as (delete from sessions s using x where s.id = x.id returning 1) select count(*)::int as n from d`);
  out.rate_buckets = await chunked(`with x as (select key from rate_buckets where refilled_at < now() - interval '1 day' limit 2000), d as (delete from rate_buckets r using x where r.key = x.key returning 1) select count(*)::int as n from d`);
  // each scheduled run leaves one job_runs row (its ce-id and counters, 96 a day); three days of them are kept
  out.tick_log = await chunked(`with x as (select run_key from job_runs where job = 'tick' and ran_at < now() - interval '3 days' limit 2000), d as (delete from job_runs j using x where j.job = 'tick' and j.run_key = x.run_key returning 1) select count(*)::int as n from d`);

  // reminders at about 24 h and about 2 h before the slot; each stamp makes it send once. The windows are
  // 30 minutes wide because runs come every 15 minutes and each can be up to 15 minutes late.
  out.reminders = await withSystem(async (q) => {
    const due = await q.query<{ id: string; which: string; slot_s: string; visitor_contact: string; public_token: string; service: string; tz: string; lane_id: string; owner_id: string; name: string }>(
      `select b.id, case when lower(b.slot) < now() + interval '2 hours 30 minutes' then '2' else '24' end as which, lower(b.slot) as slot_s,
              b.visitor_contact, b.public_token, s.name->>'en' as service, l.tz, l.id as lane_id, l.owner_id, l.draft->>'name' as name
         from bookings b join services s on s.id = b.service_id join lanes l on l.id = b.lane_id
        where b.status = 'confirmed' and not l.is_demo and lower(b.slot) > now()
          and ((lower(b.slot) < now() + interval '24 hours 30 minutes' and b.reminder_24_sent_at is null)
            or (lower(b.slot) < now() + interval '2 hours 30 minutes' and b.reminder_2_sent_at is null))
        limit 500 for update of b skip locked`,
    );
    for (const b of due) {
      if (isEmail(b.visitor_contact ?? "")) {
        await queueMail(q, {
          laneId: b.lane_id,
          ownerId: b.owner_id,
          to: b.visitor_contact,
          kind: `reminder-${b.which}`,
          subject: `Reminder: ${b.service} with ${b.name}, in about ${b.which === "2" ? "2 hours" : "a day"}`,
          text: `${b.service}, ${fmtDate(b.slot_s, b.tz)}, ${fmtTime(b.slot_s, b.tz)} ${tzLabel(b.tz)}.
Change the time or cancel: ${baseUrl()}/c/${b.public_token}`,
        });
      }
      if (b.which === "2") await q.query("update bookings set reminder_2_sent_at = now(), reminder_24_sent_at = coalesce(reminder_24_sent_at, now()) where id = $1", [b.id]);
      else await q.query("update bookings set reminder_24_sent_at = now() where id = $1", [b.id]);
    }
    return due.length;
  });

  // the daily Hisaab digest at 08:00 owner time, once per lane per day
  out.digests = await withSystem(async (q) => {
    const lanes = await q.query<{ id: string; tz: string; email: string; name: string; owner_id: string }>(
      "select l.id, l.tz, o.email, l.draft->>'name' as name, l.owner_id from lanes l join owners o on o.id = l.owner_id where not l.is_demo and not o.is_demo and l.published_version_id is not null",
    );
    let n = 0;
    for (const l of lanes) {
      const p = tzParts(new Date(), l.tz);
      if (p.h < 8) continue;
      if (!(await claim(q, "digest", `${l.id}:${localDate(new Date(), l.tz)}`))) continue;
      const c = await q.query<{ bk: number; chits: number; orders: number; cancelled: number }>(
        `select (select count(*)::int from bookings where lane_id = $1 and status in ('pending','confirmed') and (lower(slot) at time zone $2)::date = (now() at time zone $2)::date) as bk,
                (select count(*)::int from chits where lane_id = $1 and kind = 'enquiry' and status in ('new','read') and created_at < now() - interval '2 hours') as chits,
                (select count(*)::int from chits where lane_id = $1 and kind = 'order' and status in ('new','read','confirmed','paid')) as orders,
                (select count(*)::int from bookings where lane_id = $1 and status = 'cancelled' and cancelled_by = 'customer' and replaced_by is null and not archived) as cancelled`,
        [l.id, l.tz],
      );
      const cx = c[0].cancelled ? `\nCancelled by customers, not seen yet: ${c[0].cancelled}` : "";
      await queueMail(q, { laneId: l.id, ownerId: l.owner_id, to: l.email, kind: "digest", subject: `Today: ${c[0].bk} bookings, ${c[0].chits} questions waiting, ${c[0].orders} orders`, text: `${l.name}\nBookings today: ${c[0].bk}\nQuestions waiting over 2 hours: ${c[0].chits}\nOrders to prepare: ${c[0].orders}${cx}\n\nInbox: ${baseUrl()}/studio/${l.id}/galla` });
      n++;
    }
    return n;
  });

  // postcards that hit the daily quota drip out the next day
  out.postcard_drip = await withSystem(async (q) => {
    const rows = await q.query<{ postcard_id: string; subscriber_id: string; owner_id: string; email: string; subject: string; body: string; lane_id: string }>(
      `select ps.postcard_id, ps.subscriber_id, ps.owner_id, s.email, p.subject, p.body, p.lane_id from postcard_sends ps
         join postcards p on p.id = ps.postcard_id join subscribers s on s.id = ps.subscriber_id
        where ps.sent_at is null and s.status = 'confirmed'
          and (select count(*) from postcard_sends z where z.owner_id = ps.owner_id and z.sent_at > now() - interval '1 day') < 100
        limit 100 for update of ps skip locked`,
    );
    for (const r of rows) {
      const unsub = `${baseUrl()}/n/unsub/${encodeURIComponent(await signToken({ s: r.subscriber_id, a: "unsub" }, 365))}`;
      await queueMail(q, { laneId: r.lane_id, ownerId: r.owner_id, to: r.email, kind: "postcard", subject: r.subject, text: `${r.body}\n\n---\nUnsubscribe in one click: ${unsub}`, unsubscribeUrl: unsub });
      await q.query("update postcard_sends set sent_at = now() where postcard_id = $1 and subscriber_id = $2", [r.postcard_id, r.subscriber_id]);
      await q.query("update postcards set sent_count = sent_count + 1, status = case when not exists (select 1 from postcard_sends where postcard_id = $1 and sent_at is null) then 'sent' else status end where id = $1", [r.postcard_id]);
    }
    return rows.length;
  });
  out.bad_hosts = await refreshBadHosts();
  return out;
}

// Malware and phishing hosts for the noticeboard link check. URLhaus retired its anonymous downloads
// (HTTP 410 since 2026), so the free OpenPhish community feed is used: one URL per line, hosts kept.
// Refreshed once a day, capped at 4 MB, written in chunks of 2,000.
async function refreshBadHosts() {
  const today = new Date().toISOString().slice(0, 10);
  const go = await withSystem((q) => claim(q, "bad_hosts", today));
  if (!go) return 0;
  try {
    const res = await fetch("https://openphish.com/feed.txt", { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return 0;
    const text = (await res.text()).slice(0, 4_000_000);
    const hostOf = (line: string) => {
      const t = line.trim();
      if (!t || t.startsWith("#")) return "";
      try {
        return new URL(t.includes("://") ? t : `http://${t.split(/\s+/).pop()}`).hostname.toLowerCase();
      } catch {
        return "";
      }
    };
    const hosts = [...new Set(text.split(/\r?\n/).map(hostOf).filter((h) => h.includes(".") && h.length < 254))];
    for (let i = 0; i < hosts.length; i += 2000) {
      const part = hosts.slice(i, i + 2000);
      await withSystem((q) => q.query("insert into bad_hosts (host, source) select unnest($1::text[]), 'openphish' on conflict (host) do update set seen_at = now()", [part]));
    }
    await chunked(`with x as (select host from bad_hosts where seen_at < now() - interval '7 days' limit 2000), d as (delete from bad_hosts b using x where b.host = x.host returning 1) select count(*)::int as n from d`);
    return hosts.length;
  } catch {
    return 0;
  }
}

/**
 * On-demand demo cleanup (with CRON_SECRET): ?purge_demo=<sid>,<sid> removes everything those demo sessions
 * left on the demo lanes (chits, bookings, subscribers, blocks), whatever its age. Used after QA runs.
 */
async function purgeDemo(sids: string[]) {
  const ok = sids.filter((x) => /^[\w-]{16,40}$/.test(x)).slice(0, 50);
  if (!ok.length) return { purged: 0 };
  return withSystem(async (q) => {
    const lanes = "(select id from lanes where is_demo)";
    const n = (r: { n: number }[]) => r[0]?.n ?? 0;
    const chits = n(await q.query<{ n: number }>(`with d as (delete from chits where demo_sid = any($1::text[]) and lane_id in ${lanes} returning 1) select count(*)::int as n from d`, [ok]));
    const bookings = n(await q.query<{ n: number }>(`with d as (delete from bookings where demo_sid = any($1::text[]) and lane_id in ${lanes} returning 1) select count(*)::int as n from d`, [ok]));
    const subscribers = n(await q.query<{ n: number }>(`with d as (delete from subscribers where demo_sid = any($1::text[]) and lane_id in ${lanes} returning 1) select count(*)::int as n from d`, [ok]));
    const blocks = n(await q.query<{ n: number }>(`with d as (delete from blocked_senders where demo_sid = any($1::text[]) and lane_id in ${lanes} returning 1) select count(*)::int as n from d`, [ok]));
    return { purged: chits + bookings + subscribers + blocks, chits, bookings, subscribers, blocks };
  });
}

async function handler(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const purge = new URL(req.url).searchParams.get("purge_demo");
  if (purge) return Response.json({ ok: true, ...(await purgeDemo(purge.split(","))), at: new Date().toISOString() });
  // Vercel Schedules sends the run's execution id as ce-id, and a run delivered twice keeps the same id.
  // The first delivery claims it in job_runs; a repeat is logged and does nothing. A manual call has no ce-id.
  const run = req.headers.get("ce-id")?.slice(0, 200) || null;
  const scheduledAt = req.headers.get("ce-vssscheduledat");
  if (run && !(await withSystem((q) => claim(q, "tick", run)))) {
    console.log(JSON.stringify({ tick: "duplicate", run, scheduledAt }));
    return Response.json({ ok: true, duplicate: true, run, at: new Date().toISOString() });
  }
  const started = Date.now();
  let out: Record<string, number>;
  try {
    out = await tick();
  } catch (e) {
    console.error(JSON.stringify({ tick: "failed", run: run ?? "manual", scheduledAt, error: (e as Error).message.slice(0, 300) }));
    throw e;
  }
  console.log(JSON.stringify({ tick: "done", run: run ?? "manual", scheduledAt, ms: Date.now() - started, ...out }));
  if (run) await withSystem((q) => q.query("update job_runs set detail = $2::jsonb where job = 'tick' and run_key = $1", [run, JSON.stringify(out)]));
  return Response.json({ ok: true, run, ...out, at: new Date().toISOString() });
}
export const GET = handler;
export const POST = handler;
