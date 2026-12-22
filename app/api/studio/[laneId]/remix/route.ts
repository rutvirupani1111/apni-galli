import { z } from "zod";
import { body, json, route } from "@/lib/http";
import { ownLane } from "@/lib/auth";
import { remixBuilding } from "@/lib/remix";

const HANDLE_RE = /^[a-z0-9][a-z0-9-]{2,29}$/;

// Remix this building: copy one building's facade variant from a published lane into this lane's draft.
// The owner then sees it in the editor and publishes when ready; nothing goes live on its own.
export const POST = route(async (req: Request, { params }: { params: Promise<{ laneId: string }> }) => {
  const { laneId } = await params;
  const own = await ownLane(laneId);
  if (!own) return json({ error: "Please log in again." }, 401);
  const b = await body(req, z.object({ from: z.string().regex(HANDLE_RE), scene: z.enum(["gate", "window", "counter", "menu", "postbox", "notice", "loft", "rooftop"]) }));
  const r = await remixBuilding(own.owner.id, laneId, b.from, b.scene);
  return json(r, 200);
});
