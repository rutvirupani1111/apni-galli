// The pages of a shop. Each starts with one heading that says what the page is for; the drawing beside it is decoration.
import type { PublicLane } from "@/lib/lane";
import type { SceneSlug } from "@/lib/dna";
import { galleryWords, sceneInfo } from "@/lib/doc";
import { rupees } from "@/lib/money";
import { computeStatus, hoursSummary } from "@/lib/status";
import { pickupDays } from "@/lib/pickup";
import { localDate } from "@/lib/time";
import { emailLive } from "@/lib/email";
import { baseUrl } from "@/lib/url";
import { ChitForm } from "./ChitForm";
import { Counter } from "./Counter";
import { MenuBoard } from "./MenuBoard";
import { MapTap, PostboxForm } from "./bits";
import { RaastaMap } from "./RaastaMap";
import { EmptyBoard, EmptyHooks, EmptyNotes, EmptyRack } from "./Empty";
import { SceneRoot, StatusPill, WalkLink } from "./client";
import { CoverMotif, FacadeFor, visibleScenes } from "./server";

const modesOf = (lane: PublicLane) => ({ counterMode: lane.doc.counterMode, menuMode: lane.doc.menuMode, trade: lane.trade });

/** The top of every page: its heading, a line of intro, and the building drawn small beside it. */
function SceneHead({ lane, scene, title, intro }: { lane: PublicLane; scene: SceneSlug; title: string; intro?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_72px] items-center gap-4 border-b-2 border-[var(--soot)] pb-4 sm:grid-cols-[minmax(0,1fr)_96px]">
      <div className="min-w-0">
        <h1 className="mast t-mast">{title}</h1>
        {intro && <p className="mt-2 max-w-prose text-lg">{intro}</p>}
      </div>
      <div aria-hidden="true">
        <FacadeFor lane={lane} scene={scene} />
      </div>
    </div>
  );
}


export function WindowScene({ lane }: { lane: PublicLane }) {
  const items = lane.doc.window.items;
  return (
    <SceneRoot scene="window">
      <section className="mx-auto max-w-6xl px-4 pt-6">
        {lane.doc.window.title && lane.doc.window.title !== "Gallery" && <p className="pt-1 text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">Gallery</p>}
        <SceneHead lane={lane} scene="window" title={lane.doc.window.title || sceneInfo("window", modesOf(lane)).title} />
        {items.length === 0 ? (
          <div className="mt-8">
            <EmptyRack>
              {lane.doc.scenes.includes("counter") && (
                <WalkLink className="btn" href={`/w/${lane.handle}/counter`}>
                  {sceneInfo("counter", modesOf(lane)).action}
                </WalkLink>
              )}
              {visibleScenes(lane).includes("postbox") && (
                <WalkLink className="btn" href={`/w/${lane.handle}/postbox`}>
                  Get updates by email
                </WalkLink>
              )}
            </EmptyRack>
          </div>
        ) : (
          <ul className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {items.map((it, i) => (
              <li key={it.id} className="min-w-0">
                <WalkLink href={`/w/${lane.handle}/window/${it.id}`} className="group block h-full rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] text-[#1e1b18]">
                  <span className="relative block aspect-[4/5] overflow-hidden border-b-2 border-[#1e1b18]" style={{ background: i % 3 === 0 ? "var(--lane-c)" : i % 3 === 1 ? "var(--paper)" : "color-mix(in srgb, var(--lane-b) 25%, var(--chalk))" }} aria-hidden="true">
                    <svg viewBox="0 0 200 260" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full transition-transform duration-300 group-hover:scale-[1.03]">
                      <CoverMotif motif={it.motif} seed={lane.doc.seed} />
                    </svg>
                    {it.stamp && <span className="absolute left-2 top-2 rounded-sm bg-[#1e1b18] px-2 py-0.5 text-sm font-semibold text-[#fff4e0]">{galleryWords(lane.trade, !!it.price_paise)[it.stamp]}</span>}
                  </span>
                  <span className="block p-3">
                    <span className="block font-semibold leading-tight">{it.title}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                      {it.price_paise ? <span className="font-semibold tabular-nums">{rupees(it.price_paise)}</span> : null}
                      {it.tag && <span className="rounded-sm bg-[#1e1b18] px-1.5 text-xs text-[#fff4e0]">{it.tag}</span>}
                      {it.stamp && <span className="sr-only">{galleryWords(lane.trade, !!it.price_paise)[it.stamp]}</span>}
                    </span>
                  </span>
                </WalkLink>
              </li>
            ))}
          </ul>
        )}
      </section>
    </SceneRoot>
  );
}

