import type { Metadata } from "next";
import { withSystem } from "@/lib/db";
import type { LaneDoc } from "@/lib/doc";
import { dna } from "@/lib/dna";
import { triadVars } from "@/lib/palette";
import { Facade } from "@/components/art/facades";
import { KitDefs } from "@/components/art/kit";
import { Door, SCENE_ICON } from "@/components/lane/server";
import { SiteHeader, SiteFooter } from "@/components/site";
import { DEMO_STEPS } from "@/lib/demoSteps";
import { emailLive } from "@/lib/email";

export const revalidate = 600;
export const metadata: Metadata = {
  title: { absolute: "Apni Galli: a free website for your small business" },
  description: "Show your work, take bookings and orders, and answer customer questions, all in one inbox. For home bakers, tutors, mehendi artists and boutiques.",
  alternates: { canonical: "/" },
};

// the same three steps, in the same words, as /demo and the demo inbox
const DEMOS = [
  { handle: "meethi-rasoi", scene: "menu" as const, kind: "Bakery", step: DEMO_STEPS[0] },
  { handle: "taal-studio", scene: "counter" as const, kind: "Dance class", step: DEMO_STEPS[1] },
  { handle: "rangrez-mehendi", scene: "window" as const, kind: "Mehendi artist", step: DEMO_STEPS[2] },
];

const FEATURES: { scene: keyof typeof SCENE_ICON; title: string; line: string; email?: boolean }[] = [
  { scene: "window", title: "Gallery", line: "Photos of your work, each with its own page." },
  { scene: "counter", title: "Bookings", line: "Time slots that are never booked twice. Customers add them to their calendar." },
  { scene: "menu", title: "Orders", line: "Daily stock limits and pickup days. Customers pay you by UPI." },
  { scene: "postbox", title: "Updates", line: "Email sign-ups, confirmed by the customer.", email: true },
  { scene: "notice", title: "Links", line: "Your useful links in one place." },
  { scene: "loft", title: "About", line: "Your story and how you work." },
  { scene: "rooftop", title: "Contact", line: "WhatsApp, call, address and a map." },
];

