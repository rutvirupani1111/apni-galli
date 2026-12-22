import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/site";

export const metadata: Metadata = {
  title: "Try the demo",
  description: "Act as a customer in a sample shop, then see what the shop owner gets. Takes about 2 minutes.",
  alternates: { canonical: "/demo" },
  openGraph: { title: "Try the demo | Apni Galli", description: "Act as a customer in a sample shop, then see what the shop owner gets.", images: ["/opengraph-image"] },
};

const STEPS = [
  { title: "Order sweets", line: "Order 2 boxes of kaju katli from a home bakery for pickup.", href: "/w/meethi-rasoi/menu", button: "Open the bakery" },
  { title: "Book a class", line: "Book a free trial class at a dance studio. Try the same time in a second tab: it cannot be booked twice.", href: "/w/taal-studio/counter", button: "Open the dance class" },
  { title: "Ask about a wedding date", line: "Send a mehendi artist your date, venue and how many hands.", href: "/w/rangrez-mehendi/counter", button: "Open the mehendi artist" },
  { title: "See what the owner gets", line: "Everything you sent is in the demo inbox. Reply, confirm or mark paid, then open your own order or booking page to see it change. New items appear within 15 seconds.", href: "/demo/galla", button: "Open the owner inbox" },
];

export default function Demo() {
  return (
    <main className="min-h-dvh">
      <SiteHeader />
      <section className="mx-auto max-w-3xl px-4 pb-6 pt-4">
        <h1 className="mast t-hero">Try Apni Galli in 2 minutes</h1>
        <p className="mt-3 text-lg">This is a demo. Act as a customer in a sample shop, then see what the shop owner gets.</p>
        <ol className="mt-8 space-y-4">
          {STEPS.map((s, i) => (
            <li key={s.href} className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-3 rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] p-4 text-[#1e1b18]" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
              <span className="grid size-11 place-items-center rounded-full border-2 border-[#1e1b18] bg-[var(--haldi)] text-lg font-semibold" aria-hidden="true">
                {i + 1}
              </span>
              <div className="min-w-0">
                <h2 className="text-xl font-semibold leading-tight">
                  <span className="sr-only">Step {i + 1}: </span>
                  {s.title}
                </h2>
                <p className="mt-1">{s.line}</p>
                <a className={i === 3 ? "cta mt-3" : "btn mt-3"} href={s.href}>
                  {s.button}
                </a>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-6 text-sm text-[var(--muted)]">Demo orders, bookings and questions are deleted after a day. Nothing is charged and no messages are sent.</p>
      </section>
      <SiteFooter />
    </main>
  );
}
