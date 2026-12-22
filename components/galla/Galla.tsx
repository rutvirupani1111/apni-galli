"use client";
// The inbox (the owner's front desk, "Galla" in the code). One merged inbox; every action applies on screen at once, goes into an
// IndexedDB outbox with an op id, shows a 5-second undo, and flushes to the server in a batch when the undo
// window closes. The server applies each op id once. The Hisaab counts come from the same query as the list.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { EmptyDesk } from "./EmptyDesk";
import { RowsSkeleton } from "./Skeleton";
import { fmtDate, tzLabel } from "@/lib/time";
import { UNPAID_HOURS } from "@/lib/orderrules";

type Item = { type: "chit" | "booking" | "subscriber"; id: string; lane_id: string; status: string; at: string; updated_at: string; data: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
type Hisaab = { bookings_today: number; unanswered: number; to_prepare: number; paid_today: number; to_confirm: number; needs_you: number };

// Each Hisaab number opens exactly the rows it counts: the server filters the list with the same predicate.
const TILES: { label: string; key: keyof Hisaab; view: string }[] = [
  { label: "Today's bookings", key: "bookings_today", view: "bk_today" },
  { label: "Unanswered questions", key: "unanswered", view: "unanswered" },
  { label: "Orders to make", key: "to_prepare", view: "prepare" },
  { label: "Paid today", key: "paid_today", view: "paid_today" },
];
const VIEW_LABEL: Record<string, string> = { bk_today: "Today's bookings", unanswered: "Unanswered questions", prepare: "Orders to make", paid_today: "Paid today", needs_you: "Waiting for you", to_confirm: "To confirm" };
// a row that an action closes leaves the open views at once (undo brings it back)
const CLOSED = new Set(["archived", "done", "declined", "cancelled", "unsubscribed"]);
type Op = { op_id: string; kind: string; type: Item["type"]; id: string; payload?: Record<string, string>; prev: string; at: number; label: string };

const rs = (p: number) => "₹" + (p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
/** "12 Dec, 5:30 pm" in the shop's zone, with the zone named when this device is somewhere else. */
function when(iso: string, tz: string) {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short" }).format(d);
  const t = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d).replace(" AM", " am").replace(" PM", " pm");
  let here = tz;
  try {
    here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {}
  const same = here === tz || (/^Asia\/(Kolkata|Calcutta)$/.test(here) && /^Asia\/(Kolkata|Calcutta)$/.test(tz));
  return `${day}, ${t}${same ? "" : ` ${tzLabel(tz)}`}`;
}
const newId = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now()).replace(/-/g, "");

/* --- tiny IndexedDB outbox (falls back to memory) --- */
const DB = "galli-galla";
function idb(): Promise<IDBDatabase | null> {
  return new Promise((res) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore("outbox", { keyPath: "op_id" });
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch {
      res(null);
    }
  });
}
async function obPut(op: Op & { desk: string }) {
  const d = await idb();
  d?.transaction("outbox", "readwrite").objectStore("outbox").put(op);
}
async function obDel(id: string) {
  const d = await idb();
  d?.transaction("outbox", "readwrite").objectStore("outbox").delete(id);
}
async function obAll(desk: string): Promise<Op[]> {
  const d = await idb();
  if (!d) return [];
  return new Promise((res) => {
    const r = d.transaction("outbox").objectStore("outbox").getAll();
    r.onsuccess = () => res((r.result as (Op & { desk: string })[]).filter((o) => o.desk === desk));
    r.onerror = () => res([]);
  });
}

/** An order that is neither confirmed nor paid: it expires, and closing it releases its stock. */
function isOpenOrder(it: Item) {
  return it.type === "chit" && it.data.kind === "order" && ["new", "read", "replied"].includes(it.status) && !it.data.paid_at;
}

