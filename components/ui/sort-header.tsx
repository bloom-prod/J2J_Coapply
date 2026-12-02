import { cn } from "@/lib/utils";

/**
 * Sortable table header cell. The click target is a real <button> and the
 * cell carries `aria-sort`, so screen readers and keyboards can sort too.
 */
export function SortHeader({
  label,
  field,
  sortField,
  sortDir,
  onSort,
  className,
  style,
}: {
  label: string;
  field: string;
  sortField: string;
  /** 1 = ascending, -1 = descending */
  sortDir: number;
  onSort: (field: string) => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  const active = sortField === field;
  const ariaSort = active ? (sortDir === 1 ? "ascending" : "descending") : "none";
  return (
    <th aria-sort={ariaSort} className={className} style={style}>
      <button type="button" className={cn("sort-btn", active && "active")} onClick={() => onSort(field)}>
        {label}
        <span aria-hidden className="sort-arrow">
          {active ? (sortDir === 1 ? "↑" : "↓") : "↕"}
        </span>
      </button>
    </th>
  );
}
