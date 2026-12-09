/** The in-page loading indicator: a small spinner and a short label. LoadingSpinner is the full-screen one. */
export default function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-40 items-center justify-center gap-3 text-sm text-muted-foreground">
      <span aria-hidden="true" className="size-5 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin" />
      {label}
    </div>
  );
}
