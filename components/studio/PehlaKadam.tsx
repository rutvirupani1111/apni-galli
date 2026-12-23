"use client";
// Onboarding ("Pehla Kadam" in the code): four short steps, and the website's drawing builds itself as you answer.
import { useEffect, useMemo, useRef, useState } from "react";
import { Facade } from "@/components/art/facades";
import { KitDefs } from "@/components/art/kit";
import { dna, newSeed, VARIANT_COUNT, type Pins } from "@/lib/dna";
import { triadVars } from "@/lib/palette";
import { TRADES, HOURS_PRESETS, type TradeKey } from "@/lib/trades";
import { WEEKDAYS_SHORT } from "@/lib/time";

type Rule = { weekday: number; opens: string; closes: string };
/** A web address from a name, made of whole words: it is never cut in the middle of a word. */
const slug = (s: string) => {
  const full = s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (full.length <= 30) return full;
  const cut = full.slice(0, 31);
  const end = cut.lastIndexOf("-");
  return (end >= 3 ? cut.slice(0, end) : full.slice(0, 30)).replace(/-$/, "");
};

const GATE_FRONTS = VARIANT_COUNT.gate;

// time zones in words; India is the default and needs no picker
const TZS: [string, string][] = [
  ["Asia/Kolkata", "India (IST)"],
  ["Asia/Dubai", "Dubai"],
  ["Asia/Singapore", "Singapore"],
  ["Europe/London", "London"],
  ["America/New_York", "New York"],
  ["America/Los_Angeles", "Los Angeles"],
  ["Australia/Sydney", "Sydney"],
];
const INDIA = /^Asia\/(Kolkata|Calcutta)$/;
/** Half-hour times from 5 am to 11:30 pm, as "HH:MM" values with "10:30 am" labels. */
const TIMES = Array.from({ length: 38 }, (_, i) => {
  const m = 300 + i * 30;
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return [`${String(h24).padStart(2, "0")}:${String(mm).padStart(2, "0")}`, `${h}:${String(mm).padStart(2, "0")} ${h24 < 12 ? "am" : "pm"}`] as const;
});
/** Three seeds whose drawings differ in both colours and building, so the three designs never look alike. */
function threeSeeds(): number[] {
  const out: number[] = [];
  const colours = new Set<number>();
  const fronts = new Set<number>();
  for (let i = 0; i < 80 && out.length < 3; i++) {
    const s = newSeed();
    const d = dna(s, {});
    const front = d.variants.gate;
    // each design gets its own colours, and a building not used yet while there are buildings left
    if (i < 76 && (colours.has(d.palette) || (fronts.has(front) && fronts.size < GATE_FRONTS))) continue;
    colours.add(d.palette);
    fronts.add(front);
    out.push(s);
  }
  return out;
}

