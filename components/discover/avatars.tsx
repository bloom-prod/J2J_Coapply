import { cn } from "@/lib/utils";

/** Overlapping initials for the members behind a role or company. */
export function Avatars({
  names,
  colors,
  max = 4,
  className,
}: {
  names: string[];
  colors: Map<string, string>;
  max?: number;
  className?: string;
}) {
  const shown = names.slice(0, max);
  const extra = names.length - shown.length;
  return (
    <span className={cn("dv-avatars", className)} aria-label={names.join(", ")} role="img">
      {shown.map((n) => (
        <span key={n} className="dv-avatar" style={{ background: colors.get(n) || "var(--sage-200)" }} aria-hidden>
          {(n.trim()[0] || "?").toUpperCase()}
        </span>
      ))}
      {extra > 0 && (
        <span className="dv-avatar dv-avatar-more" aria-hidden>
          +{extra}
        </span>
      )}
    </span>
  );
}
