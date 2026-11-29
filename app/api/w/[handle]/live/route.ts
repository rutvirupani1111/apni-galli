import { withSystem } from "@/lib/db";
import { hoursOf, type ServiceRow } from "@/lib/lane";
import { computeStatus } from "@/lib/status";
import { generateSlots } from "@/lib/slots";
import { addDays, localDate, zonedToUtc } from "@/lib/time";
import { json, route } from "@/lib/http";
import { releaseStaleOrders } from "@/lib/visitor";
import { demoSid } from "@/lib/demo";

// The live island: open or closed, free slots today, stock left. Small, and cached 30 s at the edge.
// A demo lane's stock is each demo visitor's own (the cap minus only their session's orders), so it is never shared or cached.
export const GET = route(async (req: Request, { params }: { params: Promise<{ handle: string }> }) => {
  const { handle } = await params;
  const dayParam = new URL(req.url).searchParams.get("day");
  const res = await withSystem(async (q) => {
    const l = await q.query<{ id: string; tz: string; is_demo: boolean }>("select id, tz, is_demo from lanes where handle = $1 and published_version_id is not null", [handle]);
    if (!l[0]) return null;
    const lane = l[0];
    const h = { tz: lane.tz, ...(await hoursOf(q, lane.id)) };
    const now = new Date();
    const st = computeStatus(h, now);
    const today = localDate(now, lane.tz);
    const day = dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : today;
    let freeToday: number | null = null;
    const svc = (await q.query<ServiceRow>("select * from services where lane_id = $1 and active order by sort, minutes limit 1", [lane.id]))[0];
    if (svc) {
      const from = zonedToUtc(today, 0, lane.tz);
      const to = zonedToUtc(addDays(today, 1), 0, lane.tz);
      const taken = await q.query<{ seat: number; s: Date; e: Date }>(
        `select seat, lower(blocked) as s, upper(blocked) as e from bookings where resource_id = $1
          and status in ('hold','pending','confirmed') and (status <> 'hold' or expires_at > now()) and blocked && tstzrange($2,$3)`,
        [svc.resource_id, from.toISOString(), to.toISOString()],
      );
      freeToday = generateSlots(h, svc, today, now, taken.map((t) => ({ seat: t.seat, start: new Date(t.s).getTime(), end: new Date(t.e).getTime() }))).length;
    }
    const stock: Record<string, number> = {};
    const capped = await q.query<{ id: string; daily_cap: number }>("select id, daily_cap from menu_items where lane_id = $1 and active and daily_cap is not null", [lane.id]);
    if (capped.length) {
      // unpaid orders past their time give their stock back before it is counted
      await releaseStaleOrders(q, lane.id);
      if (lane.is_demo) {
        const sid = await demoSid(false);
        const held = sid
          ? await q.query<{ item_id: string; n: number }>(
              `select ln->>'item_id' as item_id, sum((ln->>'qty')::int)::int as n from chits c, jsonb_array_elements(c.lines) ln
                where c.lane_id = $1 and c.kind = 'order' and c.pickup_day = $2 and c.demo_sid = $3 and c.status <> 'declined' group by 1`,
              [lane.id, day, sid],
            )
          : [];
        for (const it of capped) stock[it.id] = it.daily_cap - (held.find((x) => x.item_id === it.id)?.n ?? 0);
      } else {
        const sold = await q.query<{ item_id: string; sold: number }>("select item_id, sold from item_day_stock where day = $1 and item_id = any($2::uuid[])", [day, capped.map((c) => c.id)]);
        for (const it of capped) stock[it.id] = it.daily_cap - (sold.find((x) => x.item_id === it.id)?.sold ?? 0);
      }
    }
    return { demo: lane.is_demo && capped.length > 0, body: { status: { open: st.open, line: st.line, short: st.short, reason: st.reason }, freeToday, stock, day, asof: now.toISOString() } };
  });
  if (!res) return json({ error: "no lane" }, 404);
  const out = res.body;
  if (res.demo) return json(out, 200, { "Cache-Control": "private, no-store" });
  return json(out, 200, { "Cache-Control": dayParam ? "public, s-maxage=10, stale-while-revalidate=20" : "public, s-maxage=30, stale-while-revalidate=60" });
});