export function PehlaKadam({ loggedIn, remix, host, emailOn = false }: { loggedIn: boolean; remix: { handle: string; name: string; seed: number; pins: Pins } | null; host: string; emailOn?: boolean }) {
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
  const [tzOpen, setTzOpen] = useState(false);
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
      const here = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      // Asia/Calcutta is the old name of the same zone
      setTz(INDIA.test(here) ? "Asia/Kolkata" : here);
    } catch {}
    if (!remix) setSeeds(threeSeeds());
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

  const STEPS = ["Business", "Name", "Hours", "Design", ...(loggedIn ? [] : ["Account"])];
  const last = STEPS.length;
  const next = () => {
    setErr("");
    if (step === 1 && !trade) return setErr("Choose the kind of business you run.");
    if (step === 2) {
      if (name.trim().length < 2) return setErr("Please enter your business name.");
      if (!avail?.ok) return setErr(avail?.why || "Please wait while we check the address.");
      if (upi && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upi)) return setErr("A UPI ID looks like name@okbank.");
    }
    setStep((s) => Math.min(last, s + 1));
  };
  const pagesCount = trade ? TRADES[trade].scenes.filter((s) => s !== "postbox" || emailOn).length + 1 : 0;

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
        <ol className="grid max-w-xl gap-1 text-sm" style={{ gridTemplateColumns: `repeat(${last}, minmax(0, 1fr))` }} aria-label={`Step ${step} of ${last}`}>
          {STEPS.map((s, i) => (
            <li key={s} className="flex min-w-0 flex-col items-center gap-1 text-center" aria-current={step === i + 1 ? "step" : undefined}>
              <span className="grid size-7 place-items-center rounded-full border-2 border-[var(--soot)] font-semibold" style={{ background: step > i ? "var(--soot)" : "transparent", color: step > i ? "var(--chalk)" : "var(--soot)" }} aria-hidden="true">
                {i + 1}
              </span>
              <span className={`max-w-full truncate ${step === i + 1 ? "font-semibold" : ""}`}>{s}</span>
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
              <h1 className="mast t-mast">Name and website address</h1>
              <label className="lbl" htmlFor="pk-name">
                Your business name
              </label>
              <input
                id="pk-name"
                className="input"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (err) setErr("");
                }}
                maxLength={60}
                autoFocus
                aria-describedby="pk-name-help"
              />
              <p id="pk-name-help" className="-mt-2 text-sm text-[var(--muted)]">
                {name.length >= 50 ? `${name.length} of 60 letters` : "Up to 60 letters"}
              </p>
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
                  <span className="block font-semibold">
                    WhatsApp number <span className="font-normal">(optional)</span>
                  </span>
                  <input className="input" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} inputMode="tel" autoComplete="tel" />
                </label>
                <label className="text-sm">
                  <span className="block font-semibold">
                    UPI ID <span className="font-normal">(optional)</span>
                  </span>
                  <input
                    className="input"
                    value={upi}
                    onChange={(e) => {
                      setUpi(e.target.value.trim());
                      if (err) setErr("");
                    }}
                    placeholder="name@okbank"
                  />
                </label>
                <label className="text-sm">
                  <span className="block font-semibold">
                    City <span className="font-normal">(optional)</span>
                  </span>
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
                                className="size-5 accent-[#1e1b18]"
                                checked={!!r}
                                onChange={(e) => setRules(e.target.checked ? [...rules, { weekday: w, opens: "10:00", closes: "19:00" }] : rules.filter((x) => x.weekday !== w))}
                              />
                              <span className="font-semibold">{WEEKDAYS_SHORT[w]}</span>
                            </label>
                          </td>
                          <td className="pr-1">{r && <TimeSelect label={`${WEEKDAYS_SHORT[w]} opens`} value={r.opens} onChange={(v) => setRules(rules.map((x) => (x.weekday === w ? { ...x, opens: v } : x)))} />}</td>
                          <td>{r && <TimeSelect label={`${WEEKDAYS_SHORT[w]} closes`} value={r.closes} onChange={(v) => setRules(rules.map((x) => (x.weekday === w ? { ...x, closes: v } : x)))} />}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {INDIA.test(tz) && !tzOpen ? (
                <p className="mt-4 text-sm">
                  Times are in India time (IST).{" "}
                  <button type="button" className="tap underline" onClick={() => setTzOpen(true)}>
                    Not in India?
                  </button>
                </p>
              ) : (
                <label className="mt-4 block text-sm">
                  <span className="block font-semibold">Time zone</span>
                  <select className="input max-w-xs" value={tz} onChange={(e) => setTz(e.target.value)}>
                    {!TZS.some(([z]) => z === tz) && <option value={tz}>{tz.split("/").pop()?.replace(/_/g, " ")}</option>}
                    {TZS.map(([z, label]) => (
                      <option key={z} value={z}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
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
              <button type="button" className="btn mt-3" onClick={() => setSeeds(threeSeeds())}>
                Show 3 new designs
              </button>
            </div>
          )}

          {step === 5 && !loggedIn && (
            <div>
              <h1 className="mast t-mast">Save your website</h1>
              <p className="text-[var(--muted)]">Your website is kept in an account, so you can change it and read your inbox.</p>
              <div className="chit mt-6 max-w-md px-5 pb-5 pt-6 text-[#1e1b18]">
                  <p className="text-xl font-semibold">Your account</p>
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
          {step < last ? (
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
        <p className="mt-2 text-center text-sm text-[var(--muted)]">
          {/* only the address may break anywhere; "5 pages" stays in one piece */}
          <span className="[overflow-wrap:anywhere]">{handle ? `${host}/w/${handle}` : "Your website address shows here"}</span>
          {trade ? <span className="whitespace-nowrap"> · {pagesCount} pages</span> : ""}
        </p>
      </aside>
    </div>
  );
}

/** A time picker in am and pm, in half hours. */
function TimeSelect({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const known = TIMES.some(([v]) => v === value);
  return (
    <select aria-label={label} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {!known && <option value={value}>{value}</option>}
      {TIMES.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}
