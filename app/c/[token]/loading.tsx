// The visitor's chit or ticket, as an empty torn chit with its status steps, while it loads.
export default function Loading() {
  return (
    <main className="min-h-dvh px-4 py-8" style={{ background: "linear-gradient(var(--sky-1), var(--chalk) 45%)" }} aria-busy="true" aria-label="Chit khul rahi hai">
      <div className="mx-auto max-w-lg">
        <span className="skel inline-block h-10 w-40" />
        <div className="skel mt-6 h-12 w-2/3" />
        <ol className="mt-5 grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <li key={i} className="text-center">
              <span className="mx-auto block size-11 rounded-full border-2 border-[var(--line)]" />
              <span className="skel mx-auto mt-1 block h-3 w-12" />
            </li>
          ))}
        </ol>
        <div className="chit mt-6 space-y-3 px-5 pb-6 pt-7">
          <div className="skel h-4 w-1/3" />
          <div className="skel h-4 w-2/3" />
          <div className="skel h-4 w-1/2" />
        </div>
      </div>
    </main>
  );
}
