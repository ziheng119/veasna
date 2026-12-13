import { useState } from "react";
import { unknownBirthDateText } from "@/lib/birthDate";
import type { KeyboardEvent, MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { useUserStore } from "@/stores/useUserStore";
import { EyeIcon, TrashIcon } from "@/assets/icons";
import formatDate from "@/helper/format_date";
import { PatientInfo } from "@/lib/types/patient";
import FamilyButton from "./FamilyButton";
import ReturnToScreeningButton, { canBringBack } from "./ReturnToScreeningButton";
import FamilyBadge from "@/components/shared/FamilyBadge";
import StationBadge from "@/components/shared/StationBadge";
import { stationLabel, stationPageHref } from "@/constants/stations";
import { familyTone } from "@/lib/family";
import { ENTER_FAST, POP } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { hostNow } from "@/stores/useHostClockStore";
import { canEditSavedData, isAdmin as isAdminRole } from "@/lib/permissions";

// Rows fade in one after another when the list loads, up to this many (the rest appear at once).
const STAGGERED_ROWS = 15;

// Room on the sides of each cell; the first column has a little more, clear of the family stripe.
// Typed text (names, addresses) wraps at spaces; a long unbroken value breaks instead of spilling
// into the next column of the fixed-width table.
const CELL = "px-3 py-3 text-sm text-foreground [overflow-wrap:anywhere]";

interface PatientTableRowProps {
    patient: PatientInfo
    // Position in the list, for the entrance animation.
    index?: number;
    allPatients: PatientInfo[];
    onViewPatient?: (patientId: number) => void;
    onDeletePatient?: (patientId: number) => void;
    onFamilyChanged?: () => void | Promise<unknown>;
}

const calculateAge = (birthDate: string): number => {
    const today = hostNow();
    const dob = new Date(birthDate);
    const age = today.getFullYear() - dob.getFullYear();
    const monthDiff = today.getMonth() - dob.getMonth();
    return monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate()) ? age - 1 : age;
};

