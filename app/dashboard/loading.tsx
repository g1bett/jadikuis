export default function DashboardLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-44 rounded-lg bg-[var(--jk-paper-2)]" />
          <div className="h-3.5 w-60 rounded-md bg-[var(--jk-paper-2)]/70" />
        </div>
        <div className="h-10 w-32 rounded-xl bg-[var(--jk-paper-2)]" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="jk-card p-5 min-h-[164px] flex flex-col justify-between"
          >
            <div className="space-y-2.5">
              <div className="h-3 w-16 rounded bg-[var(--jk-paper-2)]" />
              <div className="h-4 w-3/4 rounded-md bg-[var(--jk-paper-2)]" />
              <div className="h-4 w-1/2 rounded-md bg-[var(--jk-paper-2)]/70" />
            </div>
            <div className="space-y-2">
              <div className="h-3 w-28 rounded bg-[var(--jk-paper-2)]/70" />
              <div className="h-1 w-full rounded-full bg-[var(--jk-paper-2)]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
