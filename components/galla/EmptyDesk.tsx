// An empty inbox that says what to do next. On the demo inbox each step is one real thing to try, in the same
// words as the home page and /demo (lib/demoSteps.ts).
// No hooks, so the demo page can render it on the server before a demo session exists.
import { DEMO_AFTER, DEMO_STEPS } from "@/lib/demoSteps";

export function EmptyDesk({ demo, handle }: { demo?: boolean; handle?: string | null }) {
  return (
    <div className="desk-empty">
      <div className="grid items-center gap-5 md:grid-cols-[minmax(0,1fr)_200px]">
        <div>
          <p className="text-2xl font-semibold leading-tight">{demo ? "Nothing here yet. Start with step 1." : "No messages yet."}</p>
          <p className="mt-2 max-w-prose">
            {demo
              ? "Each step opens a demo shop. Send something as a customer, then come back to this inbox. New items appear within 15 seconds."
              : "Orders, bookings, questions and email sign-ups from your website all arrive here. New items appear within 15 seconds."}
          </p>
        </div>
        <svg viewBox="0 0 320 170" className="mx-auto hidden w-full max-w-[200px] md:block" aria-hidden="true">
          {/* the shop's cash box on its counter, waiting */}
          <rect x="40" y="96" width="34" height="8" rx="2" fill="#7a3b1e" stroke="#1e1b18" strokeWidth="2" />
          <line x1="57" y1="96" x2="57" y2="38" stroke="#1e1b18" strokeWidth="3" strokeLinecap="round" />
          <path d="M228 96 q0 -26 22 -26 q22 0 22 26 Z" fill="#c9962e" stroke="#1e1b18" strokeWidth="2" />
          <circle cx="250" cy="66" r="4" fill="#c9962e" stroke="#1e1b18" strokeWidth="2" />
          <rect x="222" y="96" width="56" height="7" rx="2" fill="#7a5414" stroke="#1e1b18" strokeWidth="2" />
          <rect x="112" y="70" width="92" height="34" rx="3" fill="#7a3b1e" stroke="#1e1b18" strokeWidth="2" />
          <path d="M112 70 L124 48 H216 L204 70 Z" fill="#9a5230" stroke="#1e1b18" strokeWidth="2" />
          <rect x="6" y="104" width="308" height="14" fill="#a8683e" stroke="#1e1b18" strokeWidth="2" />
          <rect x="18" y="118" width="284" height="48" fill="#7a3b1e" stroke="#1e1b18" strokeWidth="2" />
        </svg>
      </div>
      {demo ? (
        <>
          <ol className="mt-6 grid gap-3 lg:grid-cols-3">
            {DEMO_STEPS.map((s, i) => (
              <li key={s.href} className="flex flex-col gap-2 rounded-md border-2 border-[var(--soot)] bg-[var(--chalk)] p-4">
                <p className="text-sm font-semibold text-[var(--muted)]">Step {i + 1}</p>
                <p className="text-lg font-semibold leading-tight">{s.title}</p>
                <p>{s.shop}</p>
                <p className="flex-1">{s.inbox}</p>
                <a href={s.href} className="btn mt-1 self-start">
                  {s.button}
                </a>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm">{DEMO_AFTER}</p>
        </>
      ) : (
        handle && (
          <p className="mt-5">
            <a href={`/w/${handle}`} target="_blank" rel="noreferrer" className="btn">
              Open your website in a new tab
            </a>
          </p>
        )
      )}
    </div>
  );
}
