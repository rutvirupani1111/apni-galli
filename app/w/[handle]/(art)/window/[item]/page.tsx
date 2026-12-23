import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublicLane } from "@/lib/lane";
import { rupees } from "@/lib/money";
import { SceneRoot, WalkLink } from "@/components/lane/client";
import { ChitForm } from "@/components/lane/ChitForm";
import { CoverMotif } from "@/components/lane/server";
import { safeJsonLd } from "@/lib/jsonld";
import { baseUrl } from "@/lib/visitor";
import { galleryWords } from "@/lib/doc";

export const revalidate = 300;
// nothing is built ahead; each lane page is rendered on its first visit and then served from the CDN
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ handle: string; item: string }> }): Promise<Metadata> {
  const { handle, item } = await params;
  const lane = await loadPublicLane(handle);
  const it = lane?.doc.window.items.find((i) => i.id === item);
  if (!lane || !it) return {};
  return { title: `${it.title}: ${lane.doc.name}`, description: it.blurb, openGraph: { title: `${it.title}: ${lane.doc.name}`, description: it.blurb, images: [`/w/${handle}/og?scene=window`] } };
}

export default async function ItemPage({ params }: { params: Promise<{ handle: string; item: string }> }) {
  const { handle, item } = await params;
  const lane = await loadPublicLane(handle);
  const it = lane?.doc.window.items.find((i) => i.id === item);
  if (!lane || !it) notFound();
  const jsonLd = { "@context": "https://schema.org", "@type": it.price_paise ? "Product" : "CreativeWork", name: it.title, description: it.blurb, url: `${baseUrl()}/w/${handle}/window/${it.id}`, ...(it.price_paise ? { offers: { "@type": "Offer", price: (it.price_paise / 100).toFixed(2), priceCurrency: "INR" } } : {}) };
  const words = galleryWords(lane.trade, !!it.price_paise);
  const verb = words.ask;
  const back = lane.doc.window.title || "Gallery";
  const stampWord = it.stamp === "sold" ? words.sold : it.stamp === "booked" ? words.booked : null;
  return (
    <SceneRoot scene="window">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
      <div className="mx-auto max-w-5xl px-4 pt-4">
        <WalkLink href={`/w/${handle}/window`} className="tap underline">
          ← Back to {back}
        </WalkLink>
      </div>
      <article className="mx-auto mt-3 grid max-w-5xl gap-6 px-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start md:gap-8">
        <div className="relative mx-auto aspect-[3/4] w-full max-w-[280px] min-w-0 self-start border-2 border-[#1e1b18] md:sticky md:top-24 md:max-w-none" style={{ background: "var(--lane-c)", boxShadow: "var(--shadow-paper)" }} aria-hidden="true">
          <svg viewBox="0 0 200 260" className="absolute inset-0 h-full w-full" aria-hidden="true">
            <CoverMotif motif={it.motif} seed={lane.doc.seed} />
          </svg>
          {stampWord && <span className="absolute left-2 top-2 rounded-sm bg-[#1e1b18] px-2 py-0.5 text-sm font-semibold text-[#fff4e0]">{stampWord}</span>}
        </div>
        <div className="min-w-0">
          <h1 className="mast t-mast outline-none">{it.title}</h1>
          {it.tag && <p className="mt-1 text-sm font-semibold">{it.tag}</p>}
          {it.stamp && <p className="mt-1 font-semibold">{it.stamp === "sold" ? words.sold : "Booked up for now"}</p>}
          <p className="mt-3 text-lg">{it.blurb}</p>
          {it.price_paise ? <p className="mt-3 inline-block rounded-sm border-2 border-[#1e1b18] bg-[var(--haldi)] px-2 text-xl font-semibold tabular-nums text-[#1e1b18]">{rupees(it.price_paise)}</p> : null}
          <div className="mt-6">
            {it.stamp === "sold" ? (
              <p className="text-[var(--muted)]">
                {lane.trade === "boutique" ? "This piece is sold." : "This one is not available now."} Want something like it?{" "}
                <a className="underline" href={`/w/${handle}#ask`}>
                  Ask a question
                </a>
              </p>
            ) : it.stamp === "booked" ? (
              // booked up: no form asking to book it; one tap opens a question about another date
              <details className="ask-later">
                <summary className="cta">Ask about another date</summary>
                <div className="mt-4">
                  <ChitForm handle={handle} scene="window" fields={lane.doc.chitFields} prefill={{ msg: `Another date for: ${it.title}`, piece: it.title }} about={it.title} title="Ask about another date" demo={lane.isDemo} />
                </div>
              </details>
            ) : (
              <ChitForm handle={handle} scene="window" fields={lane.doc.chitFields} prefill={{ msg: `${verb}: ${it.title}`, piece: it.title }} about={it.title} title={verb} demo={lane.isDemo} />
            )}
          </div>
        </div>
      </article>
    </SceneRoot>
  );
}
