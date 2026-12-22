// The header and footer of Apni Galli's own pages (home, demo, examples, log in). A shop's pages have their own.
export function SiteHeader({ right, wide }: { right?: React.ReactNode; wide?: boolean }) {
  return (
    <header className={`mx-auto flex ${wide ? "max-w-7xl" : "max-w-6xl"} items-center justify-between gap-3 px-4 py-3`}>
      <a href="/" className="sign inline-flex min-h-11 items-center rounded border-2 border-[#1e1b18] name-plate px-3 text-xl leading-none" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
        Apni Galli
      </a>
      <nav aria-label="Main" className="flex items-center gap-1 sm:gap-2">
        {right ?? (
          <>
            <a className="tap px-2 font-semibold underline-offset-4 hover:underline" href="/galli">
              Examples
            </a>
            <a className="btn" href="/login">
              Log in
            </a>
          </>
        )}
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mx-auto max-w-6xl px-4 pb-10 pt-6 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-t-2 border-dashed border-[var(--line)] pt-4">
        <p>Apni Galli: free websites for small businesses.</p>
        <p className="flex flex-wrap gap-x-4">
          <a className="tap underline" href="/demo">
            Demo
          </a>
          <a className="tap underline" href="/galli">
            Examples
          </a>
          <a className="tap underline" href="/privacy">
            Privacy
          </a>
          <a className="tap underline" href="/login">
            Log in
          </a>
        </p>
      </div>
    </footer>
  );
}
