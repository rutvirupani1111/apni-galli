import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { z } from "zod";
import { body, json, route } from "@/lib/http";
import { safeUrl } from "@/lib/lane";
import { take, clientIp } from "@/lib/ratelimit";
import { ipHash } from "@/lib/crypto";
import { HttpError } from "@/lib/visitor";

const B = z.object({ url: z.string().url().max(300) });

// Only link-in-bio pages are fetched: this is a Linktree import, not a general proxy. Pehla Kadam calls it
// before the account exists, so it stays signed-out, and the allowlist is what keeps it from being an SSRF tool.
const HOSTS = ["linktr.ee", "bio.link", "beacons.ai", "lnk.bio", "linkin.bio", "taplink.cc", "campsite.bio", "bio.site", "solo.to", "carrd.co", "linkpop.com", "msha.ke", "hoo.be", "allmylinks.com", "direct.me", "linkbio.co", "about.me", "tap.bio", "withkoji.com", "stan.store", "koji.to"];
const allowed = (h: string) => HOSTS.some((a) => h === a || h.endsWith(`.${a}`));

/** Loopback, private, link-local, CGNAT, multicast and reserved ranges, for IPv4 and IPv6 (and v4-mapped v6). */
function privateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    const m = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (m) return privateIp(m[1]);
    return s === "::" || s === "::1" || s.startsWith("fc") || s.startsWith("fd") || /^fe[89ab]/.test(s) || s.startsWith("ff") || s.startsWith("64:ff9b") || s.startsWith("2001:db8");
  }
  return true;
}

/** The host must be on the list and every address it resolves to must be public, checked before each hop. */
async function checkHost(u: URL) {
  if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password) throw new HttpError(400, "bad_url", "Please paste an https link to your link-in-bio page.");
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (isIP(h) || !allowed(h)) throw new HttpError(400, "bad_host", "Please paste a link-in-bio page from Linktree, bio.link or Beacons.");
  const addrs: { address: string }[] = await lookup(h, { all: true, verbatim: true }).catch(() => []);
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new HttpError(400, "bad_host", "That page cannot be opened.");
}

// Quick fill: fetch a Linktree-style page (5 s timeout, 1 MB cap, 3 redirects, each re-checked) and keep only its <a href> links.
export const POST = route(async (req: Request) => {
  const { url } = await body(req, B);
  if (!(await take(`lt:${await ipHash(clientIp(req))}`, 10, 600))) throw new HttpError(429, "rate", "Please wait a minute and try again.");
  let u = new URL(url);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 5000);
  let html = "";
  try {
    let r: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      await checkHost(u);
      r = await fetch(u, { signal: ctrl.signal, redirect: "manual", headers: { "User-Agent": "ApniGalli-LinkImport/1.0" } });
      const loc = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
      if (!loc) break;
      if (hop === 3) throw new HttpError(400, "redirects", "That link redirects too many times.");
      u = new URL(loc, u);
      r = null;
    }
    if (!r || !r.ok) throw new HttpError(400, "fetch", "That page did not open.");
    const reader = r.body?.getReader();
    let size = 0;
    const dec = new TextDecoder();
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1048576) break;
      html += dec.decode(value, { stream: true });
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "fetch", "That page took too long to open.");
  } finally {
    clearTimeout(t);
  }
  const links: { label: string; url: string }[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = safeUrl(m[1].startsWith("/") ? new URL(m[1], u).toString() : m[1]);
    if (!href || seen.has(href)) continue;
    try {
      if (new URL(href).hostname === u.hostname) continue; // skip the link page's own chrome
    } catch {}
    const label = m[2].replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().slice(0, 80);
    seen.add(href);
    links.push({ label: label || href, url: href });
    if (links.length >= 20) break;
  }
  return json({ links });
});
