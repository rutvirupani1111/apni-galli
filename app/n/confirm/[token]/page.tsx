import { headers } from "next/headers";
import { withSystem } from "@/lib/db";
import { ipHash, verifyToken } from "@/lib/crypto";
import { emailLive } from "@/lib/email";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign-up confirmed", robots: { index: false } };

// Double opt-in: only this click turns a pending address into a confirmed subscriber, with a consent record.
export default async function Confirm({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const p = await verifyToken<{ s: string; a: string }>(decodeURIComponent(token));
  let out: { name: string; handle: string; demo: boolean } | null = null;
  if (p && p.a === "confirm" && /^[0-9a-f-]{36}$/.test(p.s)) {
    const h = await headers();
    const ih = await ipHash((h.get("x-forwarded-for") ?? "local").split(",")[0]);
    out = await withSystem(async (q) => {
      const r = await q.query<{ id: string; owner_id: string; handle: string; name: string; is_demo: boolean }>(
        `update subscribers s set status = 'confirmed', confirmed_at = coalesce(confirmed_at, now()), updated_at = now()
           from lanes l where s.id = $1 and l.id = s.lane_id and s.status <> 'unsubscribed'
         returning s.id, s.owner_id, l.handle, l.draft->>'name' as name, l.is_demo`,
        [p.s],
      );
      if (!r[0]) return null;
      await q.query("insert into consents (subscriber_id, owner_id, action, ip_hash, form_version) values ($1,$2,'confirmed',$3,'postbox-v1')", [r[0].id, r[0].owner_id, ih]);
      return { name: r[0].name, handle: r[0].handle, demo: r[0].is_demo };
    });
  }
  return (
    <main className="mx-auto max-w-md px-4 py-16">
      {out ? (
        <>
          <h1 className="mast t-mast">You are signed up</h1>
          <p className="mt-3">
            {out.demo
              ? `This is a demo shop: your sign-up to ${out.name} is confirmed, but no emails will be sent.`
              : emailLive()
                ? `You will now get email updates from ${out.name}. Every email has a one-click unsubscribe link.`
                : `Your sign-up to ${out.name} is confirmed. Emails start when the shop switches them on, and every one has a one-click unsubscribe link.`}
          </p>
          <a className="cta mt-6" href={`/w/${out.handle}`}>
            Back to {out.name}
          </a>
        </>
      ) : (
        <>
          <h1 className="mast t-mast">This link has expired</h1>
          <p className="mt-3">This confirmation link is old or not complete. Please sign up again on the shop&apos;s Updates page.</p>
          <a className="cta mt-6" href="/">
            Go to the home page
          </a>
        </>
      )}
    </main>
  );
}
