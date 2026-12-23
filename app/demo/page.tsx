import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/site";
import { DEMO_AFTER, DEMO_STEPS } from "@/lib/demoSteps";

export const metadata: Metadata = {
  title: "Try the demo",
  description: "Act as a customer in a sample shop, then see what the shop owner gets. Takes about 2 minutes.",
  alternates: { canonical: "/demo" },
  openGraph: { title: "Try the demo | Apni Galli", description: "Act as a customer in a sample shop, then see what the shop owner gets.", images: ["/opengraph-image"] },
};


export default function Demo() {
  return (
    <main className="min-h-dvh">
      <SiteHeader />
      <section className="mx-auto max-w-3xl px-4 pb-6 pt-4">
        <h1 className="mast t-hero">Try Apni Galli in 2 minutes</h1>
        <p className="mt-3 text-lg">Act as a customer in three sample shops. Then answer as the owner in the demo inbox, where everything you sent arrives.</p>
        <ol className="mt-8 space-y-4">
          {DEMO_STEPS.map((s, i) => (
            <li key={s.href} className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-3 rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] p-4 text-[#1e1b18]" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
              <span className="grid size-11 place-items-center rounded-full border-2 border-[#1e1b18] bg-[var(--haldi)] text-lg font-semibold" aria-hidden="true">
                {i + 1}
              </span>
              <div className="min-w-0">
                <h2 className="text-xl font-semibold leading-tight">
                  <span className="sr-only">Step {i + 1}: </span>
                  {s.title}
                </h2>
                <p className="mt-1">{s.shop}</p>
                <p className="mt-1">{s.inbox}</p>
                <a className="btn mt-3" href={s.href}>
                  {s.button}
                </a>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-6">{DEMO_AFTER}</p>
        <a className="cta mt-4" href="/demo/galla">
          Open the demo inbox
        </a>
        <p className="mt-2 text-sm text-[var(--muted)]">Demo orders, bookings and questions are deleted after a day. Nothing is charged and no messages are sent.</p>
      </section>
      <SiteFooter />
    </main>
  );
}
