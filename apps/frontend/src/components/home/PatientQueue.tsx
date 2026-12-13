"use client";

import { Badge } from "../ui/badge";
import { useRef } from "react";
import { Button } from "../ui/button";
import { useConfirm } from "@/hooks/useConfirm";

import { UserMinus, X } from "lucide-react";
import { stationLabel, stationPageHref } from "@/constants/stations";
import { useRouter } from "next/navigation";
import { QueuedPatient } from "@/lib/types/patient";
import { PageCard } from "../shared/PageCard";
import TbBadge, { tbCardClass } from "../shared/TbBadge";
import FamilyBadge from "../shared/FamilyBadge";
import StickerTag, { findSticker, stickerLabel, useStickerColours } from "../shared/StickerTag";
import { ENTER_FAST, LIFT } from "@/lib/motion";
import { cn } from "@/lib/utils";

import QueueSortControl from "../shared/QueueSortControl";
import { useQueueSort } from "@/hooks/useQueueSort";
import { sortQueuePatients } from "@/lib/queueSort";
import { hostToday } from "@/stores/useHostClockStore";
import { useUserStore } from "@/stores/useUserStore";
import { canEditSavedData } from "@/lib/permissions";
import { FamilyBlocks, GroupFamiliesPanel, groupingCardClass, toBlocks, useFamilyGrouping } from "../shared/FamilyGrouping";
import { NEW_FAMILY } from "@/lib/familyGrouping";
import BeingSeenBadge from "../shared/BeingSeenBadge";
import { useRealtimeStore } from "@/stores/useRealtimeStore";

interface Props {
  patients: QueuedPatient[];
  onRemovePatient?: (visitId: number) => void;
  // Called after families were changed with "Group families", to reload the queue.
  onFamilyChanged?: () => void | Promise<unknown>;
}

