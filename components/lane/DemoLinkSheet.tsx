"use client";
// On a demo shop, WhatsApp, call and email buttons would reach nobody. They open this note instead.
import { useEffect, useRef, useState } from "react";

const WHAT: Record<string, string> = {
  whatsapp: "opens WhatsApp with a message to the shop",
  call: "calls the shop",
  email: "opens your email app with the shop's address",
  upi: "opens your UPI app to pay the shop",
};

function kindOf(el: Element): string | null {
  const tagged = el.closest<HTMLElement>("[data-demo-link]");
  if (tagged) return tagged.dataset.demoLink ?? null;
  const a = el.closest<HTMLAnchorElement>("a[href]");
  if (!a) return null;
  const h = a.getAttribute("href") ?? "";
  // a share link carries no phone number and reaches nobody in particular, so it works on a demo shop too
  if (/^https:\/\/wa\.me\/?(\?|$)/i.test(h) || (/^https:\/\/api\.whatsapp\.com\/send/i.test(h) && !/[?&]phone=/i.test(h))) return null;
  if (/^https:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(h)) return "whatsapp";
  if (/^tel:/i.test(h)) return "call";
  if (/^mailto:/i.test(h)) return "email";
  if (/^upi:/i.test(h)) return "upi";
  return null;
}

export function DemoLinkSheet() {
  const [kind, setKind] = useState<string | null>(null);
  const ok = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const on = (e: MouseEvent) => {
      const k = kindOf(e.target as Element);
      if (!k) return;
      e.preventDefault();
      back.current = (e.target as Element).closest<HTMLElement>("a, button");
      setKind(k);
    };
    document.addEventListener("click", on, true);
    return () => document.removeEventListener("click", on, true);
  }, []);

  useEffect(() => {
    if (!kind) return;
    ok.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setKind(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [kind]);

  if (!kind) return null;
  const close = () => {
    setKind(null);
    back.current?.focus();
  };
  return (
    <div className="fixed inset-0 z-[80] grid place-items-end bg-black/40 p-4 sm:place-items-center" onClick={close}>
      <div role="dialog" aria-modal="true" aria-labelledby="demo-sheet-t" className="w-full max-w-sm rounded-md border-2 border-[#1e1b18] bg-[var(--chalk)] p-5 text-[var(--soot)]" style={{ boxShadow: "var(--shadow-paper)" }} onClick={(e) => e.stopPropagation()}>
        <p id="demo-sheet-t" className="text-xl font-semibold">
          This is a sample shop
        </p>
        <p className="mt-2">On a real shop, this button {WHAT[kind] ?? "contacts the shop"}.</p>
        <button ref={ok} type="button" className="cta mt-4 w-full" onClick={close}>
          OK
        </button>
      </div>
    </div>
  );
}