export function CounterScene({ lane, replaces }: { lane: PublicLane; replaces?: string | null }) {
  const doc = lane.doc;
  const enquiry = doc.counterMode === "enquiry";
  const info = sceneInfo("counter", modesOf(lane));
  const svcs = lane.services.map((s) => ({ id: s.id, name: s.name.en, minutes: s.minutes, capacity: s.capacity, price: s.price_paise ? rupees(s.price_paise) : null, auto: s.auto_confirm }));
  const counter = (
    <Counter
      handle={lane.handle}
      services={svcs}
      tz={lane.tz}
      hours={{ tz: lane.tz, hours: lane.hours, closures: lane.closures }}
      laneName={doc.name}
      replaces={replaces}
      emailEnabled={emailLive() && !lane.isDemo}
      demo={lane.isDemo}
      noun={lane.trade === "tutor" ? "class" : "service"}
      serverToday={localDate(new Date(), lane.tz)}
    />
  );
  return (
    <SceneRoot scene="counter">
      <section className="mx-auto max-w-6xl px-4 pt-6">
        <SceneHead lane={lane} scene="counter" title={info.title} intro={doc.counter.pitch} />
      </section>
      <section className="mx-auto mt-6 grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-10 px-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {enquiry ? (
          <>
            <div>
              <ChitForm handle={lane.handle} scene="counter" fields={doc.chitFields} allowFile={["mehendi", "designer", "photo"].includes(lane.trade)} demo={lane.isDemo} />
            </div>
            {svcs.length > 0 && (
              <div>
                <h2 className="sign text-2xl">Prefer to meet first?</h2>
                <p className="mb-4 mt-1 text-[var(--muted)]">Book a time with {doc.name}.</p>
                {counter}
              </div>
            )}
          </>
        ) : (
          <div className="min-w-0 lg:col-span-2">
            <div className="max-w-3xl">{svcs.length ? counter : <EmptyHooks />}</div>
            {/* one job per page: booking comes first, a question is a closed panel below it */}
            <details className="ask-later mt-10 max-w-3xl border-t-2 border-dashed border-[var(--line)] pt-4">
              <summary className="btn">Have a question? Ask us</summary>
              <p className="mb-4 mt-3 text-[var(--muted)]">Ask before you book. The reply comes to your own page.</p>
              <ChitForm handle={lane.handle} scene="counter" fields={doc.chitFields} demo={lane.isDemo} />
            </details>
          </div>
        )}
      </section>
    </SceneRoot>
  );
}

