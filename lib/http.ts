import { NextResponse } from "next/server";
import type { z } from "zod";
import { HttpError } from "./visitor";
import { pgCode } from "./db";
import { MSG, fieldMessage } from "./messages";

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export async function body<T extends z.ZodTypeAny>(req: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "bad_json", MSG.server);
  }
  const r = schema.safeParse(raw);
  if (!r.success) {
    const issue = r.error.issues[0];
    // one plain sentence chosen by the field; zod's own text (paths, "expected", enum values) never reaches the browser
    throw new HttpError(400, "invalid", fieldMessage(issue?.path ?? []), { field: typeof issue?.path[0] === "string" ? issue.path[0] : undefined });
  }
  return r.data;
}

export function fail(e: unknown) {
  if (e instanceof HttpError) return json({ error: e.message, code: e.code, ...e.extra }, e.status);
  const code = pgCode(e);
  if (code === "23505") return json({ error: "That already exists.", code: "duplicate" }, 409);
  if (code === "23P01") return json({ error: "This time was just taken. Please choose another time.", code: "slot_full" }, 409);
  if (code === "23514") return json({ error: MSG.server, code: "check" }, 400);
  console.error(e);
  return json({ error: MSG.server, code: "server" }, 500);
}

/**
 * A state-changing request whose Origin header names another site is refused. Requests with no Origin
 * (curl, server-to-server, older browsers on same-origin GETs) pass, as do the app's own host and previews.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin || origin === "null") return !origin;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const allowed = new Set<string>();
  const fwd = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (fwd) allowed.add(fwd.split(",")[0].trim());
  for (const u of [process.env.PUBLIC_URL, process.env.VERCEL_URL && `https://${process.env.VERCEL_URL}`, process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`]) {
    if (!u) continue;
    try {
      allowed.add(new URL(u).host);
    } catch {}
  }
  return allowed.has(host);
}

/** Wraps a route handler: errors become JSON with the right status. Cross-site writes are refused first. */
export function route<A extends unknown[]>(fn: (...a: A) => Promise<Response>) {
  return async (...a: A) => {
    try {
      const req = a[0];
      if (req instanceof Request && req.method !== "GET" && req.method !== "HEAD" && !sameOrigin(req)) throw new HttpError(403, "origin", MSG.crossOrigin);
      return await fn(...a);
    } catch (e) {
      return fail(e);
    }
  };
}

export function honeypot(b: { website?: string | null }) {
  if (b.website) throw new HttpError(400, "spam", MSG.server);
}
