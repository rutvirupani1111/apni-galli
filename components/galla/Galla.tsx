"use client";
// The inbox (the owner's front desk, "Galla" in the code). One merged inbox. Every action applies on screen at once
// (the row and the counts together), is kept in an IndexedDB outbox with an op id, and is sent to the server right
// away, with keepalive so leaving the page does not drop it. Undo sends the inverse op. The server applies each op
// id once. The counts come from the same query as the list.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { EmptyDesk } from "./EmptyDesk";
import { DEMO_STEPS } from "@/lib/demoSteps";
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

/** "YYYY-MM-DD" of an instant in the shop's zone. */
const dayIn = (iso: string | undefined | null, tz: string) => (iso ? new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso)) : "");
/** What one row adds to each count. Mirrors the server's predicates in lib/galla.ts, so an action moves the counts at once. */
function countsOf(it: Item, tz: string): Hisaab {
  const d = it.data;
  const st = it.status;
  const booking = it.type === "booking";
  const order = it.type === "chit" && d.kind === "order";
  const enquiry = it.type === "chit" && d.kind === "enquiry";
  const today = dayIn(new Date().toISOString(), tz);
  const to_confirm = (booking && st === "pending") || (order && ["new", "read", "replied"].includes(st)) ? 1 : 0;
  const unanswered = enquiry && ["new", "read"].includes(st) ? 1 : 0;
  const cancelled = booking && st === "cust_cancelled" ? 1 : 0;
  return {
    bookings_today: booking && ["pending", "confirmed"].includes(st) && dayIn(d.start, tz) === today ? 1 : 0,
    unanswered,
    to_prepare: order && ["new", "read", "replied", "confirmed", "paid"].includes(st) ? 1 : 0,
    paid_today: it.type === "chit" && d.paid_at && dayIn(d.paid_at, tz) === today ? 1 : 0,
    to_confirm,
    needs_you: to_confirm || unanswered || cancelled ? 1 : 0,
  };
}
function shift(h: Hisaab, before: Item, after: Item, tz: string): Hisaab {
  const a = countsOf(before, tz);
  const b = countsOf(after, tz);
  const out = { ...h };
  for (const k of Object.keys(out) as (keyof Hisaab)[]) out[k] = Math.max(0, out[k] + b[k] - a[k]);
  return out;
}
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

/** The row as it looks once an op is applied: status, and the reply or payment it adds. */
function applyLocal(it: Item, kind: string, payload?: Record<string, string>): Item {
  const status = nextStatus(it, kind, payload);
  let data = it.data;
  if (kind === "reply") data = { ...data, replies: [...(data.replies ?? []), { body: payload?.body, at: new Date().toISOString() }] };
  if (kind === "paid") data = { ...data, paid_at: data.paid_at ?? new Date().toISOString() };
  // mirrors lib/galla.ts: bringing an order back to anything but paid clears its payment
  if (kind === "restore" && it.type === "chit" && payload?.status !== "paid") data = { ...data, paid_at: null };
  if (kind === "decline") data = { ...data, decline: payload?.reason || null };
  return { ...it, status, data };
}

const TYPE_LABEL = { chit: "Question", booking: "Booking", subscriber: "Sign-up" };
const UNDO_KINDS = new Set(["confirm", "decline", "paid", "done", "archive", "block"]);
// form field keys from the starter forms, in the words the owner reads them
const FIELD_NAMES: Record<string, string> = {
  name: "Name", contact: "WhatsApp or email", event_date: "Date", hands: "Hands", venue: "Venue", style: "Style",
  budget: "Budget", deadline: "Deadline", count: "How many", date: "Needed on", kind: "Type of shoot", level: "Level",
  msg: "Message", piece: "Piece", about: "About", note: "Note",
};
// the reasons a shop gives, in words that fit what is being declined
const PRESETS: Record<"booking" | "order" | "enquiry", string[]> = {
  booking: ["Fully booked that day", "We are away that day", "Please choose another time"],
  order: ["Sold out for that day", "We cannot make this order", "Please order for another day"],
  enquiry: ["We are fully booked on that date", "We do not offer this", "That place is too far for us"],
};
const presetsFor = (it: Item) => PRESETS[it.type === "booking" ? "booking" : it.data.kind === "order" ? "order" : "enquiry"];
/** Status words the owner reads. */
const STATUS_LABEL: Record<string, string> = {
  new: "New", read: "Read", replied: "Replied", pending: "To confirm", confirmed: "Confirmed", paid: "Paid", done: "Done",
  declined: "Declined", archived: "Archived", cancelled: "Cancelled", unsubscribed: "Unsubscribed", cust_cancelled: "Cancelled by the customer",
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
          .map(([k, v]) => (isDay(v) ? day(v) : typeof v === "number" ? `${FIELD_NAMES[k] ?? k.replace(/_/g, " ")}: ${v}` : String(v)))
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
  cust_cancelled: "var(--sindoor)",
};

