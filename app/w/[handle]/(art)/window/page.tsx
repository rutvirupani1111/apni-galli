import { notFound } from "next/navigation";
import { loadPublicLane } from "@/lib/lane";
import { WindowScene } from "@/components/lane/scenes";

export const revalidate = 300;
// nothing is built ahead; each lane page is rendered on its first visit and then served from the CDN
export async function generateStaticParams() {
  return [];
}
export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const lane = await loadPublicLane(handle);
  return lane ? { title: `Gallery: ${lane.doc.name}`, description: lane.doc.tagline, alternates: { canonical: `/w/${handle}/window` } } : {};
}

export default async function WindowPage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const lane = await loadPublicLane(handle);
  if (!lane || !lane.doc.scenes.includes("window")) notFound();
  return <WindowScene lane={lane} />;
}
