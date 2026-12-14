"use client";

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageCard } from "@/components/shared/PageCard";
import { QueuedPatient } from "@/lib/types/patient";
import { getQueue, CLINIC_TODAY } from "@/lib/api/queue/getQueue";
import { completeQueueVisit } from "@/lib/api/queue/completeQueueVisit";
import { completeStation } from "@/lib/api/queue/stations";
import { StationId, stationLabel, stationPageHref } from "@/constants/stations";
import TbBadge, { tbCardClass } from "./TbBadge";
import FamilyBadge from "./FamilyBadge";
import StickerTag, { findSticker, stickerLabel, useStickerColours } from "./StickerTag";
import { stationMoveMessage } from "@/lib/family";
import { ENTER_FAST, LIFT } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { Collapse, FamilyBlocks, GroupFamiliesPanel, groupingCardClass, toBlocks, useFamilyGrouping } from "./FamilyGrouping";
import ClearTbButton from "./ClearTbButton";
import DisabledActionHint from "./DisabledActionHint";
import { TB_ROUTE_LOCKED_HINT, isTbFlagged } from "@/constants/tb";
import EditStationsDialog from "./EditStationsDialog";
import { STATION_ICONS, STATION_INK, StationTitle } from "./StationBadge";
import { useUserStore } from "@/stores/useUserStore";
import { can, canEditSavedData } from "@/lib/permissions";
import { Check, ChevronRight, ChevronsLeft, ChevronsRight, CircleCheck, History, Hourglass, ListChecks, X, Users } from "lucide-react";
import { useStationFlow } from "./StationFlow";
import toast from "react-hot-toast";
import { useLiveList } from "@/hooks/useLiveList";
import { useConfirm } from "@/hooks/useConfirm";

import QueueSortControl from "./QueueSortControl";
import { useQueueSort } from "@/hooks/useQueueSort";
import { sortQueuePatients } from "@/lib/queueSort";
import BeingSeenBadge from "./BeingSeenBadge";
import { useRealtimeStore } from "@/stores/useRealtimeStore";

interface QueuePatientPickerProps {
  // The queue shown is only the patients currently waiting at this station.
  station: StationId;
  onSelectPatient: (patient: QueuedPatient | null) => void;
  selectedVisitId?: number;
  // Change this value to make the queue reload (e.g. after another panel edits a visit's stations).
  refreshKey?: number;
  // Drawn as one side of a page surface (no card of its own): a tinted column whose edge is the
  // line between the queue and the open patient.
  embedded?: boolean;
  // Page buttons for the station's whole day (e.g. Print referrals), in a bar at the bottom of the
  // column, level with the open patient's form buttons. Folded, they show as icons only.
  footer?: ReactNode;
}

// The actions on a queue card (Clear TB, Next, Send to, Discharge): stacked down the card's right
// edge, each an icon and its label on one line, so the card stays as tall as the patient's details.
// On touch screens each is 40px tall, to be easy to tap.
const CARD_ACTION = "h-8 w-full justify-start gap-1.5 px-2 text-xs font-normal pointer-coarse:h-10";

