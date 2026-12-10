import { z } from "zod";
import { MSG } from "@/lib/messages";
import { createHold, HttpError } from "@/lib/visitor";
import { body, honeypot, json, route } from "@/lib/http";
import { clientIp, floodOk, laneBusyAlert, turnstileOk, visitorGate } from "@/lib/ratelimit";
import { withSystem } from "@/lib/db";
import { demoSid } from "@/lib/demo";

const B = z.object({ service: z.string().uuid(), start: z.string().datetime(), website: z.string().optional(), turnstile: z.string().optional() });

async function laneOf(handle: string) {
  const r = await withSystem((q) => q.query<{ id: string; is_demo: boolean }>("select id, is_demo from lanes where handle = $1", [handle]));
  if (!r[0]) throw new HttpError(404, "no_lane", MSG.noShop);
  return r[0];
}

export const POST = route(async (req: Request, { params }: { params: Promise<{ handle: string }> }) => {
  const { handle } = await params;
  if (!(await floodOk(req))) throw new HttpError(429, "rate", MSG.rate);
  const b = await body(req, B);
  honeypot(b);
  const lane = await laneOf(handle);
  if (!(await turnstileOk(b.turnstile, clientIp(req)))) throw new HttpError(403, "turnstile", "We could not check that you are not a bot. Please refresh the page and try again.");
  const sid = lane.is_demo ? await demoSid(true) : null;
  try {
    return json(await createHold(handle, b.service, b.start, sid, visitorGate(req, lane, "hold")), 201);
  } catch (e) {
    await laneBusyAlert(e, lane.id, "hold");
    throw e;
  }
});

// "Token wapas": the visitor releases their own hold early.
export const DELETE = route(async (req: Request, { params }: { params: Promise<{ handle: string }> }) => {
  const { handle } = await params;
  const b = await body(req, z.object({ holdToken: z.string().min(10).max(60) }));
  await withSystem((q) => q.query("delete from bookings where hold_token = $1 and status = 'hold' and lane_id = (select id from lanes where handle = $2)", [b.holdToken, handle]));
  return json({ ok: true });
});
