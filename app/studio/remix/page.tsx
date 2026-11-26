import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentOwner } from "@/lib/auth";
import { withOwner } from "@/lib/db";
import type { LaneDoc } from "@/lib/doc";
import { SCENE_META } from "@/lib/doc";
import { dna, type DnaKey } from "@/lib/dna";
import { triadVars } from "@/lib/palette";
import { remixBuilding, sourceBuilding } from "@/lib/remix";
import { HttpError } from "@/lib/visitor";
import { Facade } from "@/components/art/facades";
import { KitDefs } from "@/components/art/kit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Remix this building", robots: { index: false } };

async function take(f: FormData) {
  "use server";
  const me = await currentOwner();
  const from = String(f.get("from") ?? "");
  const scene = String(f.get("scene") ?? "");
  const laneId = String(f.get("lane") ?? "");
  const here = `/studio/remix?from=${encodeURIComponent(from)}&scene=${encodeURIComponent(scene)}`;
  if (!me) redirect(`/login?next=${encodeURIComponent(here)}`);
  let ok = false;
  let msg = "";
  try {
    await remixBuilding(me.id, laneId, from, scene);
    ok = true;
  } catch (e) {
    msg = e instanceof HttpError ? e.message : "Server pe gadbad. Dobara try karo.";
  }
  // the editor opens on the borrowed building, in the draft; nothing goes live until the owner publishes
  redirect(ok ? `/studio/${laneId}/edit?remixed=${encodeURIComponent(scene)}` : `${here}&err=${encodeURIComponent(msg)}`);
}

export default async function RemixBuilding({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const from = sp.from ?? "";
  const scene = sp.scene ?? "";
  const here = `/studio/remix?from=${encodeURIComponent(from)}&scene=${encodeURIComponent(scene)}`;
  const me = await currentOwner();
  if (!me) redirect(`/login?next=${encodeURIComponent(here)}`);
  const src = /^[a-z0-9][a-z0-9-]{2,29}$/.test(from) ? await sourceBuilding(from, scene) : null;
  const lanes = await withOwner(me.id, (q) => q.query<{ id: string; handle: string; draft: LaneDoc }>("select id, handle, draft from lanes order by created_at"));
  const mine = lanes.filter((l) => l.handle !== from);

  return (
    <main className="mx-auto min-h-dvh max-w-5xl px-4 py-6">
      <KitDefs />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <a href="/studio" className="sign inline-flex min-h-11 items-center rounded border-2 border-[#1e1b18] bg-[var(--rani)] px-3 py-1 text-xl text-[#fff4e0]" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
          Apni Galli
        </a>
        <span className="mono text-xs">{me.email}</span>
      </header>

      {!src ? (
        <section className="mt-10 max-w-xl">
          <h1 className="mast t-mast">Yeh building nahi mili</h1>
          <p className="mt-3">The lane may have been unpublished, or it no longer has this building.</p>
          <a className="btn mt-4" href="/galli">
            Galliyan dekho
          </a>
        </section>
      ) : (
        <>
          <h1 className="mast t-mast mt-8">Remix this building</h1>
          <p className="mt-2 max-w-2xl">
            You borrow the <b>{SCENE_META[src.scene].name}</b> of <b>{src.lane.doc.name}</b>: its facade and the way its props stand. Your text, photos,
            prices, hours and UPI stay yours, and theirs never come across. It lands in your draft; nothing goes live until you publish.
          </p>
          {sp.err && (
            <p role="alert" className="mono mt-4 inline-block rounded border-2 border-[var(--sindoor)] px-2 py-1 text-sm">
              {sp.err}
            </p>
          )}

          <div className="mt-6 grid items-end gap-6 sm:grid-cols-[minmax(0,14rem)_1fr]">
            <figure className="rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] p-3" style={{ ...(triadVars(src.dna.palette) as React.CSSProperties), boxShadow: "var(--shadow-paper)" }}>
              <Facade scene={src.scene} ctx={{ dna: src.dna, name: src.lane.doc.name, hi: src.lane.doc.nameHi, seed: src.lane.doc.seed }} label={`${SCENE_META[src.scene].name} of ${src.lane.doc.name}`} />
              <figcaption className="mono mt-2 text-xs">
                {src.lane.doc.name} · facade {src.variant + 1}
              </figcaption>
            </figure>

            {mine.length === 0 ? (
              <div className="rounded-md border-2 border-dashed border-[var(--soot)] p-5">
                <p className="sign text-2xl">Abhi aapki koi galli nahi hai</p>
                <p className="mt-1 text-sm">Start one from this lane&apos;s structure, then borrow buildings into it.</p>
                <a className="cta mt-3" href={`/try?remix=${encodeURIComponent(src.lane.handle)}`}>
                  Remix the whole lane
                </a>
              </div>
            ) : (
              <ul className="grid gap-5 sm:grid-cols-2" aria-label="Your lanes">
                {mine.map((l) => {
                  // your lane, wearing the borrowed facade in your own colours: exactly what the draft will show
                  const d = dna(l.draft.seed, l.draft.pins, { [`v_${src.scene}`]: src.variant } as Partial<Record<DnaKey, number>>);
                  const has = src.scene === "gate" || l.draft.scenes.includes(src.scene as never);
                  return (
                    <li key={l.id} className="rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] p-3" style={{ ...(triadVars(d.palette) as React.CSSProperties), boxShadow: "var(--shadow-paper)" }}>
                      <div className="mx-auto w-40">
                        <Facade scene={src.scene} ctx={{ dna: d, name: l.draft.name, hi: l.draft.nameHi, seed: l.draft.seed }} />
                      </div>
                      <p className="sign mt-2 text-2xl">{l.draft.name}</p>
                      <p className="mono text-xs text-[var(--muted)]">
                        /w/{l.handle} · {has ? "replaces your " + SCENE_META[src.scene].name : "adds a " + SCENE_META[src.scene].name + " to your street"}
                      </p>
                      <form action={take} className="mt-3">
                        <input type="hidden" name="from" value={src.lane.handle} />
                        <input type="hidden" name="scene" value={src.scene} />
                        <input type="hidden" name="lane" value={l.id} />
                        <button className="cta">Is galli mein lagao</button>
                      </form>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <p className="mt-6 text-sm">
            <a className="underline" href={src.scene === "gate" ? `/w/${src.lane.handle}` : `/w/${src.lane.handle}/${src.scene}`}>
              Back to {src.lane.doc.name}
            </a>
          </p>
        </>
      )}
    </main>
  );
}
