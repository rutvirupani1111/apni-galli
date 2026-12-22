import type { Metadata } from "next";
import { demoSid } from "@/lib/demo";
import { Galla } from "@/components/galla/Galla";
import { EmptyDesk } from "@/components/galla/EmptyDesk";
import { SiteHeader } from "@/components/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Inbox (demo)", robots: { index: false } };

export default async function DemoInbox() {
  const sid = await demoSid(false);
  return (
    <main className="min-h-dvh">
      <SiteHeader
        wide
        right={
          <a className="btn" href="/demo">
            Demo steps
          </a>
        }
      />
      <div className="mx-auto max-w-7xl px-4 pb-10 pt-2">
        <h1 className="mast t-mast">Inbox (demo)</h1>
        <p className="mt-2 max-w-prose text-lg">This is what the shop owner sees. Send something from a demo shop, then come back here.</p>
        <div className="mt-6">{sid ? <Galla desk="demo" name="Demo" demo /> : <EmptyDesk demo />}</div>
      </div>
    </main>
  );
}
