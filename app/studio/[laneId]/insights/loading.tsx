// The street strip and the table, as empty shapes, while the numbers are summed.
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Hisaab jod rahe hain">
      <h1 className="mast text-4xl">Insights</h1>
      <div className="mt-2 flex gap-2">
        <span className="btn">7 din</span>
        <span className="btn">30 din</span>
      </div>
      <p className="sign mt-6 text-2xl">Street strip</p>
      <div className="mt-3 rounded-md border-2 border-[var(--soot)] bg-[var(--paper)] p-3">
        <div className="flex h-48 items-center gap-6 overflow-hidden px-4">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skel h-[66px] w-20 shrink-0" />
          ))}
        </div>
      </div>
      <div className="mt-6 max-w-2xl space-y-3">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="skel h-6" style={{ width: `${70 + ((i * 13) % 30)}%` }} />
        ))}
      </div>
    </div>
  );
}
