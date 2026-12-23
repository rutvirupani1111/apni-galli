import { notFound } from "next/navigation";
import { loadPublicLane } from "@/lib/lane";
import { KitDefs } from "@/components/art/kit";
import { triadVars } from "@/lib/palette";
import { DeviceToggles, LaneProvider } from "@/components/lane/client";
import { DemoBanner, LaneHeader, StreetPlate } from "@/components/lane/bits";
import { DemoLinkSheet } from "@/components/lane/DemoLinkSheet";
import { laneDna, plateItems, sceneOrder } from "@/components/lane/server";
import { computeStatus } from "@/lib/status";

export const revalidate = 300;

export default async function LaneLayout({ children, params }: { children: React.ReactNode; params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const lane = await loadPublicLane(handle);
  if (!lane) notFound();
  if (lane.suspended) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16">
        <h1 className="mast t-mast">This shop is not available</h1>
        <p className="mt-4">It has been taken down after a report. If you own it, write to the Apni Galli team from your account email.</p>
      </main>
    );
  }
  const d = laneDna(lane);
  const now = new Date();
  const st = computeStatus({ tz: lane.tz, hours: lane.hours, closures: lane.closures }, now);
  return (
    <div style={triadVars(d.palette) as React.CSSProperties} className="lane min-h-dvh pb-20 md:pb-0">
      <KitDefs awning={d.awning} />
      <LaneProvider handle={lane.handle} tz={lane.tz} scenes={sceneOrder(lane)}>
        {lane.isDemo && <DemoBanner />}
        <LaneHeader name={lane.doc.name} status={{ open: st.open, short: st.short, asof: now.toISOString() }} items={plateItems(lane).map(({ scene, label }) => ({ scene, label }))} />
        <main id="content">{children}</main>
        <footer className="mx-auto mt-16 max-w-6xl px-4 pb-6 text-sm">
          <div className="flex flex-col gap-2 border-t-2 border-dashed border-[var(--line)] pt-4 sm:flex-row sm:items-start sm:justify-between">
            <p>
              Made with Apni Galli.{" "}
              <a className="tap font-semibold underline" href="/">
                Make your own free website
              </a>
            </p>
            <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
              <a className="tap underline" href={`/report?lane=${lane.handle}`}>
                Report this page
              </a>
              <a className="tap underline" href="/privacy">
                Privacy
              </a>
              <DeviceToggles />
            </div>
          </div>
        </footer>
        <StreetPlate items={plateItems(lane)} />
        {lane.isDemo && <DemoLinkSheet />}
      </LaneProvider>
    </div>
  );
}