export function PatientTableRow({ patient, index = 0, allPatients, onViewPatient, onDeletePatient, onFamilyChanged }: PatientTableRowProps) {
    const router = useRouter();
    // Deleting a patient is admin-only; grouping families is part of editing today's queue. Actions an
    // account can't take are not shown.
    const isAdmin = useUserStore(state => isAdminRole(state.user?.role));
    const canGroup = useUserStore(state => canEditSavedData(state.user));
    // While this patient's "Add to family" or "Bring back" pop-up is open, the row is highlighted.
    const [grouping, setGrouping] = useState(false);
    const [bringingBack, setBringingBack] = useState(false);
    const family = patient.family;
    const name = patient.english_name || "patient";
    // A patient waiting in today's queue opens at their station, selected. A patient whose visit today
    // is finished opens "Bring back into screening" (as their Finished badge does). Anyone else can't
    // be clicked.
    const href = patient.queue_visit_id && patient.current_station
        ? stationPageHref(patient.current_station, patient.queue_visit_id)
        : null;
    const finished = !patient.queue_visit_id && !!patient.finished_visit_id;
    const reopenable = finished && canBringBack(patient, canGroup);
    const clickable = !!href || reopenable;

    const activate = () => {
        if (href) router.push(href);
        else if (reopenable) setBringingBack(true);
    };
    const open = (event: MouseEvent<HTMLTableRowElement>) => {
        // The action buttons, and the pop-ups (rendered outside the row), handle their own clicks.
        const target = event.target as Element;
        if (!clickable || !event.currentTarget.contains(target) || target.closest("button")) return;
        activate();
    };
    const openWithKey = (event: KeyboardEvent<HTMLTableRowElement>) => {
        if (clickable && event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            activate();
        }
    };

    return (
        <tr
            data-family={family || undefined}
            aria-current={grouping || bringingBack || undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-label={href ? `Open ${name} at ${stationLabel(patient.current_station)}`
                : reopenable ? `${name} finished today. Bring back into screening` : undefined}
            onClick={open}
            onKeyDown={openWithKey}
            style={{ animationDelay: `${Math.min(index, STAGGERED_ROWS) * 25}ms` }}
            className={cn(
                "h-16 align-middle transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                ENTER_FAST,
                grouping || bringingBack ? "bg-primary/10 ring-2 ring-inset ring-primary" : clickable ? "cursor-pointer hover:bg-accent" : "cursor-default",
            )}
        >
                <td className={cn(CELL, "relative pl-6 font-semibold tabular-nums")}>
                    {/* Absolutely placed, so a family takes no extra room and rows stay even. */}
                    {family && <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 w-1.5", familyTone(family).stripe)} />}
                    {patient.queue_no}
                </td>
                <td className={CELL}>
                    {/* The badge flows after the name, dropping to the next line when the column is
                        too narrow for both, rather than sitting on top of the name. */}
                    {patient.english_name}
                    {family && <FamilyBadge family={family} className="ml-2 align-middle" />}
                </td>
                <td className={CELL}>{patient.khmer_name}</td>
                {/* A date stays on one line; "Age 45, DOB unknown" wraps after the comma. */}
                <td className={cn(CELL, !patient.date_of_birth_estimated && "whitespace-nowrap")}>{unknownBirthDateText(patient.date_of_birth, patient.date_of_birth_estimated) ?? formatDate(patient.date_of_birth)}</td>
                <td className={CELL}>{calculateAge(patient.date_of_birth)}</td>
                <td className={CELL}>{patient.sex}</td>
                <td className={CELL}>{patient.phone_number}</td>
                <td className={CELL}>{patient.address}</td>
                <td className={cn(CELL, "break-all")}>{patient.face_id}</td>
                <td className={cn(CELL, "whitespace-nowrap text-muted-foreground")}>
                    {patient.last_visit_date || "-"}
                </td>
                <td className={CELL}>
                    {/* Empty when the patient isn't in today's queue; "Finished" (press it or the row to
                        bring them back) when their visit today is finished or discharged. */}
                    {patient.queue_visit_id
                        ? <span className="flex min-w-0 flex-wrap items-center gap-1">
                            {/* A long name (e.g. "Partner NGO: CARIS Foundation") wraps inside the column. */}
                            <StationBadge station={patient.current_station} className="max-w-full shrink rounded-xl" />
                            {/* Only going along with their family there. */}
                            {patient.with_family && <span className="text-xs text-muted-foreground">accompanying family</span>}
                          </span>
                        : finished && <ReturnToScreeningButton patient={patient} onChanged={onFamilyChanged}
                            open={bringingBack} onOpenChange={setBringingBack} />}
                </td>
                <td className="py-3 pl-2 pr-6 text-sm text-foreground">
                    <div className="flex items-center gap-0.5">

                        {/* Every record of the patient. The list holds only patients this account may
                            open (today's, or everyone with "See past patients"). */}
                        <button
                        onClick={() => patient.id && onViewPatient?.(patient.id)}
                        className={cn(POP, "text-primary")}
                        title="View patient"
                        aria-label={`View ${patient.english_name || "patient"}`}
                        >
                            <EyeIcon className="h-4 w-4"/>
                        </button>

                        {/* Group with the patients they came with */}
                        {patient.id && canGroup && (
                            <FamilyButton
                                patient={patient}
                                patients={allPatients}
                                onOpenChange={setGrouping}
                                onChanged={onFamilyChanged}
                            />
                        )}

                        {/* Delete Patient: admin only */}
                        {isAdmin && <button
                        onClick={() => patient.id && onDeletePatient?.(patient.id)}
                        className={cn(POP, "text-destructive hover:bg-destructive/10 hover:text-destructive")}
                        title="Delete Patient"
                        aria-label={`Delete ${patient.english_name || "patient"}`}
                        >
                            <TrashIcon className="w-4 h-4" />
                        </button>}

                    </div>
                </td>
            </tr>
    )
}