export function PatientQueue({ patients, onRemovePatient, onFamilyChanged }: Props) {
  const { confirm, dialog } = useConfirm();
  const router = useRouter();
  const { mode, setMode } = useQueueSort("home");
  // Patients open on a station page on any device: their cards say they're being seen.
  const openPatients = useRealtimeStore((state) => state.openPatients);
  const stickerColours = useStickerColours();
  const token = useUserStore((state) => state.user?.token);
  // Discharging moves the patient and grouping changes the patient: "Edit today's queue". Without
  // it neither is shown.
  const canMove = useUserStore((state) => canEditSavedData(state.user));

  // "Group families": while on, cards are dragged onto each other; turning it off saves. While
  // grouping, each drop is shown as it will be saved: in its family's box, or out of it.
  const groupState = useFamilyGrouping(patients, token, onFamilyChanged);
  const { grouping, onPointerDown } = groupState;

  // Finding a patient is the top bar's clinic search (SearchBar).
  const sortedPatients = sortQueuePatients(groupState.shown, mode);
  const blocks = toBlocks(sortedPatients);
  // The host's date: the day this queue belongs to.
  const today = new Date(`${hostToday()}T00:00:00`).toLocaleDateString();

  const listRef = useRef<HTMLDivElement>(null);

  const renderCard = (patient: QueuedPatient, inFamilyBox: boolean, isNew: boolean) => {
    // Opens the patient at the station they are waiting at, already selected there.
    const href = patient.current_station ? stationPageHref(patient.current_station, patient.visit_id) : null;
    const sticker = findSticker(stickerColours, patient.sticker_colour);
    const id = patient.patient_id;
    // While grouping, a card in a family's box has a button that takes it out of the family (saved
    // with the rest when the switch is turned off), where Discharge is otherwise.
    const takeOutShown = grouping && inFamilyBox;
    const familyName = patient.family === NEW_FAMILY ? "the new family" : `family ${patient.family}`;
    // While grouping, cards are only dragged: clicks do nothing.
    const open = () => {
      if (!grouping && href) router.push(href);
    };
    return (
      <div
        key={patient.visit_id}
        data-visit-id={patient.visit_id}
        data-flip-id={patient.visit_id}
        data-drop-id={grouping ? id : undefined}
        onPointerDown={grouping ? (event) => onPointerDown(event, id) : undefined}
        onClick={(event) => {
          // The card's own button (Discharge) handles its own clicks.
          if (!(event.target as Element).closest("button")) open();
        }}
        className={cn(
          "relative flex items-center justify-between p-4 rounded-lg gap-3",
          isNew && ENTER_FAST,
          grouping
            ? groupingCardClass(groupState, id, inFamilyBox)
            : href ? `cursor-pointer ${LIFT}` : "transition-colors",
          patient.tb_flagged ? tbCardClass() : "border border-border bg-card hover:bg-accent",
        )}
      >
        <button
          type="button"
          disabled={grouping || !href}
          aria-label={`${grouping ? "" : "Open "}${patient.english_name || "patient"}, queue ${patient.queue_no}${stickerLabel(sticker)}${
            patient.current_station ? `, at ${stationLabel(patient.current_station)}` : ""}${patient.tb_flagged ? ", suspected TB" : ""}${
            patient.family ? `, family ${patient.family}` : ""}`}
          onClick={open}
          className="flex items-center gap-3 min-w-0 text-left disabled:cursor-default"
        >
          <span className="flex shrink-0 flex-col items-center gap-1">
            <span className="relative flex">
              <span data-queue-no className={`min-w-[3.25rem] rounded-md px-2 py-1 text-center text-2xl font-bold leading-none tabular-nums ${
                patient.tb_flagged ? "bg-tb text-white" : "bg-primary/14 text-primary"
              }`}>
                {patient.queue_no}
              </span>
              <StickerTag sticker={sticker} pinned />
            </span>
            {patient.tb_flagged && <TbBadge />}
            {patient.family && <FamilyBadge family={patient.family} />}
          </span>
          <span className="block min-w-0 border-l border-border pl-3">
            <span className="block font-medium text-foreground truncate">{patient.english_name}</span>
            <span className="block text-sm text-muted-foreground truncate">
              {patient.khmer_name}
            </span>
            {patient.current_station && (
              <span className="block text-xs font-medium truncate text-primary">
                At {stationLabel(patient.current_station)}{patient.with_family ? ", accompanying family" : ""}
              </span>
            )}
            {(() => {
              const open = openPatients.filter((entry) => entry.visitId === patient.visit_id);
              // Where, when it isn't the station they're waiting at.
              return <BeingSeenBadge open={open} showStation={open.some((entry) => entry.station !== patient.current_station)} className="mt-1" />;
            })()}
          </span>
        </button>
        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right text-sm text-muted-foreground">
            {/* "56y, F"; an unknown age (no date of birth or age given) is left out, not shown as "y". */}
            <div>{[patient.age != null && String(patient.age) !== "" ? `${patient.age}y` : null, patient.sex].filter(Boolean).join(", ")}</div>
            <div>{patient.timestamp}</div>
          </div>
          {onRemovePatient && canMove && (
            // Slides away (width and fade) while grouping, so the rest of the card glides over.
            <span
              aria-hidden={grouping || undefined}
              className={cn(
                "flex overflow-hidden transition-[max-width,opacity,margin] duration-200 ease-out motion-reduce:transition-none",
                grouping ? "pointer-events-none -ml-3 max-w-0 opacity-0" : "max-w-10 opacity-100",
              )}
            >
            <Button
              tabIndex={grouping ? -1 : undefined}
              type="button"
              variant="ghost"
              size="icon"
              className="-my-2 size-10 text-muted-foreground hover:text-destructive"
              title="Discharge patient"
              onClick={async () => {
                if (!await confirm({
                  title: `Discharge ${patient.english_name || "this patient"}?`,
                  description: "They leave today's queue at every station. Their saved records stay.",
                  confirmLabel: "Discharge",
                })) return;
                onRemovePatient(patient.visit_id);
              }}
            >
              <X className="size-4" />
            </Button>
            </span>
          )}
          {inFamilyBox && canMove && onFamilyChanged && (
            // Slides in while grouping, in the place of Discharge.
            <span
              aria-hidden={!takeOutShown || undefined}
              className={cn(
                "flex overflow-hidden transition-[max-width,opacity,margin] duration-200 ease-out motion-reduce:transition-none",
                takeOutShown ? "max-w-10 opacity-100" : "pointer-events-none -ml-3 max-w-0 opacity-0",
              )}
            >
            <Button
              data-no-drag
              tabIndex={takeOutShown ? undefined : -1}
              type="button"
              variant="ghost"
              size="icon"
              className="-my-2 size-10 text-muted-foreground hover:text-destructive"
              title={`Take out of ${familyName}`}
              aria-label={`Take ${patient.english_name || "this patient"} out of ${familyName}`}
              onClick={() => groupState.takeOut(id)}
            >
              <UserMinus className="size-4" />
            </Button>
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <PageCard
      title="Today's Queue"
      action={<Badge variant="inactive">{today}</Badge>}
      className="h-full flex flex-col"
      contentClassName="flex-1 overflow-y-auto bg-card"
      headerExtra={
        <div className="mt-4 space-y-3">
          <QueueSortControl mode={mode} onChange={setMode} />
          {canMove && onFamilyChanged && (
            <GroupFamiliesPanel state={groupState} disabled={patients.length === 0} canTakeOut />
          )}
        </div>
      }
    >
        {sortedPatients.length === 0 ? (
          <p className="text-muted-foreground text-center">
            No one is queued yet today. Patients appear here once you register them.
          </p>
        ) : (
          <FamilyBlocks
            blocks={blocks}
            state={groupState}
            listRef={listRef}
            renderCard={renderCard}
            className="min-h-full space-y-3 px-1 pt-3 pb-4"
          />
        )}
      {dialog}
    </PageCard>
  );
}
