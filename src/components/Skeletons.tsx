export function DashboardSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="relative mx-auto w-full max-w-[1380px] space-y-4 px-4 pt-2 pb-6 sm:px-7"
    >
      {/* Header Banner Skeleton */}
      <header className="relative flex flex-col justify-between gap-4 pt-1 pb-1 md:flex-row md:items-end">
        <div className="min-w-0 space-y-2 md:pb-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span
              aria-hidden="true"
              className="h-7 w-[3px] shrink-0 rounded-full bg-[#3b82f6]/50"
            />
            <div className="skeleton-shimmer h-7 w-44 rounded-lg" />
            <div className="skeleton-shimmer h-4 w-16 rounded-md" />
          </div>
          <div className="skeleton-shimmer ml-3.5 h-4 w-64 rounded-md" />
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <div className="skeleton-shimmer h-10 w-36 rounded-full" />
          <div className="skeleton-shimmer h-10 w-32 rounded-full" />
        </div>
      </header>

      {/* Row 1: 3 KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="surface-card flex min-h-[118px] items-center justify-between gap-3 rounded-2xl p-4 sm:p-5"
          >
            <div className="flex min-w-0 flex-col justify-between self-stretch">
              <div className="skeleton-shimmer h-3.5 w-24 rounded-md" />
              <div className="skeleton-shimmer mt-3 h-7 w-16 rounded-lg" />
              <div className="skeleton-shimmer mt-2 h-3 w-28 rounded-md" />
            </div>
            <div
              className={`skeleton-shimmer h-14 w-14 shrink-0 ${
                idx === 0 ? 'rounded-full' : 'rounded-xl'
              }`}
            />
          </div>
        ))}
      </section>

      {/* Row 2: Readiness (7 cols) & Practice Workspaces (5 cols) */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="surface-card flex min-w-0 flex-col justify-between gap-5 rounded-2xl p-5 lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-2">
                <div className="skeleton-shimmer h-4 w-44 rounded-md" />
                <div className="skeleton-shimmer h-3 w-28 rounded-md" />
              </div>
              <div className="space-y-2 sm:flex sm:flex-col sm:items-end">
                <div className="skeleton-shimmer h-6 w-20 rounded-md" />
                <div className="skeleton-shimmer h-3 w-24 rounded-md" />
              </div>
            </div>
            <div className="skeleton-shimmer mt-4 h-2 w-full rounded-full" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] p-3"
              >
                <div className="flex items-center gap-2">
                  <div className="skeleton-shimmer h-5 w-5 rounded-md" />
                  <div className="skeleton-shimmer h-3.5 w-16 rounded-md" />
                </div>
                <div className="skeleton-shimmer h-1.5 w-full rounded-full" />
              </div>
            ))}
          </div>
        </section>

        <section className="surface-card flex flex-col gap-3.5 rounded-2xl p-5 lg:col-span-5">
          <div className="skeleton-shimmer h-4 w-36 rounded-md" />
          <div className="space-y-2.5">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="flex h-14 w-full flex-col justify-center gap-2 rounded-xl border border-[var(--border-hairline)] px-3.5"
              >
                <div className="skeleton-shimmer h-3.5 w-40 rounded-md" />
                <div className="skeleton-shimmer h-2.5 w-56 max-w-full rounded-md" />
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export function ExamWorkspaceSkeleton() {
  return (
    <div role="status" aria-busy="true" className="max-w-4xl space-y-3.5 py-0.5">
      <div className="skeleton-shimmer h-4 w-52 rounded-md" />
      <div className="space-y-2">
        <div className="skeleton-shimmer h-3.5 w-full rounded-md" />
        <div className="skeleton-shimmer h-3.5 w-[90%] rounded-md" />
        <div className="skeleton-shimmer h-3.5 w-[64%] rounded-md" />
      </div>
      <div className="skeleton-shimmer h-8 w-full max-w-md rounded-lg" />
      <div className="flex items-center gap-2 pt-1">
        <div className="skeleton-shimmer h-7 w-28 rounded-md" />
        <div className="skeleton-shimmer h-7 w-24 rounded-md" />
      </div>
    </div>
  );
}

export function ExamDockSkeleton() {
  return (
    <div role="status" aria-busy="true" className="max-w-4xl space-y-3 py-0.5">
      <div className="skeleton-shimmer h-4 w-48 rounded-md" />
      <div className="space-y-2">
        <div className="skeleton-shimmer h-3.5 w-full rounded-md" />
        <div className="skeleton-shimmer h-3.5 w-[86%] rounded-md" />
        <div className="skeleton-shimmer h-3.5 w-[58%] rounded-md" />
      </div>
    </div>
  );
}