export default async function Home() {
  const lanes = await withSystem((q) =>
    q.query<{ handle: string; doc: LaneDoc; trade: string }>("select l.handle, v.doc, l.trade from lanes l join lane_versions v on v.id = l.published_version_id where l.is_demo and l.handle = any($1)", [DEMOS.map((d) => d.handle)]),
  ).catch(() => []);
  const me = dna(20261114, { palette: 0, signBorder: 1, signMotif: 3, signLettering: 0, garland: 2 });
  const hero = lanes.find((l) => l.handle === "meethi-rasoi");
  return (
    <main style={triadVars(me.palette) as React.CSSProperties} className="overflow-x-clip">
      <KitDefs awning={18} />
      <div style={{ background: "linear-gradient(var(--sky-1), var(--sky-2))" }}>
        <SiteHeader />
        <section className="mx-auto grid max-w-6xl gap-8 px-4 pb-12 pt-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] md:items-center md:pt-8">
          <div className="min-w-0">
            <h1 className="mast t-hero">A free website for your small business.</h1>
            <p className="mt-4 max-w-prose text-lg">
              Show your work, take bookings and orders, and answer customer questions, all in one inbox. For home bakers, tutors, mehendi artists and boutiques.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a className="cta" href="/try">
                Make my free website
              </a>
              <a className="cta cta-ghost" href="/demo">
                See a demo shop
              </a>
            </div>
            <p className="mt-3 text-sm text-[var(--muted)]">Free to use. Customers pay you directly by UPI.</p>
          </div>
          {hero && (
            <div className="art-frame mx-auto w-full max-w-[340px]" aria-hidden="true">
              <Facade scene="gate" ctx={{ dna: dna(hero.doc.seed, hero.doc.pins), name: hero.doc.name, hi: hero.doc.nameHi, seed: hero.doc.seed }} />
            </div>
          )}
        </section>
      </div>

      <section className="mx-auto max-w-6xl px-4 py-14" aria-labelledby="demos">
        <h2 id="demos" className="sign text-4xl">
          Try a demo shop
        </h2>
        <p className="mt-2 max-w-prose text-[var(--muted)]">Three sample shops. Act as a customer, then answer as the owner in the demo inbox.</p>
        <ul className="mt-6 grid gap-4 md:grid-cols-3">
          {DEMOS.map((dm) => {
            const l = lanes.find((x) => x.handle === dm.handle);
            if (!l) return null;
            const d = dna(l.doc.seed, l.doc.pins);
            return (
              <li key={dm.handle} className="min-w-0" style={triadVars(d.palette) as React.CSSProperties}>
                <a href={dm.step.href} className="page-card flex h-full flex-col overflow-hidden rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] text-[#1e1b18]">
                  <span className="page-card-art block aspect-[16/9] overflow-hidden border-b-2 border-[var(--soot)]" aria-hidden="true">
                    <Door scene={dm.scene} label="" />
                  </span>
                  <span className="flex flex-1 flex-col gap-1 p-4">
                    <span className="text-sm text-[#4a4038]">
                      {dm.kind} · {l.doc.city}
                    </span>
                    <span className="text-xl font-semibold leading-tight">{l.doc.name}</span>
                    <span className="mt-1">
                      <span className="font-semibold">Step {DEMO_STEPS.indexOf(dm.step) + 1}: </span>
                      {dm.step.shop}
                    </span>
                    <span className="mt-1 flex-1 text-sm">{dm.step.inbox}</span>
                    <span className="mt-3 inline-flex min-h-11 items-center font-semibold underline decoration-2 underline-offset-4">{dm.step.button}</span>
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
        <p className="mt-6">
          <a className="cta cta-ghost" href="/demo/galla">
            Open the demo inbox
          </a>
        </p>
      </section>

      <section className="border-y-2 border-[var(--soot)] bg-[var(--paper)] py-14 text-[#1e1b18]" aria-labelledby="features">
        <div className="mx-auto max-w-6xl px-4">
          <h2 id="features" className="sign text-4xl">
            What your website can do
          </h2>
          <p className="mt-2 max-w-prose">Pick the pages you need. You can change them any time.</p>
          <ul className="mt-6 grid gap-x-6 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.filter((f) => !f.email || emailLive()).map((f) => (
              <li key={f.title} className="flex gap-3">
                <span className="mt-0.5 h-8 w-10 shrink-0" aria-hidden="true">
                  {SCENE_ICON[f.scene]}
                </span>
                <span>
                  <span className="block text-lg font-semibold leading-tight">{f.title}</span>
                  <span className="mt-1 block">{f.line}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-8 px-4 py-14 md:grid-cols-[1fr_1fr] md:items-center" aria-labelledby="inbox">
        <div>
          <h2 id="inbox" className="sign text-4xl">
            One inbox for everything
          </h2>
          <p className="mt-3 text-lg">Every order, booking and question lands in one place. Reply, confirm or mark paid in one tap.</p>
          <p className="mt-3 text-[var(--muted)]">An order shows as paid only when you say the money has arrived.</p>
        </div>
        <div className="rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] p-5 text-[#1e1b18]" style={{ boxShadow: "var(--shadow-paper)" }} role="img" aria-label="Example: an order for 2 kaju katli boxes, ₹960, pickup Saturday, with Reply, Confirm and Mark paid buttons">
          <p className="text-sm text-[#4a4038]">New order · Pickup Saturday</p>
          <p className="mt-1 text-xl font-semibold">2 × Kaju katli box</p>
          <p className="tabular-nums">₹960 · Not paid yet</p>
          <div className="mt-4 flex flex-wrap gap-2" aria-hidden="true">
            {["Reply", "Confirm", "Mark paid"].map((k, i) => (
              <span key={k} className={i === 1 ? "cta pointer-events-none !cursor-default" : "btn pointer-events-none !cursor-default"}>
                {k}
              </span>
            ))}
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
