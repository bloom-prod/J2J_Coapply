import { cn } from "@/lib/utils";
import { statusKey } from "@/lib/job-utils";

/** Application status badge. Colours come from the --status-* tokens in globals.css. */
export function StatusPill({ status, size = "md", className }: { status: string; size?: "sm" | "md"; className?: string }) {
  const label = status || "Applied";
  return (
    <span className={cn("pill", `s-${statusKey(label)}`, size === "sm" && "pill-sm", className)}>
      {label}
    </span>
  );
}
