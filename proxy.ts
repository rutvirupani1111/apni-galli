import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

// A suspended lane answers 451 (Unavailable For Legal Reasons) with a plain notice, before any page or
// share image renders. The lookup is one indexed query, cached per instance for a minute, so a busy lane
// costs one tiny read a minute, not one per visit. If the database cannot be reached the lane renders as
// usual from the CDN: a suspension waits a minute, a visitor never sees an outage page.
//
// The database sleeps when idle and can take seconds to wake. A page never waits for it longer than LOOKUP_MS:
// past that the page is served on the last known answer, and the lookup finishes in the background so the
// next visit has it.
const TTL = 60_000;
const LOOKUP_MS = 600;
const seen = new Map<string, { s: boolean; at: number }>();
const inflight = new Map<string, Promise<boolean>>();

async function isSuspended(handle: string, ev: NextFetchEvent): Promise<boolean> {
  const hit = seen.get(handle);
  if (hit && Date.now() - hit.at < TTL) return hit.s;
  if (!process.env.DATABASE_URL) return false;
  let lookup = inflight.get(handle);
  if (!lookup) {
    lookup = lookUp(handle).finally(() => inflight.delete(handle));
    inflight.set(handle, lookup);
    ev.waitUntil(lookup);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((done) => (timer = setTimeout(() => done(hit?.s ?? false), LOOKUP_MS)));
  return Promise.race([lookup, late]).finally(() => clearTimeout(timer));
}

async function lookUp(handle: string): Promise<boolean> {
  const url = process.env.DATABASE_URL;
  if (!url) return false;
  try {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    // row level security is forced on lanes; this read runs with the system setting like every other system read
    const res = await sql.transaction((tx) => [tx`select set_config('app.role', 'system', true)`, tx`select suspended_at is not null as s from lanes where handle = ${handle}`]);
    const rows = res[1] as { s: boolean }[];
    const s = !!rows[0]?.s;
    if (seen.size > 5000) seen.clear();
    seen.set(handle, { s, at: Date.now() });
    return s;
  } catch {
    return false;
  }
}

const NOTICE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>This website is not available</title>
<style>body{margin:0;background:#fff4e0;color:#1e1b18;font:16px/1.55 system-ui,sans-serif}main{max-width:36rem;margin:0 auto;padding:4rem 1rem}h1{font:400 2.4rem/1.05 Georgia,serif;margin:0}p{margin:1rem 0 0}a{color:inherit}
@media (prefers-color-scheme:dark){body{background:#17131c;color:#f7ebd6}}</style></head>
<body><main><h1>This website is not available</h1><p>It has been taken down after a report. If you own it, write to the Apni Galli team from your account email.</p><p><a href="/">Apni Galli</a> · <a href="/privacy">Privacy</a></p></main></body></html>`;

export async function proxy(req: NextRequest, ev: NextFetchEvent) {
  const handle = req.nextUrl.pathname.split("/")[2]?.toLowerCase();
  if (!handle || !/^[a-z0-9][a-z0-9-]{2,29}$/.test(handle)) return NextResponse.next();
  if (!(await isSuspended(handle, ev))) {
    // ?plain=1 on any building is the Plain Lane: the same content and actions, no art
    if (req.nextUrl.searchParams.get("plain") === "1" && !req.nextUrl.pathname.endsWith("/plain")) {
      const to = req.nextUrl.clone();
      to.pathname = `/w/${handle}/plain`;
      to.searchParams.delete("plain");
      return NextResponse.redirect(to, 307);
    }
    return NextResponse.next();
  }
  return new NextResponse(NOTICE, { status: 451, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

export const config = { matcher: ["/w/:handle", "/w/:handle/:path*"] };
