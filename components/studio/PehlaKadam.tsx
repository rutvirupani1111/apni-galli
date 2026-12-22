"use client";
// Onboarding ("Pehla Kadam" in the code): four short steps, and the website's drawing builds itself as you answer.
import { useEffect, useMemo, useRef, useState } from "react";
import { Facade } from "@/components/art/facades";
import { KitDefs } from "@/components/art/kit";
import { dna, newSeed, type Pins } from "@/lib/dna";
import { triadVars } from "@/lib/palette";
import { TRADES, HOURS_PRESETS, type TradeKey } from "@/lib/trades";
import { WEEKDAYS_SHORT } from "@/lib/time";

type Rule = { weekday: number; opens: string; closes: string };
const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 30)
    .replace(/^-|-$/g, "");

const TZS = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "America/Los_Angeles", "Australia/Sydney"];

export function PehlaKadam({ loggedIn, remix, host }: { loggedIn: boolean; remix: { handle: string; name: string; seed: number; pins: Pins } | null; host: string }) {
  const [step, setStep] = useState(1);
  const [trade, setTrade] = useState<TradeKey | null>(null);
  const [name, setName] = useState("");
  const [nameHi, setNameHi] = useState("");
  const [handle, setHandle] = useState("");
  const [handleTouched, setHandleTouched] = useState(false);
  const [avail, setAvail] = useState<{ ok: boolean; why: string } | null>(null);
  const [whatsapp, setWhatsapp] = useState("");
  const [upi, setUpi] = useState("");
  const [city, setCity] = useState("");
  const [preset, setPreset] = useState<"day" | "evening" | "appointment">("day");
  const [rules, setRules] = useState<Rule[]>(HOURS_PRESETS.day.rules);
  const [tz, setTz] = useState("Asia/Kolkata");
  const [seeds, setSeeds] = useState<number[]>(() => (remix ? [remix.seed, remix.seed + 1, remix.seed + 2] : [1, 2, 3]));
  const [pick, setPick] = useState(0);
  const [lt, setLt] = useState("");
  const [links, setLinks] = useState<{ label: string; url: string }[]>([]);
  const [ltMsg, setLtMsg] = useState("");
  const [acct, setAcct] = useState({ email: "", password: "", mode: "signup" as "signup" | "login" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const t0 = useRef(Date.now());

  useEffect(() => {
    try {
      setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata");
    } catch {}
    if (!remix) setSeeds([newSeed(), newSeed(), newSeed()]);
  }, [remix]);

  useEffect(() => {
    if (!handleTouched) setHandle(slug(name));
  }, [name, handleTouched]);

  useEffect(() => {
    if (handle.length < 3) {
      setAvail(null);
      return;
    }
    const id = window.setTimeout(async () => {
      const r = await fetch(`/api/handle-available?h=${encodeURIComponent(handle)}`).catch(() => null);
      if (r?.ok) setAvail(await r.json());
    }, 300);
    return () => window.clearTimeout(id);
  }, [handle]);

  const pins = remix?.pins ?? {};
  const seed = seeds[pick];
  const d = useMemo(() => dna(seed, pins), [seed, pins]);
  const shownName = name || "Your shop";

  const next = () => {
    setErr("");
    if (step === 1 && !trade) return setErr("Choose the kind of business you run.");
    if (step === 2) {
      if (name.trim().length < 2) return setErr("Please enter your business name.");
      if (!avail?.ok) return setErr(avail?.why || "Please wait while we check the address.");
      if (upi && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upi)) return setErr("A UPI ID looks like name@okbank.");
    }
    setStep((s) => Math.min(4, s + 1));
  };

  async function importLinks() {
    setLtMsg("Getting your links…");
    const r = await fetch("/api/studio/linktree", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: lt }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok) {
      setLinks(j.links);
      setLtMsg(`${j.links.length} ${j.links.length === 1 ? "link" : "links"} found. They will show on your Links page.`);
    } else setLtMsg(j.error ?? "Could not get the links. Please check the address.");
  }

  async function finish() {
    setErr("");
    if (!loggedIn && (!acct.email || acct.password.length < 8)) return setErr("Enter your email and a password of at least 8 characters.");
    setBusy(true);
    const r = await fetch("/api/studio/new", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        trade,
        name: name.trim(),
        nameHi: nameHi.trim() || undefined,
        handle,
        tz,
        hours: preset === "appointment" ? [] : rules,
        whatsapp,
        upi,
        city,
        seed,
        pins: remix?.pins,
        links,
        remix: remix?.handle ?? null,
        account: loggedIn ? undefined : acct,
      }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) return setErr(j.error ?? "No internet connection. Please try again.");
    try {
      sessionStorage.setItem("galli-onboard-ms", String(Date.now() - t0.current));
    } catch {}
    location.href = `/studio/${j.laneId}/edit?new=1`;
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_420px]" style={triadVars(d.palette) as React.CSSProperties}>
      <KitDefs awning={d.awning} />
      <section className="min-w-0">
        <ol className="flex flex-wrap gap-x-3 gap-y-1 text-sm" aria-label={`Step ${step} of 4`}>
          {["Business", "Name", "Hours", "Design"].map((s, i) => (
            <li key={s} className="flex items-center gap-1.5" aria-current={step === i + 1 ? "step" : undefined}>
              <span className="grid size-7 place-items-center rounded-full border-2 border-[var(--soot)] font-semibold" style={{ background: step > i ? "var(--soot)" : "transparent", color: step > i ? "var(--chalk)" : "var(--soot)" }} aria-hidden="true">
                {i + 1}
              </span>
              <span className={step === i + 1 ? "font-semibold" : ""}>{s}</span>
            </li>
          ))}
        </ol>
        {remix && <p className="mt-3 rounded bg-[var(--haldi)] px-2 py-1 text-sm text-[#1e1b18]">You are copying the layout of {remix.name}: its pages and drawing. Their text, photos and prices are not copied.</p>}

        <div key={step} className="mt-5" style={{ animation: "plane-land 330ms var(--spring-ui) both" }}>
          {step === 1 && (
            <fieldset>
              <legend>
                <h1 className="mast t-mast">What kind of business do you run?</h1>
              </legend>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(Object.values(TRADES) as (typeof TRADES)[TradeKey][]).map((tr, i) => (
                  <button
                    key={tr.key}
                    type="button"
                    aria-pressed={trade === tr.key}
                    onClick={() => setTrade(tr.key)}
                    className="relative min-h-20 rounded-md border-2 border-[#1e1b18] p-3 text-left transition-transform active:scale-[.98]"
                    style={{ background: trade === tr.key ? "#1e1b18" : "var(--paper)", color: trade === tr.key ? "#fff4e0" : "#1e1b18", boxShadow: "var(--shadow-paper-sm)" }}
                  >
                    <span className="block font-semibold leading-tight">{tr.label}</span>
                    <span lang="hi" className="deva mt-1 block text-sm">
                      {tr.hi}
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {step === 2 && (
            <div className="grid max-w-xl gap-3">
              <h1 className="mast t-mast">Name and address</h1>
              <label className="lbl" htmlFor="pk-name">
                Your business name
              </label>
              <input id="pk-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
              <label className="lbl" htmlFor="pk-hi">
                Name in Hindi (optional)
              </label>
              <input id="pk-hi" lang="hi" className="input deva" value={nameHi} onChange={(e) => setNameHi(e.target.value)} maxLength={60} placeholder="For example: मीठी रसोई" />
              <label className="lbl" htmlFor="pk-handle">
                Website address
              </label>
              <div className="flex min-w-0 items-center gap-1">
                <span className="shrink-0 text-sm text-[var(--muted)]">{host}/w/</span>
                <input
                  id="pk-handle"
                  className="input"
                  value={handle}
                  onChange={(e) => {
                    setHandleTouched(true);
                    setHandle(slug(e.target.value));
                  }}
                  maxLength={30}
                  aria-describedby="pk-handle-msg"
                />
              </div>
              <p id="pk-handle-msg" className="text-sm" aria-live="polite" style={{ color: avail ? (avail.ok ? "var(--peacock)" : "var(--sindoor)") : "var(--muted)" }}>
                {handle.length < 3 ? "At least 3 letters" : avail === null ? "Checking…" : avail.ok ? "Available" : avail.why}
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-sm">
                  <span className="block font-semibold">WhatsApp number</span>
                  <input className="input" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} inputMode="tel" autoComplete="tel" />
                </label>
                <label className="text-sm">
                  <span className="block font-semibold">UPI ID</span>
                  <input className="input" value={upi} onChange={(e) => setUpi(e.target.value.trim())} placeholder="name@okbank" />
                </label>
                <label className="text-sm">
                  <span className="block font-semibold">City</span>
                  <input className="input" value={city} onChange={(e) => setCity(e.target.value)} maxLength={60} />
                </label>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="max-w-2xl">
              <h1 className="mast t-mast">When are you open?</h1>
              <div className="mt-3 flex flex-wrap gap-2">
                {(["day", "evening", "appointment"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="btn"
                    aria-pressed={preset === p}
                    onClick={() => {
                      setPreset(p);
                      setRules(HOURS_PRESETS[p].rules);
                    }}
                  >
                    {HOURS_PRESETS[p].label}
                  </button>
                ))}
              </div>
              {preset !== "appointment" && (
                <table className="mt-4 w-full max-w-md">
                  <tbody>
                    {[1, 2, 3, 4, 5, 6, 0].map((w) => {
                      const r = rules.find((x) => x.weekday === w);
                      return (
                        <tr key={w} className="border-b border-dashed border-[var(--line)]">
                          <td className="py-1">
                            <label className="flex min-h-11 items-center gap-2">
                              <input
                                type="checkbox"
                                className="size-5"
                                checked={!!r}
                                onChange={(e) => setRules(e.target.checked ? [...rules, { weekday: w, opens: "10:00", closes: "19:00" }] : rules.filter((x) => x.weekday !== w))}
                              />
                              <span className="font-semibold">{WEEKDAYS_SHORT[w]}</span>
                            </label>
                          </td>
                          <td>{r && <input aria-label={`${WEEKDAYS_SHORT[w]} opens`} type="time" className="input" value={r.opens} onChange={(e) => setRules(rules.map((x) => (x.weekday === w ? { ...x, opens: e.target.value } : x)))} />}</td>
                          <td>{r && <input aria-label={`${WEEKDAYS_SHORT[w]} closes`} type="time" className="input" value={r.closes} onChange={(e) => setRules(rules.map((x) => (x.weekday === w ? { ...x, closes: e.target.value } : x)))} />}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              <label className="mt-4 block text-sm">
                <span className="block font-semibold">Time zone</span>
                <select className="input max-w-xs" value={tz} onChange={(e) => setTz(e.target.value)}>
                  {[...new Set([tz, ...TZS])].map((z) => (
                    <option key={z}>{z}</option>
                  ))}
                </select>
              </label>
              <details className="mt-5 rounded-md border-2 border-dashed border-[var(--line)] p-3">
                <summary className="cursor-pointer font-semibold">Add your links from Linktree (optional)</summary>
                <div className="mt-2 flex flex-wrap gap-2">
                  <input className="input max-w-sm" aria-label="Your Linktree address" placeholder="https://linktr.ee/…" value={lt} onChange={(e) => setLt(e.target.value)} />
                  <button type="button" className="btn" onClick={importLinks} disabled={!lt.startsWith("https://")}>
                    Add links
                  </button>
                </div>
                {ltMsg && <p className="mt-1 text-sm">{ltMsg}</p>}
                <ul className="mt-1 text-sm">
                  {links.map((l) => (
                    <li key={l.url} className="truncate">
                      {l.label}
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}

          {step === 4 && (
            <div>
              <h1 className="mast t-mast">Choose a design</h1>
              <p className="text-[var(--muted)]">Three drawings for your website. You can change it later.</p>
              <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-4">
                {seeds.map((s, i) => {
                  const dd = dna(s, pins);
                  return (
                    <button key={s + "-" + i} type="button" aria-pressed={pick === i} onClick={() => setPick(i)} className="rounded-md border-2 border-[var(--soot)] p-1 transition-transform active:scale-[.97]" style={{ ...(triadVars(dd.palette) as React.CSSProperties), outline: pick === i ? "4px solid var(--marigold)" : undefined, outlineOffset: 2 }}>
                      <Facade scene="gate" ctx={{ dna: dd, name: shownName, hi: nameHi || undefined, seed: s }} />
                      <span className="mt-1 block text-sm font-semibold">Design {i + 1}</span>
                    </button>
                  );
                })}
              </div>
              <button type="button" className="btn mt-3" onClick={() => setSeeds([newSeed(), newSeed(), newSeed()])}>
                Show 3 new designs
              </button>
              {!loggedIn && (
                <div className="chit mt-6 max-w-md px-5 pb-5 pt-6 text-[#1e1b18]">
                  <p className="text-xl font-semibold">Save your website to an account</p>
                  <div className="mt-2 flex gap-2">
                    <button type="button" className="btn" aria-pressed={acct.mode === "signup"} onClick={() => setAcct({ ...acct, mode: "signup" })}>
                      New account
                    </button>
                    <button type="button" className="btn" aria-pressed={acct.mode === "login"} onClick={() => setAcct({ ...acct, mode: "login" })}>
                      I have an account
                    </button>
                  </div>
                  <label className="lbl" htmlFor="pk-email">
                    Email
                  </label>
                  <input id="pk-email" type="email" className="field" value={acct.email} onChange={(e) => setAcct({ ...acct, email: e.target.value })} autoComplete="email" />
                  <label className="lbl" htmlFor="pk-pw">
                    Password (at least 8 characters)
                  </label>
                  <input id="pk-pw" type="password" className="field" value={acct.password} onChange={(e) => setAcct({ ...acct, password: e.target.value })} autoComplete={acct.mode === "signup" ? "new-password" : "current-password"} />
                </div>
              )}
            </div>
          )}
        </div>
        {err && (
          <p className="err mt-3 text-base" role="alert">
            {err}
          </p>
        )}
        <div className="mt-6 flex gap-2">
          {step > 1 && (
            <button type="button" className="btn" onClick={() => setStep((s) => s - 1)}>
              Back
            </button>
          )}
          {step < 4 ? (
            <button type="button" className="cta" onClick={next}>
              Next
            </button>
          ) : (
            <button type="button" className="cta" onClick={finish} disabled={busy}>
              {busy ? "Creating your website…" : "Create my website"}
            </button>
          )}
        </div>
      </section>

      {/* the lane builds itself behind the steps */}
      <aside className="lg:sticky lg:top-6 lg:self-start" aria-label="Preview">
        <div className="mx-auto max-w-[220px] lg:max-w-none" aria-hidden="true">
          <Facade scene="gate" ctx={{ dna: d, name: shownName, hi: nameHi || undefined, seed }} />
        </div>
        <p className="mt-2 break-all text-center text-sm text-[var(--muted)]">
          {handle ? `${host}/w/${handle}` : "Your website address shows here"}
          {trade ? ` · ${TRADES[trade].scenes.length + 1} pages` : ""}
        </p>
      </aside>
    </div>
  );
}
