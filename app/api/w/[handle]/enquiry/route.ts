import { createEnquiry, HttpError } from "@/lib/visitor";
import { MSG } from "@/lib/messages";
import { json, route } from "@/lib/http";
import { clientIp, floodOk, laneBusyAlert, turnstileOk, visitorGate } from "@/lib/ratelimit";
import { withSystem } from "@/lib/db";
import { demoSid } from "@/lib/demo";

function sniff(b: Buffer): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (b.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  return null;
}

// Multipart: scene, idem, fields (JSON), optional file (1 MB, type checked by magic bytes, not the extension).
export const POST = route(async (req: Request, { params }: { params: Promise<{ handle: string }> }) => {
  const { handle } = await params;
  if (!(await floodOk(req))) throw new HttpError(429, "rate", MSG.rate);
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    throw new HttpError(400, "bad_form", MSG.server);
  }
  if (fd.get("website")) throw new HttpError(400, "spam", MSG.server);
  const scene = String(fd.get("scene") ?? "gate").slice(0, 20);
  const idem = String(fd.get("idem") ?? "");
  if (!/^[\w-]{8,64}$/.test(idem)) throw new HttpError(400, "idem", MSG.server);
  let fields: Record<string, string | number>;
  try {
    fields = JSON.parse(String(fd.get("fields") ?? "{}"));
    if (typeof fields !== "object" || fields === null || Array.isArray(fields)) throw new Error();
  } catch {
    throw new HttpError(400, "bad_fields", MSG.server);
  }
  const lane = (await withSystem((q) => q.query<{ id: string; is_demo: boolean }>("select id, is_demo from lanes where handle = $1", [handle])))[0];
  if (!lane) throw new HttpError(404, "no_lane", MSG.noShop);
  if (!(await turnstileOk(String(fd.get("turnstile") ?? "") || undefined, clientIp(req)))) throw new HttpError(403, "turnstile", "We could not check that you are not a bot. Please refresh the page and try again.");
  let file: { data: Buffer; mime: string } | null = null;
  const f = fd.get("file");
  if (f && typeof f !== "string" && f.size > 0) {
    if (f.size > 1048576) throw new HttpError(413, "too_big", "That file is bigger than 1 MB. Please choose a smaller one.", { field: "file" });
    const data = Buffer.from(await f.arrayBuffer());
    const mime = sniff(data);
    if (!mime) throw new HttpError(415, "type", "Please attach a JPG, PNG, WebP or PDF file.", { field: "file" });
    file = { data, mime };
  }
  let r: Awaited<ReturnType<typeof createEnquiry>>;
  try {
    r = await createEnquiry(handle, { scene, fields, idem, demoSid: lane.is_demo ? await demoSid(true) : null, file }, visitorGate(req, lane, "enquiry"));
  } catch (e) {
    await laneBusyAlert(e, lane.id, "enquiry");
    throw e;
  }
  return json({ token: r.publicToken }, r.replay ? 200 : 201);
});
