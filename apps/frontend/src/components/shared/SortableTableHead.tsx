"use client";

import { ReactNode, useEffect, useRef } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TableSort<K extends string> {
  key: K;
  direction: "asc" | "desc";
}

export interface SortableColumn<K extends string> {
  key: K;
  label: string;
  // A Tailwind width class for the column (e.g. "w-[8%]").
  width?: string;
  // Shown on hover, after "Sort by …" (e.g. what the column means).
  hint?: string;
}

// 30% less rounded than the header buttons' usual rounded-md.
const HEADER_RADIUS = "rounded-[calc((var(--radius)_-_2px)*0.7)]";
export const TABLE_HEADER_TEXT = "uppercase text-left text-xs font-medium text-muted-foreground tracking-wider";

/**
 * A table's column headers, stuck to the top of its scrolling box, each a button that sorts by
 * that column (clicking the sorted one reverses it). Used by the Patient List and the pharmacy's
 * medication table. Give the scrolling box `scroll-below-head` and the refs from useStickyTableHead.
 */
export function SortableTableHead<K extends string>({ columns, sort, onSort, headRef, trailing, dense = false }: {
  columns: SortableColumn<K>[];
  sort: TableSort<K>;
  onSort: (key: K) => void;
  headRef?: React.Ref<HTMLTableSectionElement>;
  // Header cells after the sortable ones (e.g. Actions).
  trailing?: ReactNode;
  // Less side padding, to line up with body cells padded px-3 (the first column stays at pl-6).
  dense?: boolean;
}) {
  return (
    <thead ref={headRef} className="bg-muted sticky top-0 z-10">
      <tr>
        {columns.map(({ key, label, width, hint }, index) => {
          const active = sort.key === key;
          // Points the way the values grow: down for A to Z (ascending), up for Z to A.
          const Arrow = sort.direction === "asc" ? ArrowDown : ArrowUp;
          return (
            <th
              key={key}
              aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}
              className={cn(width, "py-1.5", index === 0 ? "pl-4 pr-3" : dense ? "px-1" : "px-3")}
            >
              <button
                type="button"
                onClick={() => onSort(key)}
                title={active ? "Reverse order" : `Sort by ${label}${hint ? ` (${hint})` : ""}`}
                className={cn(
                  TABLE_HEADER_TEXT,
                  HEADER_RADIUS,
                  "flex w-full cursor-pointer items-center gap-1 px-2 py-1.5 transition-[color,background-color,box-shadow] duration-200",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  // The sorted column stands out: raised, darker and bolder, with a coloured arrow.
                  active
                    ? "bg-background font-semibold text-foreground shadow-sm ring-1 ring-border"
                    : "hover:bg-background/60 hover:text-foreground",
                )}
              >
                {/* Wraps at spaces rather than being cut off; columns are sized to fit the longest word. */}
                <span className="min-w-0 leading-tight">{label}</span>
                {/* Space is kept for the arrow on every column, so headers don't shift when sorting.
                    Keyed on the direction so the arrow replays its entrance when it flips. */}
                <Arrow key={active ? sort.direction : "idle"} aria-hidden="true"
                  className={cn("size-3.5 shrink-0", active ? "text-primary animate-in fade-in zoom-in-50 duration-200 motion-reduce:animate-none" : "invisible")} />
              </button>
            </th>
          );
        })}
        {trailing}
      </tr>
    </thead>
  );
}

/**
 * The scrollbar starts under the column headers (globals.css .scroll-below-head): their height,
 * kept up to date, moves the top of the scrollbar's track down.
 */
export function useStickyTableHead() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLTableSectionElement>(null);
  useEffect(() => {
    const scroller = scrollRef.current, head = headRef.current;
    if (!scroller || !head || typeof ResizeObserver === "undefined") return;
    const update = () => scroller.style.setProperty("--table-head", `${head.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(head);
    return () => observer.disconnect();
  }, []);
  return { scrollRef, headRef };
}
