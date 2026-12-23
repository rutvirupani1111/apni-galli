import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublicLane, type PublicLane } from "@/lib/lane";
import { SCENES, type SceneSlug } from "@/lib/dna";
import { sceneInfo } from "@/lib/doc";
import { CounterScene, LoftScene, MenuScene, NoticeScene, PostboxScene, RooftopScene, WindowScene } from "@/components/lane/scenes";

export const revalidate = 300;
// nothing is built ahead; each lane page is rendered on its first visit and then served from the CDN
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ handle: string; scene: string }> }): Promise<Metadata> {
  const { handle, scene } = await params;
  const lane = await loadPublicLane(handle);
  if (!lane || !SCENES.includes(scene as SceneSlug) || !lane.doc.scenes.includes(scene as SceneSlug)) return { title: "Page not found", robots: { index: false } };
  const m = sceneInfo(scene as SceneSlug, { counterMode: lane.doc.counterMode, menuMode: lane.doc.menuMode, trade: lane.trade });
  return { title: `${m.title}: ${lane.doc.name}`, description: lane.doc.tagline, alternates: { canonical: `/w/${handle}/${scene}` }, openGraph: { title: `${m.title}: ${lane.doc.name}`, description: lane.doc.tagline, images: [`/w/${handle}/og?scene=${scene}`] } };
}

function SceneSwitch({ lane, scene }: { lane: PublicLane; scene: SceneSlug }) {
  switch (scene) {
    case "window":
      return <WindowScene lane={lane} />;
    case "counter":
      return <CounterScene lane={lane} />;
    case "menu":
      return <MenuScene lane={lane} />;
    case "postbox":
      return <PostboxScene lane={lane} />;
    case "notice":
      return <NoticeScene lane={lane} />;
    case "loft":
      return <LoftScene lane={lane} />;
    case "rooftop":
      return <RooftopScene lane={lane} />;
  }
}

export default async function ScenePage({ params }: { params: Promise<{ handle: string; scene: string }> }) {
  const { handle, scene } = await params;
  const lane = await loadPublicLane(handle);
  if (!lane || !SCENES.includes(scene as SceneSlug) || !lane.doc.scenes.includes(scene as SceneSlug)) notFound();
  return <SceneSwitch lane={lane} scene={scene as SceneSlug} />;
}
