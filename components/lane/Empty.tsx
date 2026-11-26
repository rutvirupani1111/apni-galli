// Empty buildings, drawn: a bare rack, a wiped chalk board, an empty hook rail, a cork wall with one blank
// note. Each says plainly what is missing and what the visitor can still do. No hooks: server-rendered.
import type { ReactNode } from "react";

function Frame({ art, title, line, children }: { art: ReactNode; title: string; line: string; children?: ReactNode }) {
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[220px_1fr]">
      <div className="mx-auto w-full max-w-[220px]" aria-hidden="true">
        {art}
      </div>
      <div>
        <p className="sign text-2xl leading-tight">{title}</p>
        <p className="mt-1 max-w-prose text-[var(--muted)]">{line}</p>
        {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
      </div>
    </div>
  );
}

/** Shopfront Window with nothing on the rack yet. */
export function EmptyRack({ children }: { children?: ReactNode }) {
  return (
    <Frame
      title="Khidki abhi khaali hai"
      line="Owner ne abhi koi kaam ya saaman nahi lagaya. Naya maal lagte hi yahan cover dikhenge."
      art={
        <svg viewBox="0 0 220 150">
          <rect x="6" y="18" width="208" height="10" rx="3" fill="#7a3b1e" stroke="#1e1b18" strokeWidth="2" />
          {[22, 88, 154].map((x, i) => (
            <g key={x} transform={`translate(${x} 34) rotate(${(i - 1) * 3} 22 50)`}>
              <path d="M22 -6 v6" stroke="#1e1b18" strokeWidth="2" />
              <rect width="44" height="88" fill="none" stroke="#1e1b18" strokeWidth="2" strokeDasharray="6 4" />
              <path d="M8 74 h28" stroke="var(--line)" strokeWidth="3" />
            </g>
          ))}
          <path d="M6 140 h208" stroke="#1e1b18" strokeWidth="2" />
        </svg>
      }
    >
      {children}
    </Frame>
  );
}

/** Menu Board wiped clean for the day. */
export function EmptyBoard({ children }: { children?: ReactNode }) {
  return (
    <Frame
      title="Board abhi khaali hai"
      line="Aaj ka menu abhi chalk se likha nahi gaya. Kuch khaas chahiye to chit bhejo."
      art={
        <svg viewBox="0 0 220 150">
          <rect x="10" y="6" width="200" height="132" rx="4" fill="#24302b" stroke="#3b2a12" strokeWidth="10" />
          {/* a wiped smear and one chalk line still left on the board */}
          <path d="M34 54 q40 -14 80 0 t80 -4" fill="none" stroke="#fff4e0" strokeOpacity=".12" strokeWidth="16" strokeLinecap="round" />
          <path d="M40 98 h44" stroke="#fff4e0" strokeOpacity=".55" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="9 2 14 3" />
          <path d="M96 98 h22" stroke="#ffd23f" strokeOpacity=".6" strokeWidth="2.2" strokeLinecap="round" />
          <rect x="150" y="118" width="26" height="8" rx="2" fill="#fff4e0" transform="rotate(-8 163 122)" />
        </svg>
      }
    >
      {children}
    </Frame>
  );
}

/** Chai Counter with no services hung on the rail. */
export function EmptyHooks({ children }: { children?: ReactNode }) {
  return (
    <Frame
      title="Abhi koi slot nahi khula"
      line="Owner ne booking ke liye koi service nahi lagayi. Neeche chit likh do, woh khud batayenge kab milna hai."
      art={
        <svg viewBox="0 0 220 110">
          <rect x="0" y="0" width="220" height="110" rx="6" fill="#5a3a1a" stroke="#1e1b18" strokeWidth="2" />
          <rect x="8" y="18" width="204" height="9" rx="4.5" fill="#d9b45a" stroke="#1e1b18" strokeWidth="1.5" />
          {[24, 64, 104, 144, 184].map((x) => (
            <g key={x} transform={`translate(${x} 22)`}>
              <path d="M0 0 v12 q0 8 8 8" fill="none" stroke="#1e1b18" strokeWidth="5" strokeLinecap="round" />
              <path d="M0 0 v12 q0 8 8 8" fill="none" stroke="#d9b45a" strokeWidth="3" strokeLinecap="round" />
            </g>
          ))}
          <circle cx="190" cy="84" r="11" fill="#c9962e" stroke="#7a5414" strokeWidth="1.5" />
          <circle cx="190" cy="84" r="7" fill="none" stroke="#f3d27a" />
        </svg>
      }
    >
      {children}
    </Frame>
  );
}

/** Noticeboard with only one blank note pinned. */
export function EmptyNotes() {
  return (
    <div className="relative flex flex-col items-start gap-3 sm:flex-row sm:items-center">
      <svg viewBox="0 0 120 100" className="w-32 shrink-0 -rotate-3" aria-hidden="true">
        <rect x="10" y="12" width="100" height="80" fill="#fff4e0" stroke="#1e1b18" strokeWidth="1.5" />
        <path d="M24 44 h60 M24 58 h44" stroke="var(--line)" strokeWidth="3" strokeLinecap="round" />
        <circle cx="60" cy="14" r="6" fill="var(--sindoor)" stroke="#1e1b18" strokeWidth="1.5" />
      </svg>
      <div className="rounded bg-[var(--paper)] p-3 text-[#1e1b18]">
        <p className="sign text-xl">Abhi koi note nahi lagi</p>
        <p className="text-sm">Links, offers aur khabar yahan pin hongi. Tab tak Rooftop pe seedha baat karo.</p>
      </div>
    </div>
  );
}
