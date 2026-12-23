import { bookingByToken } from "@/lib/visitor";
import { json, route } from "@/lib/http";

// The booking behind a "Change time" link: its class, its time, and the name and contact to fill in again.
// Only the private booking link carries the token, so only the customer can read this.
export const GET = route(async (req: Request, { params }: { params: Promise<{ handle: string }> }) => {
  const { handle } = await params;
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!/^[\w-]{16,40}$/.test(token)) return json({ error: "Not found" }, 404);
  const b = await bookingByToken(handle, token);
  return b ? json(b) : json({ error: "This booking can no longer be changed." }, 404);
});
