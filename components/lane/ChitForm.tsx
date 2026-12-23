"use client";
// The question form. Validation is inline on blur, never on the first keypress.
// Success is shown only after the server says 201; on a network failure the message waits on the phone
// (localStorage) and retries with backoff and the same idempotency key.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChitField } from "@/lib/doc";
import { isEmailAddress, isPhone, isValidContact, CONTACT_ERROR } from "@/lib/contact";
import { idemKey, reveal } from "./client";

type Pending = { handle: string; scene: string; fields: Record<string, string | number>; idem: string; at: number };
const KEY = "galli-pending-chits";
const MAX_FILE = 1048576;

function readPending(): Pending[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}
function writePending(p: Pending[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {}
}

async function send(p: Pending, file?: File | null) {
  const fd = new FormData();
  fd.set("scene", p.scene);
  fd.set("idem", p.idem);
  fd.set("fields", JSON.stringify(p.fields));
  if (file) fd.set("file", file);
  return fetch(`/api/w/${p.handle}/enquiry`, { method: "POST", body: fd });
}

/**
 * A phone photo (often 2 to 5 MB) is made smaller here, in the browser, before it is sent: the longest side to
 * 1600 px as a JPEG, so it fits under the 1 MB limit. Returns the file unchanged if it is already small enough or
 * is not a photo (a PDF), and null if the browser cannot read it.
 */
async function shrink(f: File): Promise<File | null> {
  if (f.size <= MAX_FILE || !/^image\/(jpeg|png|webp)$/.test(f.type)) return f;
  try {
    const img = await createImageBitmap(f);
    for (const [side, q] of [
      [1600, 0.8],
      [1280, 0.72],
      [1024, 0.65],
    ] as const) {
      const k = Math.min(1, side / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((done) => c.toBlob(done, "image/jpeg", q));
      if (blob && blob.size <= MAX_FILE) return new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
    }
    return null;
  } catch {
    return null;
  }
}

/** The error for an empty required field, said in the field's own words. */
function missing(f: ChitField): string {
  if (f.type === "date") return `Choose the ${f.label.toLowerCase()}.`;
  if (f.type === "chips") return "Choose one of the options.";
  if (f.label.trim().endsWith("?")) return "Please answer this question.";
  return `Enter the ${f.label.toLowerCase()}.`;
}

/** Today and two years ahead as YYYY-MM-DD in the visitor's own calendar, for the date input's limits. */
function dateLimits() {
  const d = new Date();
  const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  const max = new Date(d.getFullYear() + 2, d.getMonth(), d.getDate());
  return { min: iso(d), max: iso(max) };
}

export function ChitForm({ handle, scene, fields, prefill, allowFile, title, compact, about, demo }: { handle: string; scene: string; fields: ChitField[]; prefill?: Record<string, string>; allowFile?: boolean; title?: string; compact?: boolean; about?: string; demo?: boolean }) {
  const [vals, setVals] = useState<Record<string, string | number>>(() => ({ ...(prefill ?? {}) }));
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [serverErr, setServerErr] = useState<{ field?: string; msg: string } | null>(null);
  const [phase, setPhase] = useState<"form" | "sending" | "sent" | "waiting">("form");
  const [token, setToken] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileMsg, setFileMsg] = useState("");
  const [shrinking, setShrinking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [limits, setLimits] = useState<{ min: string; max: string } | null>(null);
  const idem = useRef(idemKey());
  const hp = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => setLimits(dateLimits()), []);

  const sent = (tok: string) => {
    setToken(tok);
    setPhase("sent");
  };
  // the success box is far shorter than the form: the page may have closed up above it
  useLayoutEffect(() => {
    if (phase === "sent") reveal(boxRef.current, true);
  }, [phase]);

  // retry anything left on the phone from an earlier failed send
  useEffect(() => {
    let delay = 2000;
    let timer: number | undefined;
    const flush = async () => {
      const list = readPending().filter((p) => p.handle === handle);
      if (!list.length) return;
      for (const p of list) {
        try {
          const r = await send(p);
          if (r.status === 201 || r.status === 200) {
            const j = await r.json();
            writePending(readPending().filter((x) => x.idem !== p.idem));
            if (p.idem === idem.current) sent(j.token);
          } else if (r.status >= 400 && r.status < 500 && r.status !== 429) {
            writePending(readPending().filter((x) => x.idem !== p.idem));
          }
        } catch {
          delay = Math.min(60000, delay * 2);
          timer = window.setTimeout(flush, delay);
          return;
        }
      }
    };
    flush();
    const on = () => flush();
    window.addEventListener("online", on);
    return () => {
      window.removeEventListener("online", on);
      if (timer) window.clearTimeout(timer);
    };
  }, [handle]);

  const errOf = (f: ChitField): string | null => {
    const v = vals[f.key];
    const s = v === undefined ? "" : String(v).trim();
    if (f.required && !s) return f.key === "name" ? "Please enter your name." : f.key === "contact" ? CONTACT_ERROR : missing(f);
    if (s && f.key === "name" && s.length < 2) return "Please enter your name.";
    if (s && f.key === "contact" && !isValidContact(s)) return CONTACT_ERROR;
    if (s && f.type === "email" && !isEmailAddress(s)) return "Please enter a valid email address.";
    if (s && f.type === "phone" && !isPhone(s)) return "Please enter a phone number with 10 digits.";
    if (s && f.type === "date" && limits && (s < limits.min || s > limits.max)) return "Please choose a date from today up to 2 years ahead.";
    if (serverErr?.field === f.key) return serverErr.msg;
    return null;
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const all: Record<string, boolean> = {};
    fields.forEach((f) => (all[f.key] = true));
    setTouched(all);
    if (fields.some((f) => errOf(f))) return;
    if (shrinking) return;
    if (hp.current?.value) return; // honeypot: a bot filled the hidden field
    setServerErr(null);
    setPhase("sending");
    const p: Pending = { handle, scene, fields: about ? { ...vals, about } : vals, idem: idem.current, at: Date.now() };
    try {
      const r = await send(p, file);
      const j = await r.json().catch(() => ({}));
      if (r.status === 201 || r.status === 200) {
        sent(j.token);
        return;
      }
      setPhase("form");
      setServerErr({ field: j.field, msg: j.error ?? "Your message was not sent. Please try again." });
    } catch {
      writePending([...readPending().filter((x) => x.idem !== p.idem), p]);
      setPhase("waiting");
    }
  }

  if (phase === "sent") {
    return (
      <div ref={boxRef} className="max-w-lg rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] p-5 text-[#1e1b18]" role="status" aria-live="polite" style={{ boxShadow: "var(--shadow-paper)", animation: "plane-land 330ms var(--spring-ui) both" }}>
        <p className="text-2xl font-semibold">Message sent</p>
        <p className="mt-1">Your message has its own page. It shows when the shop has read it, and the reply appears there.</p>
        {demo && <p className="mt-2 text-sm">This is a demo. Open the demo inbox, open the question and send a reply to answer as the shop.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <a className="cta" href={`/c/${token}`}>
            See your message
          </a>
          {demo && (
            <a className="btn" href="/demo/galla">
              Open the demo inbox
            </a>
          )}
        </div>
      </div>
    );
  }

  const pickFile = async (f: File | null) => {
    setFileMsg("");
    if (!f) return setFile(null);
    setShrinking(true);
    const small = await shrink(f);
    setShrinking(false);
    if (!small) {
      setFile(null);
      setFileMsg("This photo could not be read, so it was not added. Choose another one, or send your message without it.");
    } else if (small.size > MAX_FILE) {
      // a big PDF cannot be made smaller here: it is not added, and the message can still be sent
      setFile(null);
      setFileMsg("This file is bigger than 1 MB, so it was not added. Choose a smaller one, or send your message without it.");
      if (fileRef.current) fileRef.current.value = "";
    } else {
      setFile(small);
    }
  };
  const removeFile = () => {
    setFile(null);
    setFileMsg("");
    if (fileRef.current) fileRef.current.value = "";
  };
  return (
    <form onSubmit={submit} noValidate className={`ask-form rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] px-4 pb-4 pt-3 text-[#1e1b18] sm:px-5 ${compact ? "" : "max-w-lg"}`} style={{ boxShadow: "var(--shadow-paper)" }} aria-label={title ?? "Ask a question"}>
      {title && <h2 className="text-xl font-semibold text-[#1e1b18]">{title}</h2>}
      {about && <p className="text-sm font-semibold text-[#4a4038]">About: {about}</p>}
      {fields.map((f) => {
        const err = touched[f.key] ? errOf(f) : null;
        const id = `chit-${scene}-${f.key}`;
        const errId = `${id}-err`;
        const label = (
          <>
            {f.label}
            {f.required ? <span aria-hidden="true"> *</span> : <span className="font-normal"> (optional)</span>}
          </>
        );
        if (f.type === "chips")
          return (
            <fieldset key={f.key} className="m-0 mt-[0.85rem] min-w-0 border-0 p-0">
              {/* a legend's own top margin is ignored inside a fieldset, so the gap sits on the fieldset */}
              <legend className="lbl !mt-0">{label}</legend>
              <div className="mt-1 flex flex-wrap gap-2" aria-describedby={err ? errId : undefined}>
                {f.options?.map((o) => (
                  <label key={o} className="chip">
                    <input type="radio" name={`${scene}-${f.key}`} className="sr-only" value={o} checked={vals[f.key] === o} onChange={() => setVals({ ...vals, [f.key]: o })} />
                    <span>{o}</span>
                  </label>
                ))}
              </div>
              {err && (
                <p id={errId} className="err mt-1">
                  {err}
                </p>
              )}
            </fieldset>
          );
        return (
          <div key={f.key}>
            <label htmlFor={id} className="lbl">
              {label}
            </label>
            {f.type === "long" ? (
              <textarea id={id} rows={3} className="field resize-y" value={String(vals[f.key] ?? "")} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} onBlur={() => setTouched({ ...touched, [f.key]: true })} aria-invalid={!!err} aria-describedby={err ? errId : undefined} maxLength={2000} />
            ) : f.type === "count" ? (
              <div className="mt-1 flex items-center gap-2">
                <button type="button" className="btn" aria-label={`Fewer: ${f.label}`} onClick={() => setVals({ ...vals, [f.key]: Math.max(0, Number(vals[f.key] || 0) - 1) })}>
                  −
                </button>
                <input
                  id={id}
                  inputMode="numeric"
                  className="field text-center tabular-nums"
                  style={{ width: "5.5rem", flex: "0 0 auto" }}
                  value={vals[f.key] === undefined || vals[f.key] === "" ? "" : String(vals[f.key])}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "").slice(0, 3);
                    setVals({ ...vals, [f.key]: digits === "" ? "" : Number(digits) });
                  }}
                  aria-invalid={!!err}
                  aria-describedby={err ? errId : undefined}
                />
                <button type="button" className="btn" aria-label={`More: ${f.label}`} onClick={() => setVals({ ...vals, [f.key]: Math.min(999, Number(vals[f.key] || 0) + 1) })}>
                  +
                </button>
              </div>
            ) : (
              <input
                id={id}
                type={f.type === "date" ? "date" : f.type === "email" ? "email" : f.type === "phone" ? "tel" : "text"}
                inputMode={f.type === "phone" ? "tel" : f.type === "email" ? "email" : undefined}
                className="field"
                value={String(vals[f.key] ?? "")}
                onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}
                onBlur={() => setTouched({ ...touched, [f.key]: true })}
                aria-invalid={!!err}
                aria-describedby={err ? errId : undefined}
                required={f.required}
                minLength={f.key === "name" ? 2 : undefined}
                min={f.type === "date" ? limits?.min : undefined}
                max={f.type === "date" ? limits?.max : undefined}
                autoComplete={f.key === "name" ? "name" : "off"}
                maxLength={200}
              />
            )}
            {err && (
              <p id={errId} className="err mt-1">
                {err}
              </p>
            )}
          </div>
        );
      })}
      {allowFile && (
        <div>
          <p className="lbl">
            Add a photo <span className="font-normal">(optional)</span>
          </p>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
            <label htmlFor={`chit-${scene}-file`} className="btn file-btn cursor-pointer" style={{ background: "transparent", color: "#1e1b18", borderColor: "#1e1b18" }}>
              {file ? "Change photo" : "Choose photo"}
            </label>
            <input ref={fileRef} id={`chit-${scene}-file`} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
            {file && (
              <button type="button" className="btn" onClick={removeFile}>
                Remove photo
              </button>
            )}
            <span className="min-w-0 basis-full truncate text-sm text-[#4a4038] sm:basis-auto">{shrinking ? "Preparing the photo…" : file ? file.name : "No photo chosen"}</span>
          </div>
          {fileMsg && (
            <p className="err" role="alert">
              {fileMsg}
            </p>
          )}
        </div>
      )}
      <input ref={hp} type="text" name="website" tabIndex={-1} autoComplete="off" className="absolute -left-[9999px] h-px w-px opacity-0" aria-hidden="true" />
      {serverErr && !fields.some((f) => f.key === serverErr.field) && <p className="err mt-2">{serverErr.msg}</p>}
      {phase === "waiting" && (
        <p className="mt-3 flex items-center gap-2 text-sm text-[#1e1b18]" role="status">
          <span className="inline-block size-3 rounded-full bg-[var(--haldi)] ring-2 ring-[#1e1b18]" aria-hidden="true" />
          Saved on this phone. It will be sent when you are back online.
        </p>
      )}
      <button type="submit" className="cta mt-4 w-full sm:w-auto" disabled={phase === "sending" || phase === "waiting" || shrinking}>
        {phase === "sending" ? "Sending…" : "Send"}
      </button>
    </form>
  );
}
