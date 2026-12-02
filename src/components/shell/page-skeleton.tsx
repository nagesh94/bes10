/**
 * What a page shows while the server is still building it.
 *
 * Every page here is rendered on the server against a database a round trip
 * away. Without a loading boundary, a click on the menu did nothing visible
 * until the whole next page had arrived — the old page just sat there for a
 * second, which reads as the app having frozen. With one, the menu answers at
 * once and the page fills in when its data is ready.
 *
 * Deliberately generic: a heading, a toolbar and a few rows fit every list
 * and form in the app closely enough that nothing jumps when the real page
 * lands. No text, so there is nothing to translate.
 */
export function PageSkeleton({ narrow = false }: { narrow?: boolean }) {
  return (
    <main
      aria-busy="true"
      aria-live="polite"
      className={`mx-auto ${narrow ? "max-w-[640px] px-4" : "max-w-[1280px] px-6"} pt-7 pb-14`}
    >
      <span className="sr-only">Loading…</span>
      <div className="animate-pulse" aria-hidden>
        <div className="h-7 w-56 rounded-[var(--radius-control)] bg-[var(--surface-sunken)]" />
        <div className="mt-2 h-4 w-80 max-w-full rounded-[var(--radius-control)] bg-[var(--surface-sunken)]" />

        <div className="mt-6 flex gap-3">
          <div className="h-9 w-64 max-w-full rounded-[var(--radius-control)] bg-[var(--surface-sunken)]" />
          <div className="h-9 w-28 rounded-[var(--radius-control)] bg-[var(--surface-sunken)]" />
        </div>

        <div className="mt-5 overflow-hidden rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)]">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 border-b border-[var(--line-soft)] px-4 py-4 last:border-b-0">
              <div className="h-4 w-1/4 rounded bg-[var(--surface-sunken)]" />
              <div className="h-4 w-1/5 rounded bg-[var(--surface-sunken)]" />
              <div className="ml-auto h-4 w-16 rounded bg-[var(--surface-sunken)]" />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
