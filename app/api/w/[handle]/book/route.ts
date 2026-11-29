import { z } from "zod";
import { confirmHold, HttpError } from "@/lib/visitor";
import { body, honeypot, json, route } from "@/lib/http";
import { floodOk, laneBusyAlert, visitorGate } from "@/lib/ratelimit";
import { withSystem } from "@/lib/db";

const B = z.object({
  holdToken: z.string().min(10).max(60),
  name: z.string().trim().min(2).max(80),
  contact: z.string().trim().min(5).max(120),
  note: z.string().trim().max(300).optional(),
  replaces: z.string().max(60).nullable().optional(),
  website: z.string().optional(),
});

// Converting a hold needs the hold token, which only the visitor who won the hook has.
export const POST = route(async (req: Request, { params }: { params: Promise<{ handle: string }> }) => {
  const { handle } = await params;
  if (!(await floodOk(req))) throw new HttpError(429, "rate", "Bahut zyada koshish. Thodi der baad try karo.");
  const b = await body(req, B);
  honeypot(b);
  const lane = (await withSystem((q) => q.query<{ id: string; is_demo: boolean }>("select id, is_demo from lanes where handle = $1", [handle])))[0];
  if (!lane) throw new HttpError(404, "no_lane", "Yeh galli nahi mili");
  try {
    return json(await confirmHold(handle, b, visitorGate(req, lane, "book")), 201);
  } catch (e) {
    await laneBusyAlert(e, lane.id, "book");
    throw e;
  }
});
