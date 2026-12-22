// The page for a link that leads nowhere: a mistyped WhatsApp link lands here, not on a blank framework page.
export function Lost({ title = "Page not found", line, handle }: { title?: string; line: string; handle?: string }) {
  return (
    <main className="min-h-dvh px-4 py-10" style={{ background: "linear-gradient(var(--sky-1), var(--chalk) 55%)" }}>
      <div className="mx-auto grid max-w-4xl items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,260px)]">
        <div>
          <p className="text-sm text-[var(--muted)]">Error 404</p>
          <h1 className="mast t-mast mt-1">{title}</h1>
          <p className="mt-3 max-w-prose text-lg">{line}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            {handle ? (
              <a className="cta" href={`/w/${handle}`}>
                Go to the shop&apos;s home page
              </a>
            ) : (
              <a className="cta" href="/">
                Go to the home page
              </a>
            )}
            <a className="cta cta-ghost" href="/demo">
              See a demo shop
            </a>
          </div>
        </div>
        <svg viewBox="0 0 300 330" className="lost-sign mx-auto w-full max-w-[220px]" aria-hidden="true">
          {/* a signpost with nothing written on it, leaning a little */}
          <path d="M100 318 h100 l-8 -22 h-84 z" fill="#8f8677" stroke="#1e1b18" strokeWidth="2.5" strokeLinejoin="round" />
          <g transform="rotate(-4 150 300)">
            <rect x="141" y="70" width="18" height="230" rx="3" fill="#4a4038" stroke="#1e1b18" strokeWidth="2.5" />
            <path d="M145 90 v190 M153 100 v170" stroke="#2a2420" strokeOpacity=".4" strokeWidth="1.5" />
            <g className="lost-board">
              <path d="M40 40 h208 l14 26 l-14 26 h-208 z" fill="var(--enamel-blue)" stroke="#1e1b18" strokeWidth="2.5" strokeLinejoin="round" />
              <path d="M48 48 h196 l10 18 l-10 18 h-196 z" fill="none" stroke="#fff4e0" strokeWidth="2" />
              <path d="M40 40 l18 0 l-6 9 l-12 2 z" fill="#1e1b18" fillOpacity=".55" />
              <path d="M92 66 h104" stroke="#fff4e0" strokeWidth="4" strokeLinecap="round" strokeDasharray="10 8" />
              <circle cx="56" cy="66" r="3" fill="#c9c2b4" stroke="#1e1b18" />
              <circle cx="232" cy="66" r="3" fill="#c9c2b4" stroke="#1e1b18" />
            </g>
            <path d="M141 130 q-30 18 -52 10" fill="none" stroke="#2a2420" strokeWidth="1.5" />
            {[0, 1, 2, 3].map((i) => (
              <circle key={i} cx={134 - i * 13} cy={137 + Math.sin(i) * 4} r="6" fill={i % 2 ? "var(--marigold)" : "var(--sindoor)"} stroke="#1e1b18" strokeWidth="1.2" />
            ))}
          </g>
        </svg>
      </div>
    </main>
  );
}
