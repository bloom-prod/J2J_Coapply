import { cn } from "@/lib/utils";

export type StatTone = "brand" | "calm" | "info" | "success" | "muted";

const TONE_COLOR: Record<StatTone, string | undefined> = {
  brand: undefined, // .stat-num default (pink-600)
  calm: "var(--calm-strong)",
  info: "var(--info)",
  success: "var(--success)",
  muted: "var(--status-want-fg)",
};

/** Headline number + caption. Lay several out inside a `.stats-row`. */
export function StatCard({
  value,
  label,
  tone = "brand",
  className,
}: {
  value: React.ReactNode;
  label: string;
  tone?: StatTone;
  className?: string;
}) {
  return (
    <div className={cn("stat-card", tone === "calm" && "sage", className)}>
      <div className="stat-num" style={TONE_COLOR[tone] ? { color: TONE_COLOR[tone] } : undefined}>
        {value}
      </div>
      <div className="stat-label">{label}</div>
    </div>
  );
}
