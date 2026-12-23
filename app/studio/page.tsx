import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentOwner, destroySession } from "@/lib/auth";
import { withOwner } from "@/lib/db";
import type { LaneDoc } from "@/lib/doc";
import { dna } from "@/lib/dna";
import { triadVars } from "@/lib/palette";
import { Facade } from "@/components/art/facades";
import { KitDefs } from "@/components/art/kit";
import { RecoveryCode } from "@/components/studio/RecoveryCode";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Studio", robots: { index: false } };

async function logout() {
  "use server";
  await destroySession();
  redirect("/");
}

export default async function Studio({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const me = await currentOwner();
  if (!me) redirect("/login?next=/studio");
  const lanes = await withOwner(me.id, (q) =>
    q.query<{ id: string; handle: string; draft: LaneDoc; published_version_id: string | null; new_chits: number; pending: number }>(
      `select l.id, l.handle, l.draft, l.published_version_id,
              (select count(*)::int from chits c where c.lane_id = l.id and c.status = 'new') as new_chits,
              (select count(*)::int from bookings b where b.lane_id = l.id and b.status = 'pending') as pending
         from lanes l order by l.created_at`,
    ),
  );
  const has = (await withOwner(me.id, (q) => q.query<{ has: boolean }>("select recovery_hash is not null as has from owners where id = $1", [me.id])))[0]?.has ?? false;
  return (
    <main className="mx-auto min-h-dvh max-w-5xl px-4 py-6">
      <KitDefs />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <a href="/" className="sign rounded border-2 border-[#1e1b18] name-plate px-3 py-1 text-xl" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
          Apni Galli
        </a>
        <div className="flex items-center gap-2">
          <span className="text-sm">{me.email}</span>
          <form action={logout}>
            <button className="btn">Log out</button>
          </form>
        </div>
      </header>
      {sp.reset === "1" && (
        <p className="mt-6 rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] p-3 text-[#1e1b18]" role="status">
          Your password is changed. Your recovery code is used up, so make a new one below.
        </p>
      )}
      <h1 className="mast t-mast mt-8">Your websites</h1>
      <ul className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {lanes.map((l) => {
          const d = dna(l.draft.seed, l.draft.pins);
          return (
            <li key={l.id} className="rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] p-3" style={{ ...(triadVars(d.palette) as React.CSSProperties), boxShadow: "var(--shadow-paper)" }}>
              <div className="mx-auto w-40">
                <Facade scene="gate" ctx={{ dna: d, name: l.draft.name, hi: l.draft.nameHi, seed: l.draft.seed }} />
              </div>
              <p className="sign mt-2 text-2xl">{l.draft.name}</p>
              <p className="text-sm text-[var(--muted)]">/w/{l.handle} · {l.published_version_id ? "Live" : "Draft, not live yet"}</p>
              <p className="mt-1 text-sm">
                {l.new_chits} new {l.new_chits === 1 ? "message" : "messages"} · {l.pending} {l.pending === 1 ? "booking" : "bookings"} to confirm
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a className="cta" href={`/studio/${l.id}/galla`}>
                  Inbox
                </a>
                <a className="btn" href={`/studio/${l.id}/edit`}>
                  Edit
                </a>
                <a className="btn" href={`/studio/${l.id}/settings`}>
                  Settings
                </a>
                <a className="btn" href={`/studio/${l.id}/insights`}>
                  Insights
                </a>
                {l.published_version_id && (
                  <a className="btn" href={`/w/${l.handle}`}>
                    View website
                  </a>
                )}
              </div>
            </li>
          );
        })}
        <li>
          <a href="/try" className="grid h-full min-h-60 place-items-center rounded-md border-2 border-dashed border-[var(--soot)] p-6 text-center">
            <span>
              <span className="sign block text-3xl">+ New website</span>
              <span className="text-sm text-[var(--muted)]">4 short questions</span>
            </span>
          </a>
        </li>
      </ul>
      <section className="mt-12 max-w-xl border-t-2 border-dashed border-[var(--line)] pt-6" aria-labelledby="recovery-h">
        <h2 id="recovery-h" className="sign text-2xl">
          If you forget your password
        </h2>
        <p className="mt-1 text-[var(--muted)]">A recovery code lets you set a new password from the log-in page.</p>
        <div className="mt-3">
          <RecoveryCode has={has} />
        </div>
      </section>
    </main>
  );
}
