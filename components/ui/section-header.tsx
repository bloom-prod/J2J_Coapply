import { cn } from "@/lib/utils";

/** Title on the left, actions on the right; wraps on narrow screens. */
export function SectionHeader({
  title,
  children,
  actions,
  className,
}: {
  title: React.ReactNode;
  /** Extra controls placed next to the title (e.g. a search box). */
  children?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("sec-header", className)}>
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="sec-title">{title}</h2>
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
