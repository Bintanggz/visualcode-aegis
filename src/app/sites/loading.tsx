export default function SitesLoading() {
  return (
    <div className="mx-auto max-w-[1280px] space-y-6 px-4 py-6 lg:px-6">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <div className="h-6 w-44 animate-pulse rounded bg-[var(--bg-surface-2)]" />
          <div className="h-4 w-72 animate-pulse rounded bg-[var(--bg-surface-2)]" />
        </div>
        <div className="h-8 w-28 animate-pulse rounded-md bg-[var(--bg-surface-2)]" />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-[74px] animate-pulse rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)]"
          />
        ))}
      </div>

      <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)]">
        <div className="h-9 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]" />
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="h-11 border-b border-[var(--border-subtle)] px-4 py-3 last:border-b-0"
          >
            <div className="h-4 w-full animate-pulse rounded bg-[var(--bg-surface-2)]" />
          </div>
        ))}
      </div>
    </div>
  );
}
