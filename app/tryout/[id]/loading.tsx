export default function TryoutLoading() {
  return (
    <div className="min-h-screen bg-[var(--jk-paper)] flex flex-col animate-pulse">
      <header className="bg-[var(--jk-surface)] border-b border-[var(--jk-line)] px-6 h-16 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[var(--jk-paper-2)]" />
          <div className="h-4 w-48 rounded-md bg-[var(--jk-paper-2)]" />
        </div>
        <div className="h-8 w-28 rounded-xl bg-[var(--jk-paper-2)]" />
      </header>

      <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-7 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 jk-card p-6 sm:p-8 space-y-5">
          <div className="flex justify-between pb-4 border-b border-[var(--jk-line)]">
            <div className="h-6 w-36 rounded-lg bg-[var(--jk-paper-2)]" />
            <div className="h-6 w-24 rounded-lg bg-[var(--jk-paper-2)]" />
          </div>
          <div className="space-y-2.5">
            <div className="h-4 w-full rounded bg-[var(--jk-paper-2)]" />
            <div className="h-4 w-5/6 rounded bg-[var(--jk-paper-2)]" />
            <div className="h-4 w-2/3 rounded bg-[var(--jk-paper-2)]/70" />
          </div>
          <div className="space-y-2.5 pt-2">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="h-14 w-full rounded-2xl bg-[var(--jk-sunken)] border border-[var(--jk-line)]"
              />
            ))}
          </div>
        </div>

        <div className="lg:col-span-4 jk-card p-5 space-y-4">
          <div className="h-4 w-28 rounded bg-[var(--jk-paper-2)]" />
          <div className="grid grid-cols-5 gap-2.5 justify-items-center">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div
                key={idx}
                className="w-10 h-10 rounded-full bg-[var(--jk-paper-2)]"
              />
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