/** "Expires in 1 h 40 min": how long an open order has before it is cancelled and its stock goes back. */
function expiresIn(it: Item, demo: boolean): string | null {
  if (!isOpenOrder(it)) return null;
  const ms = new Date(it.at).getTime() + (demo ? UNPAID_HOURS.demo : UNPAID_HOURS.real) * 3600000 - Date.now();
  if (!Number.isFinite(ms)) return null;
  if (ms <= 60000) return "Expires in under a minute";
  const min = Math.floor(ms / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `Expires in ${h ? `${h} h` : ""}${h && m ? " " : ""}${m ? `${m} min` : ""}`;
}

function nextStatus(it: Item, kind: string, payload?: Record<string, string>): string {
  if (kind === "read") return it.status === "new" ? "read" : it.status;
  // mirrors lib/galla.ts: a reply moves only an enquiry to replied, never an order
  if (kind === "reply") return it.type === "chit" && it.data.kind === "enquiry" && ["new", "read"].includes(it.status) ? "replied" : it.status;
  if (kind === "confirm") return "confirmed";
  if (kind === "decline") return "declined";
  if (kind === "paid") return "paid";
  if (kind === "done") return "done";
  // closing an order nobody confirmed or paid for declines it, so its stock goes back (lib/galla.ts)
  if ((kind === "archive" || kind === "block") && isOpenOrder(it)) return "declined";
  if (kind === "archive" || kind === "block") return "archived";
  if (kind === "restore") return payload?.status ?? it.status;
  return it.status;
}

const TYPE_LABEL = { chit: "Question", booking: "Booking", subscriber: "Sign-up" };
// form field keys from the starter forms, in the words the owner reads them
const FIELD_NAMES: Record<string, string> = {
  name: "Name", contact: "WhatsApp or email", event_date: "Date", hands: "Hands", venue: "Venue", style: "Style",
  budget: "Budget", deadline: "Deadline", count: "How many", date: "Needed on", kind: "Type of shoot", level: "Level",
  msg: "Message", piece: "Piece", about: "About", note: "Note",
};
const PRESETS = ["We are fully booked that day", "We do not make this", "That address is outside our area"];
/** Status words the owner reads. */
const STATUS_LABEL: Record<string, string> = {
  new: "New", read: "Read", replied: "Replied", pending: "To confirm", confirmed: "Confirmed", paid: "Paid", done: "Done",
  declined: "Declined", archived: "Archived", cancelled: "Cancelled", unsubscribed: "Unsubscribed",
};
function statusWord(it: Item) {
  if (it.type === "subscriber") return it.status === "pending" ? "Not confirmed" : (STATUS_LABEL[it.status] ?? it.status);
  return STATUS_LABEL[it.status] ?? it.status;
}
/** A date-only value ("2026-12-26") or an instant, as "Sat, 26 Dec". */
const day = (d: unknown) => (typeof d === "string" && d ? fmtDate(d.slice(0, 10)) : "");
const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
// the database keeps form fields in its own order; the owner reads them in this one
const FIELD_ORDER = ["name", "contact", "event_date", "date", "deadline", "venue", "piece", "kind", "level", "style", "hands", "count", "budget", "about", "msg", "note"];
function orderedFields(f: Record<string, unknown> | undefined): [string, unknown][] {
  const rank = (k: string) => (FIELD_ORDER.indexOf(k) === -1 ? 99 : FIELD_ORDER.indexOf(k));
  return Object.entries(f ?? {}).sort(([a], [b]) => rank(a) - rank(b));
}

function title(it: Item) {
  const d = it.data;
  if (it.type === "chit") return String(d.fields?.name ?? "Customer");
  if (it.type === "booking") return String(d.name ?? "Customer");
  return String(d.email);
}
function subline(it: Item, tz: string) {
  const d = it.data;
  if (it.type === "chit" && d.kind === "order") return (d.lines ?? []).map((l: { qty: number; name: string }) => `${l.qty} × ${l.name}`).join(", ");
  if (it.type === "chit")
    return String(
      d.fields?.msg ??
        orderedFields(d.fields)
          .filter(([k]) => k !== "name" && k !== "contact")
          .map(([, v]) => (isDay(v) ? day(v) : String(v)))
          .join(" · "),
    );
  if (it.type === "booking") return `${d.service?.en} · ${when(d.start, tz)}`;
  return d.confirmed_at ? "Confirmed their sign-up" : "Has not confirmed yet";
}
const statusTone: Record<string, string> = {
  new: "var(--rani)",
  read: "var(--marigold)",
  replied: "var(--peacock)",
  pending: "var(--marigold)",
  confirmed: "var(--peacock)",
  paid: "var(--enamel-blue)",
  done: "var(--tin)",
  declined: "var(--sindoor)",
  archived: "var(--tin)",
  cancelled: "var(--tin)",
  unsubscribed: "var(--tin)",
};

export function Galla({ desk, name, demo, handle, savedViews: initialViews }: { desk: string; name: string; demo?: boolean; handle?: string | null; savedViews?: { id: string; name: string; filter: Record<string, string> }[] }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [hisaab, setHisaab] = useState<Hisaab | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [filter, setFilter] = useState<{ type: string; status: string; q: string; day: string }>({ type: "", status: "open", q: "", day: "" });
  const [cur, setCur] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<Op[]>([]);
  const [toast, setToast] = useState<{ text: string; op?: Op; error?: boolean } | null>(null);
  const [shakeId, setShakeId] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [declineFor, setDeclineFor] = useState<Item | null>(null);
  const [coin, setCoin] = useState(0);
  const [reply, setReply] = useState("");
  const [views, setViews] = useState(initialViews ?? []);
  const [offline, setOffline] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [tz, setTz] = useState("Asia/Kolkata");
  const etag = useRef<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const gPressed = useRef(0);
  const flushTimer = useRef<number | undefined>(undefined);
  const pendingRef = useRef<Op[]>([]);
  pendingRef.current = pending;

  const qs = useMemo(() => new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]).toString(), [filter]);

  const load = useCallback(
    async (force = false) => {
      try {
        const r = await fetch(`/api/galla/${desk}/feed?${qs}`, { headers: !force && etag.current ? { "If-None-Match": etag.current } : {}, cache: "no-store" });
        setOffline(false);
        if (r.status === 304) return;
        if (!r.ok) return;
        etag.current = r.headers.get("ETag");
        const j = await r.json();
        // pending local ops stay applied over the server copy until they flush
        const local: Item[] = j.items.map((it: Item) => {
          const ops = pendingRef.current.filter((o) => o.id === it.id);
          return ops.reduce((acc, o) => ({ ...acc, status: nextStatus(acc, o.kind, o.payload) }), it);
        });
        setItems(local);
        setHisaab(j.hisaab);
        setTotal(typeof j.total === "number" ? j.total : null);
        if (typeof j.tz === "string") setTz(j.tz);
      } catch {
        setOffline(true);
      }
    },
    [desk, qs],
  );

  useEffect(() => {
    etag.current = null;
    setItems(null);
    setCur(0);
    load(true);
  }, [load]);

  // poll every 15 s while visible
  useEffect(() => {
    const id = window.setInterval(() => document.visibilityState === "visible" && load(), 15000);
    const vis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", vis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [load]);

  const flush = useCallback(async () => {
    const ops = pendingRef.current;
    if (!ops.length) return;
    try {
      const r = await fetch(`/api/galla/${desk}/ops`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ops: ops.map(({ op_id, kind, type, id, payload }) => ({ op_id, kind, type, id, payload })) }),
      });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { results: { op_id: string; ok: boolean; error?: string }[] };
      for (const res of j.results) {
        await obDel(res.op_id);
        if (!res.ok) {
          const op = ops.find((o) => o.op_id === res.op_id);
          if (op) {
            // the server said no: roll the row back, shake it, say why
            setItems((xs) => xs?.map((x) => (x.id === op.id ? { ...x, status: op.prev } : x)) ?? null);
            setShakeId(op.id);
            window.setTimeout(() => setShakeId(null), 400);
            setToast({ text: res.error ?? "That did not work. Please try again.", error: true });
          }
        }
      }
      setPending((p) => p.filter((o) => !j.results.some((x) => x.op_id === o.op_id)));
      setOffline(false);
      etag.current = null;
      load(true);
    } catch {
      setOffline(true);
      flushTimer.current = window.setTimeout(flush, 4000);
    }
  }, [desk, load]);

  // ops left in IndexedDB from a closed tab or a dropped network go out now
  useEffect(() => {
    obAll(desk).then((ops) => {
      if (ops.length) {
        setPending(ops);
        window.setTimeout(flush, 400);
      }
    });
  }, [desk, flush]);

  const scheduleFlush = useCallback(
    (delay: number) => {
      window.clearTimeout(flushTimer.current);
      flushTimer.current = window.setTimeout(flush, delay);
    },
    [flush],
  );

  const act = useCallback(
    (it: Item, kind: string, payload?: Record<string, string>, opts: { immediate?: boolean; quiet?: boolean } = {}) => {
      const op: Op = { op_id: newId(), kind, type: it.type, id: it.id, payload, prev: it.status, at: Date.now(), label: `${kind} · ${title(it)}` };
      setItems((xs) => xs?.map((x) => (x.id === it.id ? { ...x, status: nextStatus(x, kind, payload), data: kind === "reply" ? { ...x.data, replies: [...(x.data.replies ?? []), { body: payload?.body, at: new Date().toISOString() }] } : kind === "paid" ? { ...x.data, paid_at: new Date().toISOString() } : x.data } : x)) ?? null);
      setPending((p) => [...p, op]);
      obPut({ ...op, desk });
      if ((kind === "confirm" && it.type === "booking") || kind === "paid") {
        if (!(document.documentElement.dataset.calm === "1" || matchMedia("(prefers-reduced-motion: reduce)").matches)) setCoin((c) => c + 1);
      }
      if (!opts.quiet) setToast({ text: { read: "Marked read", reply: "Reply sent", confirm: "Confirmed", decline: "Declined", paid: "Marked paid", done: "Marked done", archive: isOpenOrder(it) ? "Declined" : "Archived", block: "Sender blocked", restore: "Restored" }[kind] ?? kind, op });
      scheduleFlush(opts.immediate ? 50 : 5000);
    },
    [desk, scheduleFlush],
  );

  const undo = useCallback(
    (op?: Op) => {
      const target = op ?? pendingRef.current[pendingRef.current.length - 1];
      if (!target) {
        // already flushed: send the inverse op
        if (toast?.op) {
          const it = items?.find((x) => x.id === toast.op!.id);
          if (it) act(it, "restore", { status: toast.op.prev }, { immediate: true, quiet: true });
          setToast({ text: "Undone" });
        }
        return;
      }
      if (pendingRef.current.some((o) => o.op_id === target.op_id)) {
        setPending((p) => p.filter((o) => o.op_id !== target.op_id));
        obDel(target.op_id);
        setItems((xs) => xs?.map((x) => (x.id === target.id ? { ...x, status: target.prev } : x)) ?? null);
      } else {
        const it = items?.find((x) => x.id === target.id);
        if (it) act(it, "restore", { status: target.prev }, { immediate: true, quiet: true });
      }
      setToast({ text: "Undone" });
    },
    [act, items, toast],
  );

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // the open views (and the Hisaab views) drop a row the moment an action closes it; "Sab" and "Archive" keep it
  const keepClosed = filter.status === "" || CLOSED.has(filter.status);
  const list = useMemo(() => (items ?? []).filter((x) => keepClosed || !CLOSED.has(x.status)), [items, keepClosed]);
  const opened = list.find((x) => x.id === openId) ?? null;
  useEffect(() => {
    if (cur > list.length - 1) setCur(Math.max(0, list.length - 1));
  }, [cur, list.length]);
  const hisaabView = VIEW_LABEL[filter.status] ?? null;

  const open = useCallback(
    (it: Item) => {
      // shared element: the row's chit flies into the detail pane (View Transitions API where the browser has it)
      const calm = document.documentElement.dataset.calm === "1" || matchMedia("(prefers-reduced-motion: reduce)").matches;
      const rowChit = document.querySelector<HTMLElement>(`[data-id="${it.id}"] .inbox-row`);
      const det = detailRef.current;
      const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
      if (doc.startViewTransition && rowChit && det && !calm && it.id !== openId) {
        det.style.viewTransitionName = "";
        rowChit.style.viewTransitionName = "chit-open";
        const vt = doc.startViewTransition(() => {
          rowChit.style.viewTransitionName = "";
          flushSync(() => {
            setOpenId(it.id);
            setReply("");
          });
          det.style.viewTransitionName = "chit-open";
        });
        vt.finished.finally(() => {
          det.style.viewTransitionName = "";
        });
      } else {
        setOpenId(it.id);
        setReply("");
      }
      if (window.innerWidth < 1024) window.setTimeout(() => det?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" }), 60);
      if (it.type === "chit" && it.status === "new") act(it, "read", undefined, { quiet: true, immediate: true });
    },
    [act, openId],
  );

  const primary = (it: Item) => {
    if (it.type === "booking" && it.status === "pending") return act(it, "confirm");
    if (it.type === "chit" && it.data.kind === "order" && ["new", "read"].includes(it.status)) return act(it, "confirm");
    if (it.type === "chit" && it.status === "new") return act(it, "read");
  };

  // keyboard: single keys work when focus is not in a text field
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.closest("input, textarea, select, [contenteditable]");
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        return undo();
      }
      if (typing) {
        if (e.key === "Escape") (t as HTMLElement).blur();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key;
      const it = list[cur];
      if (k === "g") {
        gPressed.current = Date.now();
        return;
      }
      if ((k === "t" || k === "T") && Date.now() - gPressed.current < 900) {
        setFilter((f) => ({ ...f, day: "today", status: "" }));
        return;
      }
      switch (k) {
        case "j":
          e.preventDefault();
          setCur((c) => Math.min(list.length - 1, c + 1));
          return;
        case "k":
          e.preventDefault();
          setCur((c) => Math.max(0, c - 1));
          return;
        case "Enter":
          if (it) open(it);
          return;
        case "r":
          if (it?.type === "chit") {
            e.preventDefault();
            // focus now if the reply box is already on screen, so the first typed letter is never read as a shortcut
            if (openId === it.id && replyRef.current) replyRef.current.focus();
            else {
              open(it);
              const tryFocus = () => document.activeElement !== replyRef.current && replyRef.current?.focus();
              window.setTimeout(tryFocus, 30);
              window.setTimeout(tryFocus, 380);
            }
          }
          return;
        case "b":
          if (it && (it.type === "booking" || it.data.kind === "order")) act(it, "confirm");
          return;
        case "d":
          if (it && it.type !== "subscriber") setDeclineFor(it);
          return;
        case "p":
          if (it?.type === "chit" && it.data.kind === "order") act(it, "paid");
          return;
        case "a":
          if (it) act(it, "archive");
          return;
        case "A":
          selected.forEach((id) => {
            const x = list.find((y) => y.id === id);
            if (x) act(x, "archive", undefined, { quiet: true });
          });
          if (selected.size) setToast({ text: `${selected.size} archived` });
          setSelected(new Set());
          return;
        case "u":
          return undo();
        case "x":
          if (it)
            setSelected((s) => {
              const n = new Set(s);
              if (n.has(it.id)) n.delete(it.id);
              else n.add(it.id);
              return n;
            });
          return;
        case "/":
          e.preventDefault();
          searchRef.current?.focus();
          return;
        case "?":
          setHelp((h) => !h);
          return;
        case "Escape":
          setHelp(false);
          setDeclineFor(null);
          setOpenId(null);
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [list, cur, act, open, undo, selected, openId]);

  useEffect(() => {
    document.querySelector(`[data-row="${cur}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cur]);

  const saveView = async () => {
    const nm = window.prompt("Name this view");
    if (!nm) return;
    const r = await fetch(`/api/galla/${desk}/views`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: nm, filter }) });
    if (r.ok) {
      const j = await r.json();
      setViews((v) => [...v, j.view]);
    }
  };

  return (
    <div className="relative">
      {/* the four counts: each one opens exactly the rows it counts */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(4,1fr)_auto]" role="group" aria-label="Counts. Tap one to see those items.">
        {TILES.map((t) => {
          const on = filter.status === t.view;
          return (
            <button
              key={t.view}
              type="button"
              aria-pressed={on}
              className="hisaab-tile tin rounded-md px-3 py-2 text-left"
              style={{ boxShadow: on ? "inset 0 0 0 3px var(--lane-a), var(--shadow-paper-sm)" : "var(--shadow-paper-sm)" }}
              onClick={() => setFilter(on ? { type: "", status: "open", q: "", day: "" } : { type: "", status: t.view, q: "", day: "" })}
            >
              <span className="block text-sm font-semibold leading-tight">{t.label}</span>
              <span className="mt-1 block text-3xl font-semibold leading-none tabular-nums">
                {hisaab ? hisaab[t.key] : <span className="skel inline-block h-7 w-8 align-middle" />}
                {!hisaab && " "}
              </span>
            </button>
          );
        })}
        <div className="relative hidden items-end justify-center sm:flex" aria-hidden="true">
          {/* the galla box: a coin drops into its slot when a booking is confirmed or an order is paid */}
          <svg key={`box-${coin}`} viewBox="0 0 70 56" className="relative z-[1] h-14 w-16" style={{ animation: coin ? "box-bump 700ms linear both" : undefined }}>
            <rect x="4" y="22" width="62" height="32" rx="3" fill="#7a3b1e" stroke="#1e1b18" strokeWidth="2" />
            <rect x="24" y="22" width="22" height="4" fill="#1e1b18" />
            <path d="M8 30 h54" stroke="#c9962e" strokeWidth="1.5" strokeDasharray="2 3" />
            <text x="35" y="45" textAnchor="middle" style={{ fontFamily: "var(--f-sign)", fontSize: 12, fill: "#fff4e0" }}>
              गल्ला
            </text>
          </svg>
          {coin > 0 && (
            <span key={coin} className="absolute bottom-[30px] left-1/2 z-0 size-5 rounded-full border-2 border-[#7a5414] bg-[#c9962e]" style={{ marginLeft: -10, boxShadow: "inset 0 0 0 3px #f3d27a", animation: "coin-drop 700ms var(--spring-ui) forwards" }} />
          )}
        </div>
      </div>
      {hisaab && hisaab.needs_you > 0 && filter.status !== "needs_you" && (
        <button type="button" className="mt-2 min-h-11 text-left underline decoration-2 underline-offset-4" onClick={() => setFilter({ type: "", status: "needs_you", q: "", day: "" })}>
          {hisaab.needs_you} {hisaab.needs_you === 1 ? "item needs" : "items need"} you: a reply or a confirmation
        </button>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[200px_minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* filter rail */}
        {/* phones: the list comes first; search stays on top and the rest of the rail folds away */}
        <div className="flex items-center gap-2 lg:hidden">
          <input className="input" type="search" aria-label="Search by name, phone, message or item" placeholder="Search" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
          <button type="button" className="btn shrink-0" aria-expanded={railOpen} aria-controls="galla-rail" onClick={() => setRailOpen((o) => !o)}>
            Filter{[filter.type !== "", filter.status !== "open", filter.day !== ""].filter(Boolean).length ? ` (${[filter.type !== "", filter.status !== "open", filter.day !== ""].filter(Boolean).length})` : ""}
            <svg viewBox="0 0 12 8" className="size-3" style={{ transform: railOpen ? "rotate(180deg)" : undefined, transition: "transform 150ms" }} aria-hidden="true">
              <path d="M1 1.5 6 6.5 11 1.5" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
          </button>
        </div>
        <aside id="galla-rail" className={`rail flex-col gap-3 self-start ${railOpen ? "flex" : "hidden"} lg:flex`} aria-label="Filters">
          <div>
            <label className="rail-h flex items-center justify-between" htmlFor="g-search">
              <span>Search</span>
              <kbd className="kbd-only">/</kbd>
            </label>
            <input id="g-search" ref={searchRef} type="search" className="input" placeholder="Name, phone, message or item" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
          </div>
          <div>
            <p className="rail-h">Type</p>
            <div className="tabs" role="group" aria-label="Type">
              {[
                ["", "All"],
                ["chit", "Orders and questions"],
                ["booking", "Bookings"],
                ["subscriber", "Sign-ups"],
              ].map(([v, l]) => (
                <button key={v} type="button" className="tab" aria-pressed={filter.type === v} onClick={() => setFilter({ ...filter, type: v })}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="rail-h">Status</p>
            <div className="tabs" role="group" aria-label="Status">
              {[
                ["open", "Open"],
                ["new", "New"],
                ["to_confirm", "To confirm"],
                ["paid", "Paid"],
                ["archived", "Archived"],
                ["", "All"],
              ].map(([v, l]) => (
                <button key={v + l} type="button" className="tab" aria-pressed={filter.status === v} onClick={() => setFilter({ ...filter, status: v })}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="rail-h flex items-center justify-between">
              <span>When</span>
              <span className="kbd-only flex gap-1">
                <kbd>G</kbd>
                <kbd>T</kbd>
              </span>
            </p>
            <div className="tabs" role="group" aria-label="When">
              <button type="button" className="tab" aria-pressed={filter.day === ""} onClick={() => setFilter({ ...filter, day: "" })}>
                Any time
              </button>
              <button type="button" className="tab" aria-pressed={filter.day === "today"} onClick={() => setFilter({ ...filter, day: filter.day === "today" ? "" : "today" })}>
                Today
              </button>
              <button type="button" className="tab" aria-pressed={filter.day === "week"} onClick={() => setFilter({ ...filter, day: filter.day === "week" ? "" : "week" })}>
                Last 7 days
              </button>
            </div>
          </div>
          {!demo && (
            <div className="flex flex-col gap-1.5">
              <p className="rail-h">Saved views</p>
              {views.map((v) => (
                <button key={v.id} type="button" className="btn justify-start" onClick={() => setFilter({ type: v.filter.type ?? "", status: v.filter.status ?? "", q: v.filter.q ?? "", day: v.filter.day ?? "" })}>
                  {v.name}
                </button>
              ))}
              <button type="button" className="btn justify-start" onClick={saveView}>
                + Save this view
              </button>
            </div>
          )}
          <a className="btn justify-start" href={`/api/galla/${desk}/export.csv?${qs}`}>
            Download CSV
          </a>
          <button type="button" className="kbd-only btn justify-between" onClick={() => setHelp(true)}>
            Shortcuts <kbd>?</kbd>
          </button>
          {!demo && <PushToggle laneId={desk} />}
          {(offline || pending.length > 0) && (
            <p className="flex items-center gap-2 text-xs" role="status">
              <span className="inline-block size-3 rounded-full bg-[var(--haldi)] ring-2 ring-[#1e1b18]" aria-hidden="true" />
              {offline ? "Saved on this device. It will sync when you are back online." : `${pending.length} ${pending.length === 1 ? "change" : "changes"} waiting to send. You can still undo.`}
            </p>
          )}
        </aside>

        {/* list */}
        <section aria-label="Inbox" className={`min-w-0 ${items !== null && list.length === 0 ? "lg:col-span-2" : ""}`}>
          {hisaabView && items !== null && (
            <p className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded-sm bg-[#1e1b18] px-1.5 py-0.5 font-semibold text-[#fff4e0]">{hisaabView}</span>
              <span>
                {list.length} {total !== null && total > list.length ? `of ${total}` : ""} {list.length === 1 ? "item" : "items"}
              </span>
              <button type="button" className="min-h-11 underline" onClick={() => setFilter({ type: "", status: "open", q: "", day: "" })}>
                Show all open items
              </button>
            </p>
          )}
          <ul className="flex flex-col gap-2" aria-label="Inbox" aria-busy={items === null}>
            {items === null && <RowsSkeleton />}
            {items !== null &&
              list.length === 0 &&
              (filter.status === "open" && !filter.type && !filter.q && !filter.day ? (
                <li>
                  <EmptyDesk demo={demo} handle={handle} />
                </li>
              ) : (
                <li className="desk-empty text-center">
                  <p className="text-xl font-semibold">{hisaabView ? `${hisaabView}: nothing here` : "Nothing matches this filter"}</p>
                  <p className="mt-1 text-[var(--muted)]">{filter.q ? `No results for "${filter.q}".` : hisaabView ? "When something arrives, it shows here." : "Choose another filter, or show everything."}</p>
                  <button type="button" className="btn mt-3" onClick={() => setFilter({ type: "", status: "open", q: "", day: "" })}>
                    Clear filter
                  </button>
                </li>
              ))}
            {list.map((it, i) => (
              <Row
                key={it.id}
                it={it}
                tz={tz}
                demo={!!demo}
                i={i}
                active={i === cur}
                selected={selected.has(it.id)}
                shake={shakeId === it.id}
                onClick={() => {
                  setCur(i);
                  open(it);
                }}
                onPrimary={() => primary(it)}
                onArchive={() => act(it, "archive")}
              />
            ))}
          </ul>
        </section>

        {/* detail */}
        <section ref={detailRef} aria-label="Detail" className="min-w-0 scroll-mt-4 lg:sticky lg:top-20 lg:self-start">
          {opened ? (
            <Detail
              it={opened}
              tz={tz}
              desk={desk}
              reply={reply}
              setReply={setReply}
              replyRef={replyRef}
              onAct={(k, p) => (k === "decline" ? setDeclineFor(opened) : act(opened, k, p, { immediate: k === "reply" }))}
              sendReply={() => {
                if (reply.trim()) {
                  act(opened, "reply", { body: reply.trim() }, { immediate: true });
                  setReply("");
                }
              }}
            />
          ) : (
            list.length > 0 && (
              <div className="desk-empty kbd-only hidden lg:block">
                <p className="text-xl font-semibold">Open an item to see it here</p>
                <p className="mt-1 text-[var(--muted)]">You can also use the keyboard:</p>
                <dl className="mt-4 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 text-sm">
                  {[
                    [["J", "K"], "next, previous"],
                    [["Enter"], "open"],
                    [["R"], "reply (Ctrl+Enter sends)"],
                    [["B"], "confirm a booking or order"],
                    [["P"], "mark paid"],
                    [["A"], "archive (U undoes)"],
                  ].map(([keys, v]) => (
                    <div key={v as string} className="contents">
                      <dt className="flex gap-1">
                        {(keys as string[]).map((k) => (
                          <kbd key={k}>{k}</kbd>
                        ))}
                      </dt>
                      <dd>{v as string}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )
          )}
        </section>
      </div>

      {declineFor && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="decline-t">
          <div className="w-full max-w-sm rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] p-5 text-[#1e1b18]" style={{ boxShadow: "var(--shadow-paper)" }}>
            <p id="decline-t" className="text-xl font-semibold">
              Why are you declining?
            </p>
            <p className="mt-1 text-sm">The customer sees this reason on their page.</p>
            <div className="mt-3 flex flex-col gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p}
                  className="btn justify-start"
                  autoFocus={p === PRESETS[0]}
                  onClick={() => {
                    act(declineFor, "decline", { reason: p });
                    setDeclineFor(null);
                  }}
                >
                  {p}
                </button>
              ))}
              <button
                className="btn justify-start"
                onClick={() => {
                  act(declineFor, "decline", { reason: "" });
                  setDeclineFor(null);
                }}
              >
                Decline without a reason
              </button>
              <button className="btn" onClick={() => setDeclineFor(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {help && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Shortcuts" onClick={() => setHelp(false)}>
          <div className="w-full max-w-md rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] p-5 text-[#1e1b18]" style={{ boxShadow: "var(--shadow-paper)" }} onClick={(e) => e.stopPropagation()}>
            <p className="text-xl font-semibold">Keyboard shortcuts</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
              {[
                ["J / K", "next / previous"],
                ["Enter", "open"],
                ["R", "reply (Ctrl+Enter sends)"],
                ["B", "confirm a booking or order"],
                ["D", "decline"],
                ["P", "mark paid"],
                ["A", "archive"],
                ["U, Ctrl+Z", "undo"],
                ["X", "select"],
                ["Shift+A", "archive selected"],
                ["/", "search"],
                ["G then T", "today"],
                ["?", "this list"],
              ].map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="flex flex-wrap gap-1">
                    {k.split(/, | \/ | then /).map((x) => (
                      <kbd key={x}>{x}</kbd>
                    ))}
                  </dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <button className="btn mt-4" onClick={() => setHelp(false)}>
              Close
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-md border-2 border-[#1e1b18] px-4 py-2" role="status" style={{ background: toast.error ? "var(--sindoor)" : "#1e1b18", color: "#fff4e0", animation: "plane-land 250ms var(--spring-ui) both" }}>
          <span>{toast.text}</span>
          {toast.op && !toast.error && (
            <button className="min-h-11 px-2 font-semibold text-[var(--haldi)] underline" onClick={() => undo(toast.op)}>
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Row({ it, tz, demo, i, active, selected, shake, onClick, onPrimary, onArchive }: { it: Item; tz: string; demo: boolean; i: number; active: boolean; selected: boolean; shake: boolean; onClick: () => void; onPrimary: () => void; onArchive: () => void }) {
  const [dx, setDx] = useState(0);
  const [fly, setFly] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const order = it.type === "chit" && it.data.kind === "order";
  const canPrimary = (it.type === "booking" && it.status === "pending") || (it.type === "chit" && (it.status === "new" || (order && it.status === "read")));
  const primaryLabel = it.type === "chit" && !order ? "Mark read" : "Confirm";
  // an order nobody confirmed or paid is declined when it is closed, so its stock goes back
  const closeLabel = isOpenOrder(it) ? "Decline" : "Archive";
  const expiry = expiresIn(it, demo);
  // past 80 px the card keeps going off the edge, then the action lands; short of it, it springs back
  const release = () => {
    const calm = document.documentElement.dataset.calm === "1" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const d = dx > 80 && canPrimary ? 1 : dx < -80 ? -1 : 0;
    start.current = null;
    if (!d) return setDx(0);
    setFly(d);
    window.setTimeout(
      () => {
        if (d > 0) onPrimary();
        else onArchive();
        setFly(0);
        setDx(0);
      },
      calm ? 0 : 180,
    );
  };
  const edge = dx > 0 ? primaryLabel : closeLabel;
  const d = it.data;
  return (
    <li
      data-row={i}
      data-id={it.id}
      aria-current={active ? "true" : undefined}
      className={`row-in relative overflow-hidden rounded-md ${shake ? "shake" : ""}`}
      style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
      onTouchStart={(e) => (start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchMove={(e) => {
        if (!start.current || fly) return;
        const x = e.touches[0].clientX - start.current.x;
        const y = e.touches[0].clientY - start.current.y;
        // a right swipe only moves when there is something to confirm; vertical scroll always wins
        if (Math.abs(x) > Math.abs(y) * 1.2) setDx(Math.max(-160, Math.min(canPrimary ? 160 : 0, x)));
      }}
      onTouchEnd={release}
      onTouchCancel={() => {
        start.current = null;
        setDx(0);
      }}
    >
      {dx !== 0 && (
        <div
          className={`absolute inset-0 flex items-center px-4 text-sm font-semibold text-[#1e1b18] ${dx > 0 ? "justify-start" : "justify-end"}`}
          style={{ background: dx > 0 ? "var(--mint-enamel)" : "var(--tin)" }}
          aria-hidden="true"
        >
          <span style={{ opacity: Math.min(1, Math.abs(dx) / 80) }}>{edge}</span>
        </div>
      )}
      <div
        className={`inbox-row relative rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] px-3 py-2.5 text-[#1e1b18] sm:px-4`}
        style={{
          transform: fly ? `translateX(${fly * 110}%)` : `translateX(${dx}px)`,
          transition: fly ? "transform 180ms cubic-bezier(.5,0,.9,.4)" : dx === 0 ? "transform 330ms var(--spring-ui)" : "none",
          outline: active ? "3px solid var(--lane-a)" : undefined,
          outlineOffset: 1,
          opacity: it.status === "archived" ? 0.65 : 1,
        }}
      >
        <button type="button" onClick={onClick} className="block w-full text-left" aria-label={`Open: ${title(it)}`}>
          <span className="flex items-start justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">
              {selected && <span className="size-2.5 shrink-0 rounded-full bg-[var(--rani)]" aria-label="selected" />}
              <span className="shrink-0 rounded-sm border border-[#1e1b18] px-1 text-xs">{order ? "Order" : TYPE_LABEL[it.type]}</span>
              <span className="min-w-0 break-words font-semibold leading-snug">{title(it)}</span>
            </span>
            {order && <span className="shrink-0 font-semibold tabular-nums">{rs(d.total ?? 0)}</span>}
          </span>
          <span className="mt-0.5 block truncate text-sm">{subline(it, tz)}</span>
          {order && d.pickup_day && <span className="block text-sm">Pickup {day(d.pickup_day)}</span>}
          {expiry && <span className="block text-sm font-semibold text-[var(--sindoor-ink)]">{expiry}</span>}
        </button>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-xs text-[#4a4038]">
            <span className="rubber text-[#1e1b18]" style={{ background: `color-mix(in srgb, ${statusTone[it.status] ?? "var(--tin)"} 45%, transparent)` }}>
              {statusWord(it)}
            </span>
            {when(it.at, tz)}
          </span>
          <span className="flex gap-1">
            {canPrimary && (
              <button
                type="button"
                className="btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onPrimary();
                }}
              >
                {primaryLabel}
              </button>
            )}
            {it.status !== "archived" && !CLOSED.has(it.status) && (
              <button
                type="button"
                className="btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onArchive();
                }}
              >
                {closeLabel}
              </button>
            )}
          </span>
        </div>
      </div>
    </li>
  );
}

