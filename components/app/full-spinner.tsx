export function FullSpinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background" role="status" aria-live="polite">
      <div className="text-center">
        <div className="spinner" />
        <div className="text-sm text-muted-foreground">{label}</div>
      </div>
    </div>
  );
}
