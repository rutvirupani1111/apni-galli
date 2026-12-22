import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublicLane } from "@/lib/lane";
import { sceneInfo } from "@/lib/doc";
import { LiveText, SceneRoot, WalkLink } from "@/components/lane/client";
import { Door, coverLine, sceneOrder } from "@/components/lane/server";

export const revalidate = 300;
// nothing is built ahead; each lane page is rendered on its first visit and then served from the CDN
export async function generateStaticParams() {
  return [];
}
export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  const lane = await loadPublicLane(handle);
  return lane ? { title: `All pages: ${lane.doc.name}`, description: `Every page of ${lane.doc.name} in one place.`, robots: { index: false } } : {};
}

/** Every page of a shop on one screen, each with a live line (open now, times free today). */
export default async function AllPages({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const lane = await loadPublicLane(handle);
  if (!lane) notFound();
  const modes = { counterMode: lane.doc.counterMode, menuMode: lane.doc.menuMode, trade: lane.trade };
  const booking = lane.services.length > 0 && lane.doc.counterMode === "booking";
  return (
    <SceneRoot scene="map">
      <section className="mx-auto max-w-6xl px-4 pt-6">
        <h1 className="mast t-mast">All pages</h1>
        <p className="mt-2 text-lg">Everything on {lane.doc.name}&apos;s website.</p>
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          {sceneOrder(lane).map((s) => {
            const info = sceneInfo(s, modes);
            const fallback = coverLine(lane, s);
            const live = s === "gate" ? <LiveText kind="short" fallback={fallback} /> : s === "counter" && booking ? <LiveText kind="free" fallback={fallback} /> : fallback;
            return (
              <li key={s} className="min-w-0">
                <WalkLink href={s === "gate" ? `/w/${handle}` : `/w/${handle}/${s}`} className="page-card flex h-full flex-col overflow-hidden rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] text-[#1e1b18]">
                  <span className="page-card-art block aspect-[4/3] overflow-hidden border-b-2 border-[var(--soot)]" aria-hidden="true">
                    <Door scene={s} label={info.hi} />
                  </span>
                  <span className="flex flex-1 flex-col gap-1 p-3">
                    <span className="text-lg font-semibold leading-tight">{s === "gate" ? "Home" : info.title}</span>
                    <span className="text-sm leading-snug text-[#4a4038]">{live}</span>
                  </span>
                </WalkLink>
              </li>
            );
          })}
        </ul>
      </section>
    </SceneRoot>
  );
}
