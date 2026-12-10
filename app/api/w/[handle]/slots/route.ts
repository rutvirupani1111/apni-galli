import { z } from "zod";
import { MSG } from "@/lib/messages";
import { slotsFor } from "@/lib/visitor";
import { json, route } from "@/lib/http";
import { demoSid } from "@/lib/demo";

const Q = z.object({ service: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

// A demo visitor sees only their own demo bookings; a real lane's slots are the same for everyone.
export const GET = route(async (req: Request, { params }: { params: Promise<{ handle: string }> }) => {
  const { handle } = await params;
  const u = new URL(req.url).searchParams;
  const p = Q.safeParse({ service: u.get("service"), date: u.get("date") });
  if (!p.success) return json({ error: MSG.pickTime, code: "invalid" }, 400);
  return json(await slotsFor(handle, p.data.service, p.data.date, await demoSid(false)));
});
