import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublicLane } from "@/lib/lane";
import { computeStatus, hoursSummary, schemaOpeningHours } from "@/lib/status";
import { sceneInfo } from "@/lib/doc";
import { TRADES } from "@/lib/trades";
import { ChitForm } from "@/components/lane/ChitForm";
import { LiveText, SceneRoot, StatusPill, WalkLink } from "@/components/lane/client";
import { CtaBeacon } from "@/components/lane/bits";
import { Door, FacadeFor, visibleScenes } from "@/components/lane/server";
import { safeJsonLd } from "@/lib/jsonld";
import { baseUrl } from "@/lib/visitor";

export const revalidate = 300;
// nothing is built ahead; each lane page is rendered on its first visit and then served from the CDN
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  const lane = await loadPublicLane(handle);
  if (!lane) return { title: "Page not found", robots: { index: false } };
  return {
    title: `${lane.doc.name}${lane.doc.city ? `, ${lane.doc.city}` : ""}`,
    description: lane.doc.tagline,
    alternates: { canonical: `/w/${handle}` },
    openGraph: { title: lane.doc.name, description: lane.doc.tagline, images: [`/w/${handle}/og`] },
  };
}

export default async function Gate({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const lane = await loadPublicLane(handle);
  if (!lane) notFound();
  const doc = lane.doc;
  const pages = visibleScenes(lane);
  const modes = { counterMode: doc.counterMode, menuMode: doc.menuMode, trade: lane.trade };
  const st = computeStatus({ tz: lane.tz, hours: lane.hours, closures: lane.closures }, new Date());
  const allowFile = ["mehendi", "designer", "photo"].includes(lane.trade);
  const booking = doc.scenes.includes("counter") && lane.services.length > 0 && doc.counterMode === "booking";
  const ordering = doc.scenes.includes("menu") && lane.menu.length > 0;
  const asksDate = doc.chitFields.some((f) => f.type === "date");
  const primary = booking
    ? { href: `/w/${handle}/counter`, label: sceneInfo("counter", modes).action, scene: "counter" }
    : ordering
      ? { href: `/w/${handle}/menu`, label: sceneInfo("menu", modes).action, scene: "menu" }
      : doc.scenes.includes("counter")
        ? { href: `/w/${handle}/counter`, label: asksDate ? "Ask about your date" : "Ask a question", scene: "counter" }
        : { href: "#ask", label: "Ask a question", scene: "gate" };
  // the second button: the question form below, unless the first button already asks a question
  const other = pages.find((s) => s !== primary.scene && s !== "counter" && s !== "menu");
  const secondary = primary.label.startsWith("Ask") ? (other ? { href: `/w/${handle}/${other}`, label: sceneInfo(other, modes).action } : null) : { href: "#ask", label: "Ask a question" };
  const stillCan = booking ? "You can still book." : ordering ? "You can still order." : "You can still send a question.";
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: doc.name,
    description: doc.tagline,
    address: doc.contact.address,
    openingHours: schemaOpeningHours(lane.hours),
    url: `${baseUrl()}/w/${handle}`,
  };

  return (
    <SceneRoot scene="gate">
      <noscript>
        <meta httpEquiv="refresh" content={`0;url=/w/${handle}/plain`} />
      </noscript>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />

      {/* the words start at the top, so the main button is on the first screen even on a short laptop window */}
      <section className="gate-hero mx-auto grid max-w-6xl gap-8 px-4 pt-6 md:grid-cols-[minmax(0,1fr)_minmax(0,300px)] md:items-start lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)] lg:pt-10">
        <div className="min-w-0">
          <p className="text-sm text-[var(--muted)]">
            {[doc.kind || TRADES[lane.trade]?.short, doc.city].filter(Boolean).join(" · ")}
          </p>
          <h1 className="mast t-mast mt-1">{doc.name}</h1>
          {doc.nameHi && (
            <p lang="hi" className="deva mt-1 text-xl text-[var(--lane-a-ink)]">
              {doc.nameHi}
            </p>
          )}
          <p className="mt-3 max-w-prose text-lg">{doc.tagline}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            {primary.href.startsWith("#") ? (
              <a href={primary.href} className="cta">
                {primary.label}
              </a>
            ) : (
              <CtaBeacon scene="gate" href={primary.href} className="cta">
                {primary.label}
              </CtaBeacon>
            )}
            {secondary &&
              (secondary.href.startsWith("#") ? (
                <a href={secondary.href} className="cta cta-ghost">
                  {secondary.label}
                </a>
              ) : (
                <WalkLink href={secondary.href} className="cta cta-ghost">
                  {secondary.label}
                </WalkLink>
              ))}
          </div>
          {/* the buttons come before the opening hours, so they are on the first screen of a short window */}
          <StatusPill fallback={{ open: st.open, line: st.line, reason: st.reason }} stillCan={stillCan} />
          <p className="mt-2 text-sm text-[var(--muted)]">{hoursSummary(lane.hours)}</p>
        </div>
        <div className="gate-hero-art art-frame mx-auto w-full max-w-[300px] md:max-w-none" aria-hidden="true">
          <FacadeFor lane={lane} scene="gate" />
        </div>
      </section>

      <section className="mx-auto mt-14 max-w-6xl px-4" aria-labelledby="pages-h">
        <h2 id="pages-h" className="sign text-3xl">
          What you can do here
        </h2>
        <ul className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {pages.map((s) => {
            const info = sceneInfo(s, modes);
            return (
              <li key={s} className="min-w-0">
                <WalkLink href={`/w/${handle}/${s}`} className="page-card group flex h-full flex-col overflow-hidden rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] text-[#1e1b18]">
                  <span className="page-card-art block aspect-[4/3] overflow-hidden border-b-2 border-[var(--soot)]" aria-hidden="true">
                    <Door scene={s} label={info.hi} />
                  </span>
                  <span className="flex flex-1 flex-col gap-1 p-3">
                    <span className="text-lg font-semibold leading-tight">{info.title}</span>
                    <span className="text-sm leading-snug text-[#4a4038]">{info.blurb}</span>
                    {s === "counter" && booking && <LiveText kind="free" fallback="" className="text-sm font-semibold leading-snug text-[#1e1b18]" />}
                  </span>
                </WalkLink>
              </li>
            );
          })}
        </ul>
      </section>

      <section id="ask" className="mx-auto mt-14 grid max-w-6xl scroll-mt-24 gap-6 px-4 md:grid-cols-[1fr_1.2fr] md:items-start">
        <div>
          <h2 className="sign text-3xl">Ask a question</h2>
          <p className="mt-2 max-w-prose text-[var(--muted)]">Your message goes straight to {doc.name}. You get a link to a page where their reply will appear.</p>
        </div>
        <ChitForm handle={handle} scene="gate" fields={doc.chitFields} allowFile={allowFile} demo={lane.isDemo} />
      </section>
    </SceneRoot>
  );
}
