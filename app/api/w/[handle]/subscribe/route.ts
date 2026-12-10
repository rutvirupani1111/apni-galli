import { z } from "zod";
import { MSG } from "@/lib/messages";
import { subscribe, HttpError } from "@/lib/visitor";
import { body, honeypot, json, route } from "@/lib/http";
import { clientIp, floodOk, laneBusyAlert, turnstileOk, visitorGate } from "@/lib/ratelimit";
import { withSystem } from "@/lib/db";
import { demoSid } from "@/lib/demo";

const B = z.object({ email: z.string().trim().email().max(160), website: z.string().optional(), turnstile: z.string().optional() });

export const POST = route(async (req: Request, { params }: { params: Promise<{ handle: string }> }) => {
  const { handle } = await params;
  if (!(await floodOk(req))) throw new HttpError(429, "rate", MSG.rate);
  const b = await body(req, B);
  honeypot(b);
  const lane = (await withSystem((q) => q.query<{ id: string; is_demo: boolean }>("select id, is_demo from lanes where handle = $1", [handle])))[0];
  if (!lane) throw new HttpError(404, "no_lane", MSG.noShop);
  if (!(await turnstileOk(b.turnstile, clientIp(req)))) throw new HttpError(403, "turnstile", "We could not check that you are not a bot. Please refresh the page and try again.");
  try {
    return json(await subscribe(handle, b.email, clientIp(req), lane.is_demo ? await demoSid(true) : null, visitorGate(req, lane, "subscribe")), 201);
  } catch (e) {
    await laneBusyAlert(e, lane.id, "subscribe");
    throw e;
  }
});