export default function QueuePatientPicker({
  station,
  onSelectPatient,
  selectedVisitId,
  refreshKey,
  embedded = false,
  footer,
}: QueuePatientPickerProps) {
  const { confirm, dialog } = useConfirm();
  const { mode, setMode } = useQueueSort(station);
  // Patients open at this station on any device: their cards say they're being seen.
  const openPatients = useRealtimeStore((state) => state.openPatients);
  const token = useUserStore((state) => state.user?.token);
  // Next, Send to and Discharge move patients: "Edit today's queue". Without it they are not shown.
  const canMove = useUserStore((state) => canEditSavedData(state.user));
  // "Past visits" on a returning patient's card opens their earlier visits: "See past visits".
  const seesPastVisits = useUserStore((state) => can(state.user, "view_past_visits"));
  // Present on station pages (not Registration): Next saves the open form first, and the order is shared.
  const flow = useStationFlow();

  const stickerColours = useStickerColours();
  const [editingPatient, setEditingPatient] = useState<QueuedPatient | null>(null);

  const load = useCallback(async (signal: AbortSignal): Promise<QueuedPatient[]> => {
    if (!token) return [];
    return getQueue(CLINIC_TODAY, token, station, signal);
  }, [token, station]);
  const { data: patients, refresh: loadQueue, loaded } = useLiveList(load);

  // Opening this page with ?visit=<id> (e.g. from the clinic search in the top bar) selects that visit once this
  // station's queue has loaded. The parameter is then removed so a reload does not reselect it.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedVisitId = Number(searchParams.get("visit")) || null;
  useEffect(() => {
    if (!requestedVisitId || !loaded || !token) return;
    const requested = patients.find((patient) => patient.visit_id === requestedVisitId);
    if (requested) onSelectPatient(requested);
    else toast(`That patient is no longer waiting at ${stationLabel(station)}.`);
    // Other parameters stay for the opened form (e.g. signReferral, read by the Consult notes).
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete("visit");
    router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
  }, [requestedVisitId, loaded, token, patients, onSelectPatient, router, pathname, station, searchParams]);

  // Bring the selected patient into view however they were chosen (clinic search, link, click).
  useEffect(() => {
    if (!selectedVisitId || typeof document === "undefined") return;
    document.querySelector(`[data-visit-id="${selectedVisitId}"]`)
      ?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [selectedVisitId]);

  useEffect(() => {
    if (refreshKey !== undefined) void loadQueue();
  }, [loadQueue, refreshKey]);

  // The open patient leaving this queue without this device moving them on (another device sent them
  // on, finished or discharged them): StationFlow saves what was typed for them, closes their forms
  // and says where they went. Moves made here are remembered so they never count.
  const ownMoves = useRef(new Set<number>());
  const seen = useRef<{ key: string; patients: Map<number, QueuedPatient> } | null>(null);
  const openVisit = useRef(selectedVisitId);
  openVisit.current = selectedVisitId;
  const listKey = station;
  useEffect(() => {
    if (!loaded) return;
    const previous = seen.current;
    const now = new Map(patients.map((patient) => [patient.visit_id, patient]));
    seen.current = { key: listKey, patients: now };
    if (!flow || !selectedVisitId || previous?.key !== listKey || now.has(selectedVisitId)) return;
    const left = previous.patients.get(selectedVisitId);
    if (!left || ownMoves.current.has(selectedVisitId)) return;
    void flow.patientLeft(left, () => openVisit.current === left.visit_id);
  }, [loaded, patients, listKey, flow, selectedVisitId]);
  // Opening a patient replaces the note about the one who left.
  const clearDeparture = flow?.clearDeparture;
  useEffect(() => {
    if (selectedVisitId) clearDeparture?.();
  }, [selectedVisitId, clearDeparture]);

  // Station after this one for the patient, or null when this is their last.
  const nextStation = (patient: QueuedPatient): StationId | null => {
    const pending = (patient.stations ?? []).filter((s) => !s.completed).map((s) => s.station);
    return pending[pending.indexOf(station) + 1] ?? null;
  };

  // Next for a patient whose work at this station isn't saved: asks first, as Save & next would
  // refuse. Resolves to whether to go ahead.
  const confirmUnfinished = (patient: QueuedPatient) => {
    if (patient.station_done || patient.family_waiting || patient.with_family) return Promise.resolve(true);
    const name = patient.english_name || "this patient";
    const here = stationLabel(station);
    return confirm({
      title: `Send ${name} on without finishing ${here}?`,
      description: station === "pharmacy"
        ? "They still have prescriptions waiting to be dispensed. Send them on only if they declined them."
        : `What ${here} needs isn't all saved for them yet. Send them on only if they declined or it doesn't apply.`,
      confirmLabel: "Send on anyway",
      destructive: false,
    });
  };

  const handleCompleteStation = async (patient: QueuedPatient) => {
    if (!token) return;

    try {
      // The open patient's form asks itself (e.g. Triage sections not saved), as it knows what is
      // typed; anyone else is asked about when their work here isn't saved ("Done here" not shown).
      // Then anything typed into the open form is saved. Cancelling or a failed save keeps them here.
      const isOpen = selectedVisitId === patient.visit_id;
      if (isOpen ? flow && !(await flow.confirmLeave(patient.visit_id)) : !(await confirmUnfinished(patient))) return;
      if (flow && !(await flow.saveDrafts(patient.visit_id))) return;
      ownMoves.current.add(patient.visit_id);
      const move = await completeStation(patient.visit_id, station, token);
      move.family_moved.forEach((member) => ownMoves.current.add(member.visit_id));
      const left = [patient.visit_id, ...move.family_moved.map((member) => member.visit_id)];
      // A patient waiting for family is still here, so stays selected.
      if (selectedVisitId && !move.held && left.includes(selectedVisitId)) {
        onSelectPatient(null);
      }
      toast.success(stationMoveMessage(patient.english_name || "Patient", move));
    } catch (err) {
      console.error("Failed to complete station:", err);
      toast.error(err instanceof Error ? err.message : "Failed to complete station");
    } finally {
      await loadQueue();
    }
  };

  const handleRemovePatient = async (patient: QueuedPatient) => {
    if (!token) return;
    if (!await confirm({
      title: `Discharge ${patient.english_name || "this patient"}?`,
      description: "They leave today's queue at every station. Their saved records stay.",
      confirmLabel: "Discharge",
    })) return;

    try {
      ownMoves.current.add(patient.visit_id);
      await completeQueueVisit(patient.visit_id, token);
      if (selectedVisitId === patient.visit_id) {
        onSelectPatient(null);
      }
      await loadQueue();
    } catch (err) {
      console.error("Failed to remove patient from queue:", err);
      toast.error(err instanceof Error ? err.message : "Failed to remove patient from queue");
    }
  };

  // A returning patient's earlier visits, on Patient Details. Anything typed into their open form is
  // saved first, as with Next; Back there returns to this queue with the patient selected again.
  const openPastVisits = async (patient: QueuedPatient) => {
    if (flow && !(await flow.saveDrafts(patient.visit_id))) return;
    const from = stationPageHref(station, patient.visit_id);
    router.push(`/patient-details?id=${patient.patient_id}&from=${encodeURIComponent(from)}`);
  };

  // A cleared patient who is still waiting here stays selected, without the red marker.
  const handleTbCleared = async (patient: QueuedPatient, currentStation: StationId | null) => {
    if (selectedVisitId === patient.visit_id) {
      onSelectPatient(currentStation === station ? { ...patient, tb_flagged: false, tb_status: "cleared" } : null);
    }
    await loadQueue();
  };

  // "Group families", as on Registration: while on, cards are dragged onto each other or out of
  // their box, each drop shown at once; turning it off saves.
  const groupState = useFamilyGrouping(patients, token, loadQueue);
  const { grouping } = groupState;

  // The whole queue stays open beside the open patient, so names stay readable. << folds it to a
  // narrow strip (numbers and names, nothing to press) for more room; >> unfolds it. The choice is
  // kept between patients.
  const [unfolded, setUnfolded] = useState(true);
  const compact = !!selectedVisitId && !unfolded && !grouping;

  // Finding a patient is the top bar's clinic search (SearchBar), which opens them here.
  const sortedPatients = useMemo(() => sortQueuePatients(patients, mode), [patients, mode]);
  // While grouping, the list shows the families as they will be saved.
  const blocks = toBlocks(grouping ? sortQueuePatients(groupState.shown, mode) : sortedPatients);
  const listRef = useRef<HTMLDivElement>(null);

  // "Save & next" on this page opens the next patient in the order shown here.
  useEffect(() => {
    flow?.registerQueue(sortedPatients, loadQueue);
  }, [flow, sortedPatients, loadQueue]);

  // Waiting means not yet seen: the open patient isn't counted, nor family members only going along
  // with their family here (they aren't seen here).
  const waiting = patients.filter((patient) => patient.visit_id !== selectedVisitId && !patient.with_family).length;

  return (
    <PageCard
      // Folded, the strip is narrow: the station's name alone, so it stays on one line.
      title={<StationTitle station={station} mark={!compact}>{stationLabel(station)}{!compact && " Queue"}</StationTitle>}
      tour="station-queue"
      // Set apart from the forms beside it: a bolder border, tinted with the app colour, and a lift.
      className={embedded
        ? "rounded-none border-0 border-b bg-muted/40 shadow-none lg:min-h-0 lg:max-h-full lg:border-b-0 lg:border-r"
        : "xl:col-span-4 border-2 border-primary/25 shadow-md"}
      data={{ "data-queue-compact": compact ? "" : undefined }}
      footer={footer && (
        <div className={cn("-mb-5 mt-auto flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border py-3", compact ? "px-4" : "px-6")}>
          {footer}
        </div>
      )}
      headerClassName={cn("transition-[padding] duration-250 ease-out motion-reduce:transition-none", compact && "px-4")}
      contentClassName={cn("px-6 pt-3 pb-4 transition-[padding] duration-250 ease-out motion-reduce:transition-none", compact && "px-4 pt-4", embedded && "lg:min-h-0 lg:flex-1 lg:overflow-y-auto")}
      action={
        <span className="flex shrink-0 items-center gap-1.5">
          {/* Slides away when folded, leaving the name and >>. */}
          <span className={cn(
            "flex items-center gap-1.5 overflow-hidden transition-[max-width,opacity] duration-200 ease-out motion-reduce:transition-none",
            compact ? "max-w-0 opacity-0" : "max-w-48 opacity-100",
          )}>
            <Badge variant="inactive" className="whitespace-nowrap">{waiting} waiting</Badge>
          </span>
          {!!selectedVisitId && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 animate-in fade-in zoom-in-75 duration-150 pointer-coarse:size-9"
              aria-expanded={!compact}
              aria-label={compact ? "Show queue" : "Fold queue"}
              title={compact ? "Show queue" : "Fold queue"}
              disabled={grouping}
              onClick={() => setUnfolded(compact)}
            >
              {compact ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
            </Button>
          )}
        </span>
      }
      headerExtra={
        <>
        {/* Folded: what the strip is showing, in place of the controls. */}
        <Collapse open={compact}>
          <span className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="rounded-full border border-border bg-background px-2 py-0.5 font-medium text-foreground">
              {mode === "arrival" ? "By arrival time" : "By queue number"}
            </span>
            <span>{waiting} waiting</span>
          </span>
        </Collapse>
        <Collapse open={!compact}>
        <span className="mt-4 block space-y-3">
          <QueueSortControl mode={mode} onChange={setMode} />
          {canMove && <GroupFamiliesPanel state={groupState} disabled={patients.length === 0} />}
        </span>
        </Collapse>
        </>
      }
    >
      {sortedPatients.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {`No patients waiting at ${stationLabel(station)}.`}
        </p>
      ) : (
        <FamilyBlocks
          blocks={blocks}
          state={groupState}
          listRef={listRef}
          className={cn("min-h-full pt-1", compact ? "space-y-4" : "space-y-3")}
          renderCard={(patient, inFamilyBox, isNew) => {
          const isSelected = selectedVisitId === patient.visit_id;
          const next = nextStation(patient);
          const tbFlagged = !!patient.tb_flagged;
          // Flagged now or cleared: a TB patient only goes to Consult (the server refuses route edits).
          const routeLocked = isTbFlagged(patient.tb_status);
          // Here only to go along with their family: nothing to do here, they move on with them.
          const withFamily = !!patient.with_family;
          // At the last station, Discharge waits until its work is saved ("Done here").
          const dischargeLocked = !withFamily && !next && !patient.station_done;
          const sticker = findSticker(stickerColours, patient.sticker_colour);
          // Folded, or grouping: only the patient is shown, nothing to press.
          const bare = compact || grouping;
          // Secondary text, darker on the tinted selected card so it stays readable (4.5:1).
          const subtle = isSelected ? "text-foreground/75" : "text-muted-foreground";
          return (
            <div
              key={`${patient.visit_id}-${patient.queue_no}`}
              data-visit-id={patient.visit_id}
              data-flip-id={patient.visit_id}
              data-drop-id={grouping ? patient.patient_id : undefined}
              onPointerDown={grouping ? (event) => groupState.onPointerDown(event, patient.patient_id) : undefined}
              onClick={(event) => {
                // The native buttons handle their own actions; all remaining card space selects.
                if (!grouping && !(event.target as Element).closest("button")) onSelectPatient(patient);
              }}
              className={cn(
                "rounded-lg border",
                compact ? "p-2" : "p-3",
                isNew && ENTER_FAST,
                grouping ? groupingCardClass(groupState, patient.patient_id, inFamilyBox) : `cursor-pointer ${LIFT}`,
                tbFlagged
                  ? tbCardClass(isSelected)
                  : isSelected
                    ? "border-primary bg-primary/10"
                    : "border-border bg-card hover:bg-accent",
              )}
            >
              {/* On a very narrow card the actions drop under the name rather than squeezing it. */}
              <div className="flex flex-wrap items-center gap-2">
              {/* Named by what it shows (number, name, arrival, next station), so screen readers hear
                  all of it and voice control can use the words on the card. */}
              <button
                type="button"
                aria-pressed={isSelected}
                disabled={grouping}
                onClick={() => onSelectPatient(patient)}
                className={cn("flex min-w-[8rem] flex-1 items-start rounded-md text-left disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card", compact ? "min-w-0 gap-2" : "gap-3")}
              >
                {/* Queue number first and large: it is what staff call out. */}
                <span className="flex shrink-0 flex-col items-center gap-1">
                  <span className="relative flex">
                    <span
                      data-queue-no
                      // Like Registration's queue: brand blue at 14%, solid blue on the open patient.
                      className={`min-w-[3.25rem] rounded-md px-2 py-1 text-center text-2xl font-bold leading-none tabular-nums ${
                        tbFlagged
                          ? "bg-tb text-white"
                          : isSelected ? "bg-primary text-primary-foreground" : "bg-primary/14 text-primary"
                      }`}
                    >
                      {patient.queue_no}
                    </span>
                    <StickerTag sticker={sticker} pinned />
                    {sticker && <span className="sr-only">{stickerLabel(sticker)}</span>}
                  </span>
                  {tbFlagged && <TbBadge />}
                  {patient.family && <FamilyBadge family={patient.family} />}
                </span>
                <span className={cn("min-w-0 flex-1 border-l border-border", compact ? "pl-2" : "pl-3")}>
                  <span title={compact ? patient.english_name || undefined : undefined} className={cn("block font-medium text-foreground", compact ? "truncate text-sm" : "break-words")}>{patient.english_name || "Unknown name"}</span>
                  {/* Shown folded too: it is what ushers check before calling a number. */}
                  <BeingSeenBadge open={openPatients.filter((open) => open.visitId === patient.visit_id && open.station === station)} className="mt-1" />
                  <Collapse open={!compact}>
                  {patient.khmer_name?.trim() && <span className={cn("block break-words text-sm", subtle)}>{patient.khmer_name}</span>}
                  <span className={cn("mt-1 block text-xs", subtle)}>{patient.station_arrival_time ? `Arrived ${patient.station_arrival_time}` : `Registered ${patient.timestamp}`}</span>
                  {/* The next station's icon in its own colour, as on its page and badges. */}
                  <span className={cn("mt-0.5 flex items-center gap-1 text-xs", subtle)}>
                    {next ? <>{(() => { const Icon = STATION_ICONS[next]; return <Icon className={cn("size-3.5 shrink-0", STATION_INK[next])} aria-hidden="true" />; })()}Next: {stationLabel(next)}</> : withFamily ? "No stations left" : "Last station"}
                  </span>
                  {withFamily ? (
                    <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                      <Users className="size-3.5" aria-hidden="true" /> Accompanying family member
                    </span>
                  ) : patient.family_waiting ? (
                    <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-warning-tint px-2 py-0.5 text-xs font-medium text-warning-ink">
                      <Hourglass className="size-3.5" aria-hidden="true" /> Waiting for family
                    </span>
                  ) : patient.station_done && (
                    <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-success-tint px-2 py-0.5 text-xs font-medium text-success-ink">
                      <CircleCheck className="size-3.5" aria-hidden="true" /> Done here
                    </span>
                  )}
                  </Collapse>
                </span>
              </button>
              {/* Slides away (width and fade) when folded or grouping, so the patient's details glide over. */}
              <div
                inert={bare || undefined}
                className={cn(
                  "ml-auto flex w-28 shrink-0 flex-col items-stretch gap-0.5 overflow-hidden transition-[max-width,opacity] duration-200 ease-out motion-reduce:transition-none",
                  bare ? "pointer-events-none max-w-0 opacity-0" : "max-w-64 opacity-100",
                )}
              >
                {/* TB is cleared only at Consult, by the doctor who saw the patient. */}
                {tbFlagged && station === "consultation" && (
                  <ClearTbButton
                    patient={patient}
                    onCleared={(currentStation) => handleTbCleared(patient, currentStation)}
                    className={CARD_ACTION}
                  />
                )}
                {canMove && <>
                {/* The last station has no Next: the patient is discharged once its work is done. A
                    patient only going along with their family moves on with them. */}
                <DisabledActionHint disabled={!next || withFamily}
                  message={withFamily ? `Here with their family, not seen at ${stationLabel(station)}. They move on with them.` : "Last station. Discharge when done."}>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={!next || withFamily}
                    className={cn(CARD_ACTION, "font-medium text-primary hover:text-primary")}
                    title={next && !withFamily ? `Move to ${stationLabel(next)}` : undefined}
                    onClick={() => handleCompleteStation(patient)}
                  >
                    <Check className="size-3.5" />
                    {next ? "Next" : "Finish"}
                  </Button>
                </DisabledActionHint>
                <DisabledActionHint disabled={routeLocked} message={TB_ROUTE_LOCKED_HINT}>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={routeLocked}
                    className={cn(CARD_ACTION, subtle, "hover:text-foreground")}
                    title={routeLocked ? undefined : "Choose next stations"}
                    aria-label={`Send to another station: ${patient.english_name || "patient"}`}
                    onClick={() => setEditingPatient(patient)}
                  >
                    <ListChecks className="size-3.5" />
                    Send to
                  </Button>
                </DisabledActionHint>
                <DisabledActionHint disabled={dischargeLocked} message={`Save ${stationLabel(station)} first`}>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={dischargeLocked}
                    className={cn(CARD_ACTION, subtle, "hover:text-destructive")}
                    title={dischargeLocked ? undefined : "Remove from all queues"}
                    onClick={() => handleRemovePatient(patient)}
                  >
                    <X className="size-3.5" />
                    Discharge
                  </Button>
                </DisabledActionHint>
                </>}
              </div>
              </div>
              {/* Only for a patient who has been before: their earlier trips and days. */}
              {seesPastVisits && !!patient.previous_visits && (
                <Collapse open={!bare}>
                <span className="mt-2 block border-t border-border/70 pt-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="group/past h-7 gap-1.5 rounded-full px-2 text-xs font-medium text-muted-foreground hover:text-primary"
                    aria-label={`Past visits (${patient.previous_visits}) of ${patient.english_name || "patient"}`}
                    onClick={() => void openPastVisits(patient)}
                  >
                    <History className="size-3.5" aria-hidden="true" />
                    Past visits ({patient.previous_visits})
                    <ChevronRight className="size-3.5 transition-transform duration-200 group-hover/past:translate-x-0.5 motion-reduce:transform-none" aria-hidden="true" />
                  </Button>
                </span>
                </Collapse>
              )}
            </div>
          );
          }}
        />
      )}
      <EditStationsDialog
        patient={editingPatient}
        onClose={() => setEditingPatient(null)}
        onSaved={() => {
          // A new route can take the patient off this queue: that move was made here.
          if (editingPatient) ownMoves.current.add(editingPatient.visit_id);
          return loadQueue();
        }}
      />
      {dialog}
    </PageCard>
  );
}
