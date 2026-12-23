"use client";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { beacon, useLane, WalkLink, OpenDot } from "./client";
import { isEmailAddress } from "@/lib/contact";

/** The demo notice: one plain sentence and the way to the inbox. It scrolls away; the header stays. */
export function DemoBanner() {
  return (
    <div className="demo-banner bg-[#1e1b18] text-[#fff4e0]">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-1.5">
        <p className="text-sm leading-snug">Demo shop. Anything you send appears in the demo inbox.</p>
        <a className="inline-flex min-h-11 shrink-0 items-center rounded-md bg-[var(--haldi)] px-3 text-sm font-semibold text-[#1e1b18]" href="/demo/galla">
          Open inbox
        </a>
      </div>
    </div>
  );
}

/** Sticky header: the shop name (a link home), the pages (on a laptop or desktop) and whether it is open right now. */
export function LaneHeader({ name, status, items = [] }: { name: string; status: { open: boolean; short: string; asof: string }; items?: { scene: string; label: string }[] }) {
  const { handle, live } = useLane();
  const path = usePathname();
  const seg = path.split("/")[3] ?? "gate";
  // the status as of the last render paints first; the live island replaces it, with a 150 ms fade, only if it differs
  const short = live?.status.short ?? status.short;
  return (
    <header className="lane-header sticky top-0 z-40 border-b-2 border-[var(--soot)] bg-[var(--chalk)]">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
        <WalkLink href={`/w/${handle}`} className="min-w-0 shrink">
          <span
            id="header-sign"
            className="sign name-plate inline-flex min-h-11 max-w-full items-center rounded-[4px] border-2 border-[#1e1b18] px-3 py-1 text-xl leading-tight"
            style={{ boxShadow: "var(--shadow-paper-sm)" }}
          >
            <span className="[overflow-wrap:anywhere]">{name}</span>
          </span>
        </WalkLink>
        {/* from 768 px the pages sit here, as an ordinary top menu; phones keep the bar at the bottom */}
        {items.length > 1 && (
          <nav aria-label="Pages" className="ml-auto hidden md:block">
            <ul className="flex flex-wrap items-center justify-end gap-x-1">
              {items.map((it) => {
                const here = it.scene === seg;
                return (
                  <li key={it.scene}>
                    <WalkLink href={it.scene === "gate" ? `/w/${handle}` : `/w/${handle}/${it.scene}`} ariaCurrent={here ? "page" : undefined} className={`head-link ${here ? "is-here" : ""}`}>
                      {it.label}
                    </WalkLink>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
        <span className={`ml-auto flex shrink-0 items-center gap-2 text-sm ${items.length > 1 ? "md:ml-3" : ""}`}>
          <OpenDot fallback={status.open} />
          <span key={short} className={live && live.status.short !== status.short ? "status-swap" : ""} data-asof={live ? undefined : status.asof}>
            {short}
          </span>
        </span>
      </div>
    </header>
  );
}

/** The page nav, fixed at the bottom: one icon and one plain label per page. */
export function StreetPlate({ items }: { items: { scene: string; label: string; icon: React.ReactNode }[] }) {
  const { handle } = useLane();
  const path = usePathname();
  const seg = path.split("/")[3] ?? "gate";
  const cur = items.findIndex((i) => i.scene === seg);
  const href = (s: string) => (s === "gate" ? `/w/${handle}` : `/w/${handle}/${s}`);
  return (
    <nav aria-label="Pages" className="street-plate fixed inset-x-0 bottom-0 z-40 border-t-2 border-[#1e1b18] bg-[var(--tin)] text-[#1e1b18] md:hidden">
      <ul className="no-scrollbar mx-auto flex max-w-2xl overflow-x-auto" data-noswipe>
        {items.map((it, i) => {
          const here = i === cur;
          return (
            <li key={it.scene} className="min-w-[60px] flex-1">
              <WalkLink
                href={href(it.scene)}
                ariaCurrent={here ? "page" : undefined}
                className={`plate-link flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 pb-1.5 pt-2 text-center ${here ? "is-here" : ""}`}
              >
                <span className="h-5 w-6" aria-hidden="true">
                  {it.icon}
                </span>
                <span className="text-sm leading-tight">{it.label}</span>
              </WalkLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function PostboxForm({ handle, emailEnabled }: { handle: string; emailEnabled?: boolean }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "pending" | "confirmed">("idle");
  const [err, setErr] = useState("");
  const [demoLink, setDemoLink] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-2"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (!isEmailAddress(email)) return setErr("Please enter a valid email address.");
        setErr("");
        setState("busy");
        try {
          const r = await fetch(`/api/w/${handle}/subscribe`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, website: "" }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) {
            setErr(j.error ?? "Something went wrong. Please try again.");
            setState("idle");
            return;
          }
          setState(j.status);
          setDemoLink(j.confirmUrl);
        } catch {
          setErr("No internet connection. Please try again.");
          setState("idle");
        }
      }}
    >
      {state === "pending" || state === "confirmed" ? (
        <div role="status" className="rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] p-4 text-[#1e1b18]">
          {state === "confirmed" ? (
            <p className="text-xl font-semibold">You are already signed up.</p>
          ) : demoLink ? (
            <>
              <p className="text-xl font-semibold">One more step.</p>
              <p className="mt-1">This is a demo shop, so no email was sent. Confirm here instead:</p>
              <a className="btn mt-3" href={demoLink}>
                Confirm sign-up
              </a>
            </>
          ) : emailEnabled ? (
            <>
              <p className="text-xl font-semibold">Check your inbox to confirm.</p>
              <p className="mt-1">We sent you a link. Updates start only after you click it.</p>
            </>
          ) : (
            <>
              <p className="text-xl font-semibold">Saved.</p>
              <p className="mt-1">Email updates have not started yet. Nothing is sent to you until you confirm by email.</p>
            </>
          )}
        </div>
      ) : (
        <>
          <label htmlFor="pb-email" className="font-semibold">
            Your email
          </label>
          <input
            id="pb-email"
            type="email"
            inputMode="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            maxLength={160}
            aria-invalid={!!err}
            aria-describedby={err ? "pb-err" : "pb-help"}
          />
          {err && (
            <p id="pb-err" className="err" role="alert">
              {err}
            </p>
          )}
          <button className="cta" disabled={state === "busy"}>
            {state === "busy" ? "Signing up…" : "Sign up"}
          </button>
          <p id="pb-help" className="text-sm text-[var(--muted)]">
            {emailEnabled ? "We send a confirmation link first. Every email has a one-click unsubscribe." : "You get a link to confirm first. Every email has a one-click unsubscribe."}
          </p>
        </>
      )}
    </form>
  );
}

/** OpenStreetMap only after a tap, so nothing loads before the visitor asks. */
export function MapTap({ query }: { query: string }) {
  const [state, setState] = useState<"idle" | "loading" | "shown" | "failed">("idle");
  const [src, setSrc] = useState("");
  if (!query) return null;
  const link = `https://www.openstreetmap.org/search?query=${encodeURIComponent(query)}`;
  const show = async () => {
    setState("loading");
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`, { headers: { Accept: "application/json" } });
      const j = (await r.json()) as { lat: string; lon: string }[];
      if (!j[0]) throw new Error("none");
      const lat = Number(j[0].lat);
      const lon = Number(j[0].lon);
      const d = 0.012;
      setSrc(`https://www.openstreetmap.org/export/embed.html?bbox=${lon - d},${lat - d * 0.7},${lon + d},${lat + d * 0.7}&layer=mapnik&marker=${lat},${lon}`);
      setState("shown");
    } catch {
      setState("failed");
    }
  };
  if (state === "shown")
    return (
      <div className="overflow-hidden rounded-md border-2 border-[var(--soot)]">
        <iframe title={`Map: ${query}`} className="h-64 w-full" loading="lazy" src={src} />
        <a className="tap block p-2 underline" href={link} target="_blank" rel="noreferrer">
          Open in OpenStreetMap
        </a>
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn" onClick={show} disabled={state === "loading"}>
        {state === "loading" ? "Loading map…" : "Show map"}
      </button>
      {state === "failed" && (
        <a className="tap underline" href={link} target="_blank" rel="noreferrer">
          Could not load the map. Open it in OpenStreetMap
        </a>
      )}
    </div>
  );
}

export function CtaBeacon({ scene, children, href, className }: { scene: string; children: React.ReactNode; href: string; className?: string }) {
  const { handle } = useLane();
  return (
    <WalkLink href={href} className={className} onWalk={() => beacon(handle, scene, "cta_click")}>
      {children}
    </WalkLink>
  );
}
