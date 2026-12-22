"use client";
import { useEffect, useState } from "react";

/** "meethi-rasoi" from a pasted link (https://.../w/meethi-rasoi/menu) or from the name typed on its own. */
function handleFrom(v: string) {
  const s = v.trim();
  const m = s.match(/\/w\/([a-z0-9-]+)/i);
  return (m ? m[1] : s.replace(/^\/+|\/+$/g, "")).toLowerCase();
}

export default function Report() {
  const [lane, setLane] = useState("");
  useEffect(() => setLane(new URLSearchParams(location.search).get("lane") ?? ""), []);
  const [state, setState] = useState<"idle" | "busy" | "done" | "err">("idle");
  const [msg, setMsg] = useState("");
  const back = lane && /^[a-z0-9-]+$/i.test(lane) ? `/w/${lane}` : "/";
  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <a href={back} className="tap inline-flex items-center font-semibold underline underline-offset-4">
        Back
      </a>
      <h1 className="mast t-mast mt-4">Report a website</h1>
      <p className="mt-2 text-[var(--muted)]">Tell us about a website on Apni Galli that pretends to be someone else, tries to cheat people or is abusive.</p>
      {state === "done" ? (
        <p className="mt-4" role="status">
          Thank you. A person reads every report. Websites that pretend to be someone else or try to cheat people are taken down.
        </p>
      ) : (
        <form
          className="mt-6 grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            setState("busy");
            const r = await fetch("/api/report", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ lane: handleFrom(String(f.get("lane") ?? "")), reason: f.get("reason"), detail: f.get("detail") || undefined, website: f.get("website") || "" }),
            }).catch(() => null);
            if (r?.ok) setState("done");
            else {
              setState("err");
              setMsg(r ? ((await r.json().catch(() => ({})))?.error ?? "Something went wrong. Please try again.") : "No internet connection. Please try again.");
            }
          }}
        >
          <div>
            <label htmlFor="rp-lane" className="lbl">
              Link to the website
            </label>
            <input id="rp-lane" name="lane" value={lane} onChange={(e) => setLane(e.target.value)} required className="field" inputMode="url" autoComplete="off" placeholder="apni-galli.vercel.app/w/shop-name" />
          </div>
          <div>
            <label htmlFor="rp-reason" className="lbl">
              What is wrong?
            </label>
            <select id="rp-reason" name="reason" className="field">
              <option value="impersonation">Pretending to be someone else</option>
              <option value="scam">Scam or fake payment</option>
              <option value="abuse">Abusive content</option>
              <option value="other">Something else</option>
            </select>
          </div>
          <div>
            <label htmlFor="rp-detail" className="lbl">
              Details <span className="font-normal text-[var(--muted)]">(optional)</span>
            </label>
            <textarea id="rp-detail" name="detail" className="field" rows={4} maxLength={1000} />
          </div>
          <input name="website" tabIndex={-1} autoComplete="off" className="absolute -left-[9999px]" aria-hidden="true" />
          {state === "err" && (
            <p className="err" role="alert">
              {msg}
            </p>
          )}
          <button className="cta justify-self-start" disabled={state === "busy"}>
            {state === "busy" ? "Sending..." : "Send report"}
          </button>
        </form>
      )}
    </main>
  );
}
