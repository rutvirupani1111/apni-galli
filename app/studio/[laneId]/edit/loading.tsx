// The editor's frame (toolbar, gate, DNA panel) as shapes while the draft loads.
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Draft khul raha hai">
      <div className="-mx-4 mb-4 flex flex-wrap items-center gap-2 border-b-2 border-[var(--soot)] px-4 py-2">
        {["Reroll (R)", "Undo", "Redo", "Desktop", "Ctrl+K"].map((l) => (
          <span key={l} className="btn opacity-50">
            {l}
          </span>
        ))}
        <span className="cta ml-auto opacity-50">Publish</span>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
        <div className="grid gap-6 md:grid-cols-[minmax(0,320px)_1fr]">
          <div className="skel aspect-[4/5] w-full" />
          <div className="space-y-3">
            <div className="skel h-12 w-3/4" />
            <div className="skel h-6 w-1/2" />
            <div className="skel h-16 w-full" />
          </div>
        </div>
        <div className="space-y-2">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skel h-11" />
          ))}
        </div>
      </div>
    </div>
  );
}
