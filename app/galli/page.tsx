import type { Metadata } from "next";
import { withSystem } from "@/lib/db";
import type { LaneDoc } from "@/lib/doc";
import { dna } from "@/lib/dna";
import { triadVars } from "@/lib/palette";
import { TRADES } from "@/lib/trades";
import { Facade } from "@/components/art/facades";
import { KitDefs } from "@/components/art/kit";
import { SiteHeader } from "@/components/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Examples", description: "Websites made with Apni Galli whose owners chose to be listed." };

export default async function GalliWall({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const trade = sp.trade && sp.trade in TRADES ? sp.trade : null;
  const city = sp.city?.slice(0, 40) || null;
  const q = sp.q?.slice(0, 60) || null;
  const rows = await withSystem((x) =>
    x.query<{ handle: string; doc: LaneDoc; trade: string; is_demo: boolean }>(
      `select l.handle, v.doc, l.trade, l.is_demo from lanes l join lane_versions v on v.id = l.published_version_id
        where l.listed and l.suspended_at is null
          and ($1::text is null or l.trade = $1)
          and ($2::text is null or lower(v.doc->>'city') = lower($2))
          and ($3::text is null or (v.doc->>'name') ilike '%' || $3 || '%' or (v.doc->>'tagline') ilike '%' || $3 || '%')
        order by l.is_demo, l.updated_at desc limit 60`,
      [trade, city, q],
    ),
  );
  const cities = [...new Set(rows.map((r) => r.doc.city).filter(Boolean))];
  return (
    <main className="min-h-dvh pb-8">
      <KitDefs />
      <SiteHeader />
      <div className="mx-auto max-w-6xl px-4">
      <h1 className="mast t-mast mt-4">Examples</h1>
      <p className="text-[var(--muted)]">
        {rows.length} {rows.length === 1 ? "website" : "websites"} made with Apni Galli. Only owners who chose to be listed are shown.
      </p>
      <form className="mt-4 flex flex-wrap items-end gap-2" method="get">
        <label className="text-sm">
          <span className="sr-only">Search</span>
          <input name="q" type="search" defaultValue={q ?? ""} className="input" placeholder="Search by name" />
        </label>
        <select name="trade" defaultValue={trade ?? ""} className="input w-auto" aria-label="Kind of business">
          <option value="">Every kind of business</option>
          {Object.values(TRADES).map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        <select name="city" defaultValue={city ?? ""} className="input w-auto" aria-label="City">
          <option value="">Every city</option>
          {cities.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button className="btn">Search</button>
      </form>
      <ul className="mt-8 grid grid-cols-2 gap-5 md:grid-cols-4">
        {rows.length === 0 && <li className="col-span-full text-[var(--muted)]">No websites match this search.</li>}
        {rows.map((r, i) => {
          const d = dna(r.doc.seed, r.doc.pins);
          return (
            <li key={r.handle} className="wall-shop" style={{ ...(triadVars(d.palette) as React.CSSProperties), animationDelay: `${Math.min(i, 8) * 70}ms` }}>
              <a href={`/w/${r.handle}`} className="block h-full border-2 border-[#1e1b18] bg-[var(--paper)] p-2 text-[#1e1b18]" style={{ boxShadow: "var(--shadow-paper)" }}>
                <Facade scene="gate" ctx={{ dna: d, name: r.doc.name, hi: r.doc.nameHi, seed: r.doc.seed }} />
                <p className="mt-2 text-lg font-semibold leading-tight">{r.doc.name}</p>
                <p className="text-sm">
                  {r.doc.city || "Online"} · {TRADES[r.trade as keyof typeof TRADES]?.label}
                  {r.is_demo ? " · demo" : ""}
                </p>
              </a>
            </li>
          );
        })}
      </ul>
      </div>
    </main>
  );
}