export function MenuScene({ lane }: { lane: PublicLane }) {
  const doc = lane.doc;
  const hours = { tz: lane.tz, hours: lane.hours, closures: lane.closures };
  const days = pickupDays(hours, new Date(), doc.menu.cutoff);
  return (
    <SceneRoot scene="menu">
      <section className="mx-auto max-w-6xl px-4 pt-6">
        <SceneHead lane={lane} scene="menu" title={sceneInfo("menu", modesOf(lane)).title} intro={doc.menu.pitch} />
        <div className="mt-6">
          {lane.menu.length ? (
            <MenuBoard
              handle={lane.handle}
              items={lane.menu.map((m) => ({ id: m.id, name: m.name.en, hi: m.name.hi, blurb: m.blurb, price_paise: m.price_paise, cap: m.daily_cap }))}
              days={days}
              hours={hours}
              cutoff={doc.menu.cutoff ?? null}
              pickupNote={doc.menu.pickupNote}
              mode={doc.menuMode}
              laneName={doc.name}
              isDemo={lane.isDemo}
              upiName={doc.upi.vpa ? (doc.upi.name ?? doc.name) : null}
              whatsapp={doc.contact.whatsapp?.replace(/\D/g, "") || null}
            />
          ) : (
            <EmptyBoard>
              {lane.doc.scenes.includes("counter") && (
                <WalkLink className="btn" href={`/w/${lane.handle}/counter`}>
                  Ask a question
                </WalkLink>
              )}
            </EmptyBoard>
          )}
        </div>
      </section>
    </SceneRoot>
  );
}

export function PostboxScene({ lane }: { lane: PublicLane }) {
  // a sign-up needs an email to confirm it; until email can be sent, a real shop's page says so instead of taking one
  const off = !lane.isDemo && !emailLive();
  return (
    <SceneRoot scene="postbox">
      <section className="mx-auto max-w-3xl px-4 pt-6">
        <SceneHead lane={lane} scene="postbox" title={sceneInfo("postbox", modesOf(lane)).title} intro={off ? undefined : lane.doc.postbox.pitch} />
        <div className="mt-6 max-w-sm">
          {off ? (
            <div className="rounded-md border-2 border-dashed border-[var(--line)] p-4">
              <p className="font-semibold">{lane.doc.name} does not send email updates yet.</p>
              {lane.doc.scenes.includes("rooftop") && (
                <WalkLink className="btn mt-3" href={`/w/${lane.handle}/rooftop`}>
                  Contact {lane.doc.name}
                </WalkLink>
              )}
            </div>
          ) : (
            <PostboxForm handle={lane.handle} emailEnabled={emailLive() && !lane.isDemo} />
          )}
        </div>
      </section>
    </SceneRoot>
  );
}

