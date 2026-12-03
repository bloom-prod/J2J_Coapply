import { cn } from "@/lib/utils";

/**
 * Empty or filtered-to-zero view. Always say what happened and, when there is
 * one, offer the next step through `action`.
 */
export function EmptyState({
  icon = "🌱",
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("empty", className)}>
      <div className="empty-icon" aria-hidden>
        {icon}
      </div>
      <div className="empty-title">{title}</div>
      {description && <div className="text-[13px]">{description}</div>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