function Detail({ it, tz, desk, reply, setReply, replyRef, onAct, sendReply }: { it: Item; tz: string; desk: string; reply: string; setReply: (s: string) => void; replyRef: React.RefObject<HTMLTextAreaElement | null>; onAct: (k: string, p?: Record<string, string>) => void; sendReply: () => void }) {
  const d = it.data;
  const order = it.type === "chit" && d.kind === "order";
  const openOrder = isOpenOrder(it);
  return (
    <article className="rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] p-5 text-[#1e1b18]" style={{ boxShadow: "var(--shadow-paper)", animation: "plane-land 250ms var(--spring-ui) both" }} aria-live="polite">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm text-[#4a4038]">
            {it.type === "chit" ? (order ? "Order" : "Question") : TYPE_LABEL[it.type]} · {when(it.at, tz)} · {statusWord(it)}
          </p>
          <h2 className="break-words text-2xl font-semibold leading-tight">{title(it)}</h2>
        </div>
        {d.paid_at && <span className="stamp stamp-in shrink-0 text-lg">PAID</span>}
      </div>
      {it.type === "chit" && (
        <>
          {order && (
            <ul className="mt-3 space-y-0.5">
              {(d.lines ?? []).map((l: { qty: number; name: string; price_paise: number }, i: number) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>
                    {l.qty} × {l.name}
                  </span>
                  <span className="tabular-nums">{rs(l.qty * l.price_paise)}</span>
                </li>
              ))}
              <li className="flex justify-between gap-3 border-t-2 border-dashed border-[#1e1b18] pt-1 font-semibold">
                <span>Total · Pickup {day(d.pickup_day)}</span>
                <span className="tabular-nums">{rs(d.total ?? 0)}</span>
              </li>
            </ul>
          )}
          <dl className="mt-3 space-y-1">
            {orderedFields(d.fields).map(([k, v]) => (
              <div key={k} className="flex gap-2">
                <dt className="shrink-0 font-semibold text-[#4a4038]">{FIELD_NAMES[k] ?? k.replace(/_/g, " ")}:</dt>
                <dd className="min-w-0 break-words">{isDay(v) ? day(v) : String(v)}</dd>
              </div>
            ))}
          </dl>
          {d.has_file && (
            <a className="btn mt-2" href={`/api/galla/${desk}/file/${it.id}`} target="_blank" rel="noreferrer">
              Open the attachment
            </a>
          )}
          {(d.replies ?? []).length > 0 && (
            <ul className="mt-3 space-y-2 border-t-2 border-dashed border-[#1e1b18]/30 pt-3">
              {d.replies.map((r: { body: string; at: string }, i: number) => (
                <li key={i} className="rounded bg-[#1e1b18]/5 p-2 text-sm">
                  <p className="whitespace-pre-wrap">{r.body}</p>
                  <p className="mt-1 text-xs text-[#4a4038]">Your reply · {when(r.at, tz)}</p>
                </li>
              ))}
            </ul>
          )}
          <label className="lbl" htmlFor="g-reply">
            Reply <span className="kbd-hint font-normal">(R, then Ctrl+Enter to send)</span>
          </label>
          <textarea
            id="g-reply"
            ref={replyRef}
            rows={3}
            className="field"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                sendReply();
              }
            }}
          />
          <p className="mt-1 text-xs text-[#4a4038]">The customer sees your reply on their page.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="cta" onClick={sendReply} disabled={!reply.trim()}>
              Send reply
            </button>
            {order && ["new", "read", "replied"].includes(it.status) && (
              <button className="btn" onClick={() => onAct("confirm")}>
                Confirm <span className="kbd-hint">(B)</span>
              </button>
            )}
            {/* payment and "done" belong to orders; a question has neither */}
            {order && (
              <>
                <button className="btn" onClick={() => onAct("paid")} disabled={!!d.paid_at}>
                  {d.paid_at ? "Paid" : "Mark paid"} <span className="kbd-hint">(P)</span>
                </button>
                {!["done", "declined"].includes(it.status) && (
                  <button className="btn" onClick={() => onAct("done")}>
                    Mark done
                  </button>
                )}
              </>
            )}
            {it.status !== "declined" && (
              <button className="btn" onClick={() => onAct("decline")}>
                Decline <span className="kbd-hint">(D)</span>
              </button>
            )}
            {!openOrder && it.status !== "archived" && (
              <button className="btn" onClick={() => onAct("archive")}>
                Archive <span className="kbd-hint">(A)</span>
              </button>
            )}
            <button className="btn" onClick={() => onAct("block")}>
              Block sender
            </button>
          </div>
          <p className="mt-3 text-sm">
            <a className="tap underline" href={`/c/${d.token}`} target="_blank" rel="noreferrer">
              Open the customer&apos;s page
            </a>
          </p>
        </>
      )}
      {it.type === "booking" && (
        <>
          <p className="mt-3 font-semibold">
            {d.service?.en} · {when(d.start, tz)}
          </p>
          <p className="mt-1 break-words">{d.contact}</p>
          {d.note && <p className="mt-1">Note: {d.note}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {it.status === "pending" && (
              <button className="cta" onClick={() => onAct("confirm")}>
                Confirm <span className="kbd-hint">(B)</span>
              </button>
            )}
            {["pending", "confirmed"].includes(it.status) && (
              <button className="btn" onClick={() => onAct("decline")}>
                Decline <span className="kbd-hint">(D)</span>
              </button>
            )}
            {it.status === "confirmed" && (
              <button className="btn" onClick={() => onAct("done")}>
                Mark done
              </button>
            )}
            {it.status !== "archived" && (
              <button className="btn" onClick={() => onAct("archive")}>
                Archive <span className="kbd-hint">(A)</span>
              </button>
            )}
          </div>
          <p className="mt-3 text-sm">
            <a className="tap underline" href={`/c/${d.token}`} target="_blank" rel="noreferrer">
              Open the customer&apos;s booking
            </a>
          </p>
        </>
      )}
      {it.type === "subscriber" && (
        <>
          <p className="mt-3 break-words">{d.email}</p>
          <p className="text-sm">{d.confirmed_at ? `Confirmed ${when(d.confirmed_at, tz)}` : "Has not confirmed yet"}</p>
          {it.status !== "archived" && (
            <button className="btn mt-3" onClick={() => onAct("archive")}>
              Archive <span className="kbd-hint">(A)</span>
            </button>
          )}
        </>
      )}
    </article>
  );
}

