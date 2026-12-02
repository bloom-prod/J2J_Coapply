import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Toggleable filter chip. A real <button> with `aria-pressed`, so it is
 * keyboard reachable and announces its state (the old chips were <span>s).
 */
export interface ChipProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-pressed"> {
  active?: boolean;
}

export const Chip = React.forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  { active = false, className, type = "button", ...props },
  ref
) {
  return <button ref={ref} type={type} aria-pressed={active} className={cn("chip", active && "active", className)} {...props} />;
});
