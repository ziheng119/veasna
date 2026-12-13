"use client";

import { CSSProperties, ReactNode, useEffect, useRef, useState } from "react";
import { QueuedPatient } from "@/lib/types/patient";
import { StationId, stationLabel } from "@/constants/stations";
import { PAGE_SHELL } from "@/lib/pageLayout";
import SplitDivider, { useQueueShare } from "./SplitDivider";
import { cn } from "@/lib/utils";
import QueuePatientPicker from "./QueuePatientPicker";
import NoPatientSelected from "./NoPatientSelected";
import PatientHeader from "./PatientHeader";
import { WithFamilyNotice } from "./StationFlow";
import { useReportOpenPatient } from "@/hooks/useOpenPatients";

// Below this width the queue sits above the open patient (see the grid below).
const STACKED = "(max-width: 1023.98px)";

interface Props {
  station: StationId;
  selectedPatient: QueuedPatient | null;
  onSelectPatient: (patient: QueuedPatient | null) => void;
  // Change to make the queue reload (e.g. after the form changed the patient's stations).
  refreshKey?: number;
  // Buttons for the station's whole day (e.g. Print referrals), at the bottom of the queue column.
  actions?: ReactNode;
  // The open patient's record and forms, under the sticky patient bar.
  children: (patient: QueuedPatient) => ReactNode;
}

/**
 * A station page as one surface split by a line: the queue (tinted) on the left and the open
 * patient on the right, side by side from 1024px (tablets in landscape), each scrolling on its own.
 * The patient's column scrolls as one under a sticky patient bar; its height is kept in
 * --patient-bar so tabs inside can stick just below it, and forms keep their buttons sticky at the
 * bottom. Below 1024px the queue sits above the patient, and opening one scrolls to them.
 */
export default function StationSurface({ station, selectedPatient, onSelectPatient, refreshKey, actions, children }: Props) {
  const workRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  // How wide the open queue is, set by dragging the line between the columns.
  const [queueShare, setQueueShare, rememberQueueShare] = useQueueShare();
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const visitId = selectedPatient?.visit_id;
  // Other devices' queues show this patient as being seen while they're open here.
  useReportOpenPatient(station, visitId);
  useEffect(() => {
    const header = headerRef.current;
    if (!header || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setHeaderHeight(header.offsetHeight));
    observer.observe(header);
    return () => observer.disconnect();
  }, [visitId]);
  // Opening a patient starts at the top of their record. On a narrow screen, where their record is
  // below the queue, it is also scrolled into view, so tapping a card visibly opens them.
  useEffect(() => {
    const work = workRef.current;
    if (!visitId || !work) return;
    work.scrollTop = 0;
    if (typeof window !== "undefined" && window.matchMedia?.(STACKED).matches) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      work.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
    }
  }, [visitId]);

  return (
    // Split screen from lg: the surface fills the page edge to edge (the main layout drops its padding
    // and max width for data-station-surface), so the line between the columns is the only edge.
    // Below lg, queue above patient, it is a card.
    <div data-station-surface className={cn(PAGE_SHELL, "lg:h-full lg:min-h-[480px]")}>
      {/* The page's main heading, for screen readers: the station's name is not shown as a title. */}
      <h1 className="sr-only">{stationLabel(station)}</h1>
      {/* overflow-clip, not hidden, so the sticky patient bar and buttons still stick when the page
          itself scrolls (below lg). */}
      <div ref={gridRef} style={{ "--queue-col": `${queueShare}%` } as CSSProperties}
        className={cn("group/split grid grid-cols-1 gap-0 overflow-clip rounded-xl border border-border bg-card shadow-sm",
        "lg:h-full lg:min-h-0 lg:flex-1 lg:grid-rows-1 lg:rounded-none lg:border-0 lg:shadow-none",
        // Two columns from lg: the queue at the width it was dragged to (SplitDivider), or a narrow
        // strip while folded. Two tracks either way, so the columns glide; not while dragging.
        "lg:grid-cols-[minmax(0,var(--queue-col))_minmax(0,1fr)] lg:[&:has(>[data-queue-compact])]:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]",
        "lg:transition-[grid-template-columns] lg:duration-250 lg:ease-out lg:data-resizing:transition-none motion-reduce:transition-none")}>
        <QueuePatientPicker
          embedded
          station={station}
          onSelectPatient={onSelectPatient}
          selectedVisitId={visitId}
          refreshKey={refreshKey}
          footer={actions}
        />
        <SplitDivider gridRef={gridRef} share={queueShare} onChange={setQueueShare} onCommit={rememberQueueShare} />
        <div
          ref={workRef}
          data-tour="station-work"
          className="flex min-w-0 scroll-mt-4 flex-col lg:col-start-2 lg:row-start-1 lg:min-h-0 lg:overflow-y-auto lg:[scrollbar-gutter:stable]"
          style={{ "--patient-bar": `${headerHeight}px` } as CSSProperties}
        >
          {!selectedPatient ? (
            <NoPatientSelected embedded />
          ) : (
            <>
              <div ref={headerRef} className="sticky top-0 z-20 border-b border-border bg-card px-5 py-3">
                <PatientHeader patient={selectedPatient} />
              </div>
              {/* Here only to go along with their family: no forms, nothing to do for them here. */}
              {selectedPatient.with_family
                ? <WithFamilyNotice patient={selectedPatient} station={station} className="m-5" />
                : children(selectedPatient)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
