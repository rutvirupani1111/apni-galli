"use client";
// The way back in without email: a one-time code the owner keeps somewhere safe. It is shown once, here.
import { useState } from "react";

export function RecoveryCode({ has }: { has: boolean }) {
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [made, setMade] = useState(has);
  async function make() {
    if (made && !window.confirm("Make a new code? The old one stops working.")) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/account/recovery", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.code) throw new Error(j.error);
      setCode(j.code);
      setMade(true);
    } catch (e) {
      setErr((e as Error).message || "Could not make a code. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      {code ? (
        <div className="rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] p-4 text-[#1e1b18]" role="status">
          <p className="font-semibold">Your recovery code</p>
          <p className="mt-2 select-all break-all font-mono text-2xl tracking-wider">{code}</p>
          <p className="mt-2 text-sm">Write it down or keep it somewhere safe. It is shown only now, and it works once.</p>
        </div>
      ) : (
        <p>{made ? "You have a recovery code. Making a new one stops the old one working." : "You have no recovery code yet. Without one, a forgotten password cannot be reset."}</p>
      )}
      <button type="button" className={made ? "btn mt-3" : "cta mt-3"} onClick={make} disabled={busy}>
        {busy ? "Making a code…" : made ? "Make a new recovery code" : "Make a recovery code"}
      </button>
      {err && (
        <p className="err mt-2" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}
