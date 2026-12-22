// Skeletons in the exact shape of what replaces them: a torn chit row, a notched ticket stub, the tin Hisaab
// tiles. Same padding, same line boxes (a non-breaking space keeps each line's height), so nothing moves when
// the real rows arrive. No hooks: route loading files render these on the server.

const Line = ({ w, className = "" }: { w: string; className?: string }) => (
  <p className={className}>
    <span className="skel inline-block h-3 align-middle" style={{ width: w }} />
    &nbsp;
  </p>
);

export function RowSkeleton({ stub, i = 0 }: { stub?: boolean; i?: number }) {
  return (
    <li className="relative" aria-hidden="true">
      <div className={`relative flex gap-3 rounded-md border-2 border-[#1e1b18] bg-[var(--paper)] py-3 ${stub ? "px-4" : "px-4"}`}>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2">
            <span className="skel inline-block h-4 w-12" />
            <span className="skel inline-block h-4" style={{ width: `${32 + ((i * 17) % 28)}%` }} />
            &nbsp;
          </p>
          <Line w={`${55 + ((i * 23) % 30)}%`} className="mt-0.5 text-sm" />
          <Line w="5.5rem" className="mt-1 text-xs" />
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className="skel inline-block h-[22px] w-14" style={{ transform: "rotate(-4deg)" }} />
          <span className="skel inline-block size-11" />
        </div>
      </div>
    </li>
  );
}

export function RowsSkeleton({ n = 5 }: { n?: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <RowSkeleton key={i} i={i} stub={i % 3 === 1} />
      ))}
    </>
  );
}

const TILE_LABELS = ["Today's bookings", "Unanswered questions", "Orders to make", "Paid today"];

/** The whole desk while the server is still fetching it: Hisaab tiles, the filter rail, and rows. */
export function GallaSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the inbox">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(4,1fr)_auto]">
        {TILE_LABELS.map((l) => (
          <div key={l} className="tin rounded-md px-3 py-2" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
            <span className="block text-sm font-semibold leading-tight">{l}</span>
            <span className="mt-1 block text-3xl font-semibold leading-none">
              <span className="skel inline-block h-7 w-8 align-middle" />
              &nbsp;
            </span>
          </div>
        ))}
        <div className="col-span-2 h-14 sm:col-span-1 sm:w-16" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[200px_minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="rail hidden h-80 lg:block" />
        <ul className="flex flex-col gap-2">
          <RowsSkeleton />
        </ul>
        <div className="desk-empty hidden h-64 lg:block" />
      </div>
    </div>
  );
}
