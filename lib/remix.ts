// "Remix this building": copy one building's composition (its facade variant, and with it the prop layout
// that variant carries) from a published lane into a lane you own. Like the lane remix, it never copies
// text, photos, prices, contact details, hours or the UPI ID: only the pin that picks the facade.
import { withOwner } from "./db";
import { loadPublicLane } from "./lane";
import { dna, SCENES, type AnyScene, type DnaKey, type SceneSlug } from "./dna";
import type { LaneDoc } from "./doc";
import { HttpError } from "./visitor";

export const REMIX_SCENES: AnyScene[] = ["gate", ...SCENES];

// starter text that must be rewritten before publish, when a remix adds a building the lane did not have
const STARTER: Partial<Record<SceneSlug, string[]>> = {
  loft: ["loft.story", "loft.steps"],
  postbox: ["postbox.pitch"],
  rooftop: ["rooftop.note"],
};

/** The source building: its lane and the variant it shows. Null if the lane is not published or lacks it. */
export async function sourceBuilding(handle: string, scene: string) {
  if (!REMIX_SCENES.includes(scene as AnyScene)) return null;
  const lane = await loadPublicLane(handle);
  if (!lane || lane.suspended) return null;
  if (scene !== "gate" && !lane.doc.scenes.includes(scene as SceneSlug)) return null;
  const d = dna(lane.doc.seed, lane.doc.pins, {}, ["gate", ...lane.doc.scenes]);
  return { lane, scene: scene as AnyScene, variant: d.variants[scene as AnyScene], dna: d };
}

export async function remixBuilding(ownerId: string, laneId: string, fromHandle: string, scene: string) {
  const src = await sourceBuilding(fromHandle, scene);
  if (!src) throw new HttpError(404, "no_building", "That page no longer exists.");
  return withOwner(ownerId, async (q) => {
    const rows = await q.query<{ id: string; draft: LaneDoc; handle: string }>("select id, draft, handle from lanes where id = $1 for update", [laneId]);
    const lane = rows[0];
    if (!lane) throw new HttpError(404, "no_lane", "That website is not yours.");
    if (lane.handle === src.lane.handle) throw new HttpError(400, "same_lane", "That page is already part of this website.");
    const doc = lane.draft;
    const key = `v_${src.scene}` as DnaKey;
    const pins = { ...doc.pins, [key]: src.variant };
    let scenes = doc.scenes;
    let placeholders = doc.placeholders;
    let added = false;
    if (src.scene !== "gate" && !scenes.includes(src.scene as SceneSlug)) {
      // keep the street in its usual order, so the new building lands where a visitor would expect it
      scenes = SCENES.filter((s) => s === src.scene || scenes.includes(s));
      placeholders = [...new Set([...placeholders, ...(STARTER[src.scene as SceneSlug] ?? [])])];
      added = true;
    }
    const next: LaneDoc = { ...doc, pins, scenes, placeholders };
    // remixed_from_lane_id stays as it was: it counts whole-lane remixes, and one borrowed building is not one
    const up = await q.query<{ draft_version: number }>(
      `update lanes set draft = $2, pins = $3, draft_version = draft_version + 1, updated_at = now() where id = $1 returning draft_version`,
      [laneId, JSON.stringify(next), JSON.stringify(pins)],
    );
    return { laneId, version: up[0].draft_version, scene: src.scene, variant: src.variant, added };
  });
}