/** "en.wikipedia.org", or "On this website" for a page of this site. */
function linkHost(url: string, handle: string): string {
  try {
    const u = new URL(url);
    if (u.protocol === "mailto:") return "Email";
    if (u.protocol === "tel:") return "Phone";
    const own = new URL(baseUrl()).host;
    if (u.host === own && u.pathname.startsWith(`/w/${handle}`)) return "On this website";
    return u.host.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function NoticeScene({ lane }: { lane: PublicLane }) {
  const now = Date.now();
  const notes = lane.notes.filter((n) => (!n.show_from || new Date(n.show_from).getTime() <= now) && (!n.show_until || new Date(n.show_until).getTime() > now));
  return (
    <SceneRoot scene="notice">
      <section className="mx-auto max-w-4xl px-4 pt-6">
        <SceneHead lane={lane} scene="notice" title={sceneInfo("notice", modesOf(lane)).title} intro={lane.doc.notice.pitch} />
        <div className="mt-6">
          {notes.length === 0 ? (
            <EmptyNotes />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {notes.map((n) => (
                <li key={n.id} className="min-w-0">
                  <a href={`/go/${n.id}`} className="link-card flex h-full min-h-16 items-center justify-between gap-3 rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] px-4 py-3 text-[#1e1b18]" rel="noopener">
                    <span className="min-w-0">
                      <span className="block font-semibold leading-snug">{n.label}</span>
                      <span className="mt-0.5 block truncate text-sm text-[#4a4038]">{linkHost(n.url, lane.handle)}</span>
                    </span>
                    <svg viewBox="0 0 20 20" className="size-5 shrink-0" aria-hidden="true">
                      <path d="M7 4l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </SceneRoot>
  );
}

export function LoftScene({ lane }: { lane: PublicLane }) {
  const l = lane.doc.loft;
  return (
    <SceneRoot scene="loft">
      <article className="mx-auto max-w-3xl px-4 pt-6">
        <SceneHead lane={lane} scene="loft" title={sceneInfo("loft", modesOf(lane)).title} />
        {l.story && <p className="mt-6 text-lg leading-relaxed">{l.story}</p>}
        {l.steps.length > 0 && (
          <section className="mt-8">
            <h2 className="sign text-2xl">How we work</h2>
            <ol className="mt-3 space-y-3">
              {l.steps.map((s, i) => (
                <li key={i} className="flex gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full border-2 border-[var(--soot)] text-sm font-semibold tabular-nums">{i + 1}</span>
                  <span className="pt-1">{s}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
        {l.tools.length > 0 && (
          <section className="mt-8">
            <h2 className="sign text-2xl">What we use</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {l.tools.map((t) => (
                <li key={t} className="rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] px-3 py-1 text-[#1e1b18]">
                  {t}
                </li>
              ))}
            </ul>
          </section>
        )}
      </article>
    </SceneRoot>
  );
}

export function RooftopScene({ lane }: { lane: PublicLane }) {
  const c = lane.doc.contact;
  const st = computeStatus({ tz: lane.tz, hours: lane.hours, closures: lane.closures }, new Date());
  const wa = c.whatsapp?.replace(/\D/g, "");
  const demo = lane.isDemo;
  // on a demo shop the contact buttons open a note instead of messaging a number that belongs to nobody
  const contact = (kind: "whatsapp" | "call" | "email", href: string, label: string, primary = false) =>
    demo ? (
      <button type="button" className={primary ? "cta" : "btn"} data-demo-link={kind}>
        {label}
      </button>
    ) : (
      <a className={primary ? "cta" : "btn"} href={href} {...(kind === "whatsapp" ? { target: "_blank", rel: "noreferrer" } : {})}>
        {label}
      </a>
    );
  return (
    <SceneRoot scene="rooftop">
      <section className="mx-auto max-w-4xl px-4 pt-6">
        <SceneHead lane={lane} scene="rooftop" title={sceneInfo("rooftop", modesOf(lane)).title} intro={lane.doc.rooftop.note} />
        <StatusPill fallback={{ open: st.open, line: st.line, reason: st.reason }} stillCan="" />
        <p className="mt-2 text-sm text-[var(--muted)]">{hoursSummary(lane.hours)}</p>
        <ul className="mt-6 divide-y-2 divide-dashed divide-[var(--line)] border-y-2 border-dashed border-[var(--line)]">
          {wa && (
            <li className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="font-semibold">WhatsApp</span>
              {contact("whatsapp", `https://wa.me/${wa}?text=${encodeURIComponent(`Hello ${lane.doc.name}, I found your website.`)}`, "Message on WhatsApp", true)}
            </li>
          )}
          {c.phone && (
            <li className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="font-semibold">Phone</span>
              {contact("call", `tel:${c.phone.replace(/[^\d+]/g, "")}`, demo ? "Call" : `Call ${c.phone}`)}
            </li>
          )}
          {c.email && (
            <li className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="font-semibold">Email</span>
              {contact("email", `mailto:${c.email}`, demo ? "Send an email" : c.email)}
            </li>
          )}
          {c.mapPin ? (
            <li className="py-4">
              {c.address && <p className="mb-3">{c.address}</p>}
              <RaastaMap
                pin={c.mapPin}
                name={lane.doc.name}
                handle={lane.handle}
                marker={
                  <span className="map-door" aria-hidden="true">
                    <span className="map-door-card">
                      <FacadeFor lane={lane} scene="gate" bare />
                    </span>
                    <span className="map-door-stem" />
                    <span className="map-door-dot" />
                  </span>
                }
              />
            </li>
          ) : (
            c.address && (
              <li className="py-3">
                <p className="font-semibold">Address</p>
                <p className="mt-1">{c.address}</p>
                <div className="mt-3">
                  <MapTap query={c.mapQuery || c.address} />
                </div>
              </li>
            )
          )}
        </ul>
      </section>
    </SceneRoot>
  );
}
