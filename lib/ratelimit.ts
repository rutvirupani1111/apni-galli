import { withSystem, type Q } from "./db";
import { ipHash } from "./crypto";
import { HttpError } from "./visitor";
import { queueMail } from "./email";

/**
 * Postgres token bucket in one statement. Returns true when the request may proceed.
 * With q, the charge is part of that transaction: when the write it guards rolls back
 * (a taken slot, no stock), the token comes back too.
 */
export async function take(key: string, capacity: number, perSeconds: number, q?: Q): Promise<boolean> {
  const rate = capacity / perSeconds;
  const sql = `insert into rate_buckets (key, tokens, refilled_at) values ($1, $2::real - 1, now())
       on conflict (key) do update set
         tokens = greatest(-1, least($2::real, rate_buckets.tokens + extract(epoch from (now() - rate_buckets.refilled_at)) * $3::real) - 1),
         refilled_at = now()
       returning tokens`;
  const r = q ? await q.query<{ tokens: number }>(sql, [key, capacity, rate]) : await withSystem((s) => s.query<{ tokens: number }>(sql, [key, capacity, rate]));
  return (r[0]?.tokens ?? -1) >= 0;
}

export function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
}

/** A coarse per-IP flood guard across every visitor write route, checked before any validation. It never touches a lane's own budget. */
export async function floodOk(req: Request) {
  return take(`flood:${await ipHash(clientIp(req))}`, 60, 600);
}

export type GateLane = { id: string; is_demo: boolean };
export type Gate = (q: Q, senderHash: string | null) => Promise<void>;

const LANE_CAP = 50; // successful writes per lane, route and hour

/**
 * The visitor write limits, run inside the write's own transaction AFTER validation, so a bad date,
 * a taken slot or a sold-out item never spends anyone's tokens:
 * 5 per IP and 5 per sender per lane and route in 10 minutes (10 on demo lanes, where each visitor has
 * their own demo desk), and 50 successful writes per lane and route an hour on real lanes.
 */
export function visitorGate(req: Request, lane: GateLane, route: string): Gate {
  return async (q, sh) => {
    const per = lane.is_demo ? 10 : 5;
    const ih = await ipHash(clientIp(req));
    if (!(await take(`v:${ih}:${lane.id}:${route}`, per, 600, q))) throw new HttpError(429, "rate", "You have sent a lot in a short time. Please wait 10 minutes and try again.");
    if (sh && !(await take(`s:${sh}:${lane.id}:${route}`, per, 600, q))) throw new HttpError(429, "rate", "A lot has been sent from this contact in a short time. Please wait 10 minutes and try again.");
    if (!lane.is_demo && !(await take(`lane:${lane.id}:${route}`, LANE_CAP, 3600, q)))
      throw new HttpError(429, "lane_busy", "This shop is getting a lot of messages right now. Please try again in a little while, or contact them on WhatsApp.");
  };
}

/** When a lane's hourly budget runs out, the owner hears about it once an hour instead of visitors failing silently. */
export async function laneBusyAlert(e: unknown, laneId: string, route: string) {
  if (!(e instanceof HttpError) || e.code !== "lane_busy") return;
  const hour = new Date().toISOString().slice(0, 13);
  await withSystem(async (q) => {
    const claim = await q.query("insert into job_runs (job, run_key) values ('lane_busy', $1) on conflict do nothing returning job", [`${laneId}:${route}:${hour}`]);
    if (!claim.length) return;
    const o = await q.query<{ email: string; owner_id: string; is_demo: boolean; name: string }>(
      "select o.email, o.id as owner_id, o.is_demo, l.draft->>'name' as name from lanes l join owners o on o.id = l.owner_id where l.id = $1",
      [laneId],
    );
    if (!o[0] || o[0].is_demo) return;
    await queueMail(q, {
      laneId,
      ownerId: o[0].owner_id,
      to: o[0].email,
      kind: "owner-alert",
      subject: `${o[0].name}: a rush of ${route} requests, some visitors were asked to wait`,
      text: `In the last hour ${o[0].name} received more than ${LANE_CAP} ${route} requests, so new visitors are being asked to try again shortly. If this is a real rush, nothing is lost: the ones that went through are in your inbox. If it looks like spam, block the sender from the inbox.`,
    });
  }).catch(() => {});
}

export async function turnstileOk(token: string | undefined, ip: string) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true; // not configured: honeypot + rate limits still apply
  if (!token) return false;
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret, response: token, remoteip: ip }),
  }).catch(() => null);
  if (!r) return false;
  const j = (await r.json().catch(() => ({}))) as { success?: boolean };
  return !!j.success;
}
