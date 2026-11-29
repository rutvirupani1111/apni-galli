// The dead-end street sign: what a mistyped WhatsApp link lands on, instead of a blank framework page.
export function Lost({ title, line, handle }: { title: string; line: string; handle?: string }) {
  return (
    <main className="min-h-dvh px-4 py-10" style={{ background: "linear-gradient(var(--sky-1), var(--chalk) 55%)" }}>
      <div className="mx-auto grid max-w-4xl items-center gap-8 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
        <svg viewBox="0 0 300 330" className="lost-sign mx-auto w-full max-w-[260px]" role="img" aria-label="Ek tedha signpost jis pe likha hai: band gali">
          {/* the post, leaning a little, in a lump of kerb */}
          <path d="M100 318 h100 l-8 -22 h-84 z" fill="#8f8677" stroke="#1e1b18" strokeWidth="2.5" strokeLinejoin="round" />
          <g transform="rotate(-4 150 300)">
            <rect x="141" y="70" width="18" height="230" rx="3" fill="#4a4038" stroke="#1e1b18" strokeWidth="2.5" />
            <path d="M145 90 v190 M153 100 v170" stroke="#2a2420" strokeOpacity=".4" strokeWidth="1.5" />
            {/* enamel board, chipped at one corner */}
            <g className="lost-board">
              <path d="M40 40 h208 l14 26 l-14 26 h-208 z" fill="var(--enamel-blue)" stroke="#1e1b18" strokeWidth="2.5" strokeLinejoin="round" />
              <path d="M48 48 h196 l10 18 l-10 18 h-196 z" fill="none" stroke="#fff4e0" strokeWidth="2" />
              <path d="M40 40 l18 0 l-6 9 l-12 2 z" fill="#1e1b18" fillOpacity=".55" />
              <text x="150" y="74" textAnchor="middle" style={{ fontFamily: "var(--f-sign)", fontSize: 30, fill: "#fff4e0" }}>
                बंद गली
              </text>
              <circle cx="56" cy="66" r="3" fill="#c9c2b4" stroke="#1e1b18" />
              <circle cx="232" cy="66" r="3" fill="#c9c2b4" stroke="#1e1b18" />
            </g>
            {/* a marigold string someone tied to it once */}
            <path d="M141 130 q-30 18 -52 10" fill="none" stroke="#2a2420" strokeWidth="1.5" />
            {[0, 1, 2, 3].map((i) => (
              <circle key={i} cx={134 - i * 13} cy={137 + Math.sin(i) * 4} r="6" fill={i % 2 ? "var(--marigold)" : "var(--sindoor)"} stroke="#1e1b18" strokeWidth="1.2" />
            ))}
          </g>
        </svg>
        <div>
          <p className="mono uppercase text-[var(--muted)]">404 · rasta nahi mila</p>
          <h1 className="mast t-mast mt-1">{title}</h1>
          <p className="mt-3 max-w-prose text-lg">{line}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            {handle && (
              <a className="cta" href={`/w/${handle}`}>
                Galli ke gate pe jao
              </a>
            )}
            <a className={handle ? "cta cta-ghost" : "cta"} href="/galli">
              Galli wall dekho
            </a>
            <a className="cta cta-ghost" href="/">
              Apni Galli
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