export function Galla({ desk, name, demo, handle, savedViews: initialViews }: { desk: string; name: string; demo?: boolean; handle?: string | null; savedViews?: { id: string; name: string; filter: Record<string, string> }[] }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const itemsRef = useRef<Item[] | null>(null);
  itemsRef.current = items;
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
  // the outbox in memory: the ref is the truth (an action can come before the next render), the state draws it
  const pendingRef = useRef<Op[]>([]);
  const commit = useCallback((next: Op[]) => {
    pendingRef.current = next;
    setPending(next);
  }, []);
  const flushing = useRef(false);
  const again = useRef(false);
  const inflight = useRef<Set<string>>(new Set());
  // a feed answer that left before the latest save landed is stale: it would undo the counts on screen
  const gen = useRef(0);
  const tzRef = useRef(tz);
  tzRef.current = tz;

  const qs = useMemo(() => new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]).toString(), [filter]);

  const load = useCallback(
    async (force = false) => {
      const g = gen.current;
      try {
        const r = await fetch(`/api/galla/${desk}/feed?${qs}`, { headers: !force && etag.current ? { "If-None-Match": etag.current } : {}, cache: "no-store" });
        setOffline(false);
        if (r.status === 304) return;
        if (!r.ok) return;
        if (g !== gen.current) return;
        etag.current = r.headers.get("ETag");
        const j = await r.json();
        const zone = typeof j.tz === "string" ? j.tz : tzRef.current;
        // ops not yet saved stay applied over the server copy, rows and counts alike
        let h: Hisaab = j.hisaab;
        const local: Item[] = j.items.map((it: Item) => {
          const ops = pendingRef.current.filter((o) => o.id === it.id);
          if (!ops.length) return it;
          const after = ops.reduce((acc, o) => applyLocal(acc, o.kind, o.payload), it);
          h = shift(h, it, after, zone);
          return after;
        });
        setItems(local);
        setHisaab(h);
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

  /** One POST of ops. keepalive: the request finishes even if the owner leaves the page or the phone closes the tab. */
  const send = useCallback(
    (ops: Op[]) => {
      const body = JSON.stringify({ ops: ops.map(({ op_id, kind, type, id, payload }) => ({ op_id, kind, type, id, payload })) });
      // browsers refuse a keepalive request over 64 KB; a batch that large goes as a normal request
      return fetch(`/api/galla/${desk}/ops`, { method: "POST", keepalive: body.length < 60000, headers: { "content-type": "application/json" }, body });
    },
    [desk],
  );
  const stopped = useRef(false);

  // one request at a time, in order: an undo always reaches the server after the action it undoes
  const flush = useCallback(async () => {
    if (flushing.current) {
      again.current = true;
      return;
    }
    const ops = pendingRef.current.slice(0, 50);
    if (!ops.length || stopped.current) return;
    flushing.current = true;
    ops.forEach((o) => inflight.current.add(o.op_id));
    try {
      const r = await send(ops);
      if (r.status === 401 || r.status === 403 || r.status === 400) {
        // not a network problem, so trying again will not help: the changes stay on this device and go after a reload
        stopped.current = true;
        setToast({ text: r.status === 400 ? "That change could not be saved. Please reload the page." : "Please log in again. Your changes are kept on this device until then.", error: true });
        return;
      }
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { results: { op_id: string; ok: boolean; error?: string }[] };
      for (const res of j.results) {
        obDel(res.op_id);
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
      commit(pendingRef.current.filter((o) => !j.results.some((x) => x.op_id === o.op_id)));
      gen.current++;
      setOffline(false);
      etag.current = null;
      load(true);
    } catch {
      setOffline(true);
      window.clearTimeout(flushTimer.current);
      flushTimer.current = window.setTimeout(() => flush(), 4000);
    } finally {
      ops.forEach((o) => inflight.current.delete(o.op_id));
      flushing.current = false;
      if (again.current) {
        again.current = false;
        if (pendingRef.current.length) flush();
      }
    }
  }, [send, load, commit]);

  // leaving the page, or the phone putting the tab away: whatever is not saved yet goes now. The server applies
  // each op id once, so an op already on its way is not applied twice.
  useEffect(() => {
    const go = () => {
      if (pendingRef.current.length) send(pendingRef.current.slice(0, 50)).catch(() => {});
    };
    const hide = () => {
      if (document.visibilityState === "hidden") go();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", go);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", go);
    };
  }, [send]);

  // ops left in IndexedDB from a closed tab or a dropped network go out now
  useEffect(() => {
    obAll(desk).then((ops) => {
      if (ops.length) {
        commit([...ops.filter((o) => !pendingRef.current.some((p) => p.op_id === o.op_id)), ...pendingRef.current]);
        window.setTimeout(() => flush(), 400);
      }
    });
  }, [desk, flush, commit]);

  const scheduleFlush = useCallback(() => {
    window.clearTimeout(flushTimer.current);
    // the next tick, so several actions from one tap (archive selected) go in one request
    flushTimer.current = window.setTimeout(() => flush(), 0);
  }, [flush]);

  const act = useCallback(
    (it: Item, kind: string, payload?: Record<string, string>, opts: { quiet?: boolean } = {}) => {
      const op: Op = { op_id: newId(), kind, type: it.type, id: it.id, payload, prev: it.status, at: Date.now(), label: `${kind} · ${title(it)}` };
      // the row and the counts change together, before the server answers
      const cur = itemsRef.current?.find((x) => x.id === it.id) ?? it;
      const after = applyLocal(cur, kind, payload);
      setItems((xs) => xs?.map((x) => (x.id === it.id ? applyLocal(x, kind, payload) : x)) ?? null);
      setHisaab((h) => (h ? shift(h, cur, after, tzRef.current) : h));
      commit([...pendingRef.current, op]);
      obPut({ ...op, desk });
      if (!opts.quiet)
        setToast({ text: { read: "Marked read", reply: "Reply sent", confirm: "Confirmed", decline: "Declined", paid: "Marked paid", done: "Marked done", archive: it.status === "cust_cancelled" ? "Marked seen" : isOpenOrder(it) ? "Declined" : "Archived", block: "Sender blocked", restore: "Restored" }[kind] ?? kind, op });
      scheduleFlush();
    },
    [desk, scheduleFlush, commit],
  );

  const undo = useCallback(
    (op?: Op) => {
      const target = op ?? toast?.op;
      if (!target || !UNDO_KINDS.has(target.kind)) return;
      const waiting = pendingRef.current.some((o) => o.op_id === target.op_id) && !inflight.current.has(target.op_id);
      if (waiting) {
        // not sent yet: it simply never goes
        commit(pendingRef.current.filter((o) => o.op_id !== target.op_id));
        obDel(target.op_id);
        const cur = itemsRef.current?.find((x) => x.id === target.id);
        if (cur) {
          const back = { ...cur, status: target.prev, data: target.kind === "paid" ? { ...cur.data, paid_at: null } : cur.data };
          setItems((xs) => xs?.map((x) => (x.id === target.id ? back : x)) ?? null);
          setHisaab((h) => (h ? shift(h, cur, back, tzRef.current) : h));
        }
      } else {
        // sent, or on its way: the inverse op follows it, in order
        const it = itemsRef.current?.find((x) => x.id === target.id);
        if (it) act(it, "restore", { status: target.prev }, { quiet: true });
      }
      setToast({ text: "Undone" });
    },
    [act, toast, commit],
  );

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);
  const toastSaving = !!toast?.op && pending.some((o) => o.op_id === toast.op!.op_id);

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
      if (it.type === "chit" && it.status === "new") act(it, "read", undefined, { quiet: true });
    },
    [act, openId],
  );

  const primary = (it: Item) => {
    if (it.type === "booking" && it.status === "cust_cancelled") return act(it, "archive");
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
      {demo && items !== null && items.length > 0 && <DemoChecklist items={items} />}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Counts. Tap one to see those items.">
        {TILES.map((t) => {
          const on = filter.status === t.view;
          return (
            <button
              key={t.view}
              type="button"
              aria-pressed={on}
              className="hisaab-tile rounded-md px-3 py-2 text-left"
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
      </div>
      {hisaab && hisaab.needs_you > 0 && filter.status !== "needs_you" && (
        <button type="button" className="mt-2 min-h-11 text-left underline decoration-2 underline-offset-4" onClick={() => setFilter({ type: "", status: "needs_you", q: "", day: "" })}>
          {hisaab.needs_you} {hisaab.needs_you === 1 ? "item needs" : "items need"} you. Show {hisaab.needs_you === 1 ? "it" : "them"}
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
            <label className="rail-h" htmlFor="g-search">
              Search
            </label>
            <input id="g-search" ref={searchRef} type="search" className="input" placeholder="Name or phone" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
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
            <p className="rail-h">When</p>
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
              {offline ? "Saved on this device. It will be sent when you are back online." : `Saving ${pending.length} ${pending.length === 1 ? "change" : "changes"}…`}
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
                // an open order or a booking request is declined with a reason, never just hidden: the customer would be left waiting
                onArchive={() => (isOpenOrder(it) || (it.type === "booking" && it.status === "pending") ? setDeclineFor(it) : act(it, "archive"))}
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
              onAct={(k, p) => (k === "decline" ? setDeclineFor(opened) : act(opened, k, p))}
              sendReply={() => {
                if (reply.trim()) {
                  act(opened, "reply", { body: reply.trim() });
                  setReply("");
                }
              }}
            />
          ) : (
            list.length > 0 && (
              <div className="desk-empty kbd-only hidden lg:block">
                <p className="text-xl font-semibold">Open an item to see it here</p>
                <p className="mt-1 text-[var(--muted)]">Choose a message on the left to read it, reply, confirm or mark it paid.</p>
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
              {presetsFor(declineFor).map((p, i) => (
                <button
                  key={p}
                  className="btn justify-start"
                  autoFocus={i === 0}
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
          {toast.op && !toast.error && toastSaving && <span className="text-sm opacity-80">Saving…</span>}
          {toast.op && !toast.error && !toastSaving && UNDO_KINDS.has(toast.op.kind) && (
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
  const custCancelled = it.type === "booking" && it.status === "cust_cancelled";
  const canPrimary = custCancelled || (it.type === "booking" && it.status === "pending") || (it.type === "chit" && (it.status === "new" || (order && it.status === "read")));
  const primaryLabel = custCancelled ? "Mark seen" : it.type === "chit" && !order ? "Mark read" : "Confirm";
  // an order nobody confirmed or paid is declined when it is closed, so its stock goes back; a booking request is declined too
  const closeLabel = isOpenOrder(it) || (it.type === "booking" && it.status === "pending") ? "Decline" : "Archive";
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
          {it.type === "booking" && it.status === "pending" && d.moving_from && <span className="block text-sm font-semibold">Change of time, from {when(d.moving_from, tz)}</span>}
          {expiry && <span className="block text-sm font-semibold text-[var(--sindoor-ink)]">{expiry}</span>}
        </button>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap items-center gap-2 text-sm text-[#4a4038]">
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
            {it.status !== "archived" && !CLOSED.has(it.status) && !custCancelled && (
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
            Reply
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
                Confirm
              </button>
            )}
            {/* payment and "done" belong to orders; a question has neither */}
            {order && (
              <>
                <button className="btn" onClick={() => onAct("paid")} disabled={!!d.paid_at}>
                  {d.paid_at ? "Paid" : "Mark paid"}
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
                Decline
              </button>
            )}
            {!openOrder && it.status !== "archived" && (
              <button className="btn" onClick={() => onAct("archive")}>
                Archive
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
          {d.moving_from && it.status === "pending" && (
            <p className="mt-2 rounded border-2 border-dashed border-[#1e1b18] p-2 text-sm">
              A change of time. Their booking on {when(d.moving_from, tz)} stays until you confirm this one, and is cancelled when you do.
            </p>
          )}
          {it.status === "cust_cancelled" && <p className="mt-2 rounded border-2 border-[var(--sindoor)] p-2">The customer cancelled this booking. The time is free again.</p>}
          {it.status === "declined" && d.decline && <p className="mt-2 text-sm">You declined it: {d.decline}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {it.status === "cust_cancelled" && (
              <button className="cta" onClick={() => onAct("archive")}>
                Mark seen
              </button>
            )}
            {it.status === "pending" && (
              <button className="cta" onClick={() => onAct("confirm")}>
                Confirm
              </button>
            )}
            {["pending", "confirmed"].includes(it.status) && (
              <button className="btn" onClick={() => onAct("decline")}>
                Decline
              </button>
            )}
            {it.status === "confirmed" && (
              <button className="btn" onClick={() => onAct("done")}>
                Mark done
              </button>
            )}
            {it.status !== "archived" && it.status !== "cust_cancelled" && (
              <button className="btn" onClick={() => onAct("archive")}>
                Archive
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
              Archive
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

/** On the demo inbox: the three demo steps as a checklist, ticked as each one is done here. */
function DemoChecklist({ items }: { items: Item[] }) {
  const [done, setDone] = useState<Record<string, boolean>>({});
  // sent from the shop and waiting here: the step's next move is in the list, not in the shop
  const [arrived, setArrived] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let saved: Record<string, boolean> = {};
    try {
      saved = JSON.parse(sessionStorage.getItem("ag-demo-done") ?? "{}");
    } catch {}
    const now: Record<string, boolean> = {
      order: items.some((i) => i.type === "chit" && i.data.kind === "order" && !!i.data.paid_at),
      // a booking the shop had to confirm, and did: a free trial confirms itself, so it does not count
      book: items.some((i) => i.type === "booking" && !i.data.auto && ["confirmed", "done"].includes(i.status)),
      ask: items.some((i) => i.type === "chit" && i.data.kind === "enquiry" && (i.data.replies ?? []).length > 0),
    };
    const next = { ...saved };
    for (const k of Object.keys(now)) if (now[k]) next[k] = true;
    try {
      sessionStorage.setItem("ag-demo-done", JSON.stringify(next));
    } catch {}
    setDone(next);
    setArrived({
      order: items.some((i) => i.type === "chit" && i.data.kind === "order"),
      book: items.some((i) => i.type === "booking" && i.status === "pending"),
      ask: items.some((i) => i.type === "chit" && i.data.kind === "enquiry"),
    });
  }, [items]);
  const left = DEMO_STEPS.filter((s) => !done[s.key]).length;
  return (
    <section className="mb-4 rounded-md border-2 border-[var(--soot)] bg-[var(--chalk)] p-3 text-[#1e1b18] sm:p-4" aria-labelledby="demo-steps-h">
      <h2 id="demo-steps-h" className="font-semibold">
        {left ? `Demo steps: ${3 - left} of 3 done` : "All 3 demo steps done"}
      </h2>
      <ol className="mt-2 grid gap-2 lg:grid-cols-3">
        {DEMO_STEPS.map((s, i) => (
          <li key={s.key} className="flex items-start gap-2">
            <span className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 border-[#1e1b18] text-sm font-semibold ${done[s.key] ? "bg-[#1e1b18] text-[#fff4e0]" : ""}`} aria-hidden="true">
              {done[s.key] ? "✓" : i + 1}
            </span>
            <span className="min-w-0 text-sm">
              <span className="block font-semibold">
                {s.title}
                <span className="sr-only">{done[s.key] ? ", done" : ", not done yet"}</span>
              </span>
              <span className="block">{s.inbox}</span>
              {!done[s.key] &&
                (arrived[s.key] ? (
                  <span className="block font-semibold">It is in the list below.</span>
                ) : (
                  <a className="tap font-semibold underline" href={s.href}>
                    {s.button}
                  </a>
                ))}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