/** Web Push: wakes this inbox on this device when a question, booking or order lands. */
function PushToggle({ laneId }: { laneId: string }) {
  const [state, setState] = useState<"unknown" | "off" | "on" | "busy" | "blocked" | "unsupported" | "unset">("unknown");
  const [key, setKey] = useState<string | null>(null);
  const scope = `/studio/${laneId}/galla/`;
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setState("unsupported");
      return;
    }
    fetch("/api/push/subscribe")
      .then((r) => r.json())
      .then(async (j: { key: string | null }) => {
        if (!j.key) return setState("unset");
        setKey(j.key);
        if (Notification.permission === "denied") return setState("blocked");
        const reg = await navigator.serviceWorker.getRegistration(scope);
        const sub = await reg?.pushManager.getSubscription();
        setState(sub ? "on" : "off");
      })
      .catch(() => setState("unset"));
  }, [scope]);
  if (state === "unknown" || state === "unset") return null;
  const toKey = (k: string) => {
    const b = atob(k.replace(/-/g, "+").replace(/_/g, "/") + "==".slice(0, (4 - (k.length % 4)) % 4));
    return Uint8Array.from(b, (c) => c.charCodeAt(0));
  };
  async function toggle() {
    if (!key) return;
    setState("busy");
    try {
      const reg = await navigator.serviceWorker.register("/galla-sw.js", { scope });
      await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        await fetch("/api/push/subscribe", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ laneId, endpoint: existing.endpoint }) });
        await existing.unsubscribe();
        setState("off");
        return;
      }
      if ((await Notification.requestPermission()) !== "granted") return setState("blocked");
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(key) });
      const j = sub.toJSON();
      const r = await fetch("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ laneId, endpoint: j.endpoint, keys: j.keys }) });
      setState(r.ok ? "on" : "off");
    } catch {
      setState("off");
    }
  }
  if (state === "unsupported") return <p className="text-sm text-[var(--muted)]">This browser cannot show notifications. The inbox checks for new items every 15 seconds.</p>;
  if (state === "blocked") return <p className="text-sm text-[var(--muted)]">Notifications are blocked. Allow them for this site in your browser settings.</p>;
  return (
    <button type="button" className="btn justify-start" aria-pressed={state === "on"} disabled={state === "busy"} onClick={toggle}>
      {state === "on" ? "Notifications on for this device" : state === "busy" ? "Please wait…" : "Turn on notifications"}
    </button>
  );
}
