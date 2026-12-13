"use client";

import { ReactNode, useMemo, useState } from "react";
import { ClipboardList, ShieldAlert } from "lucide-react";
import { STATION_ICONS } from "@/components/shared/StationBadge";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import DottedImage from "@/components/physiotherapy/DottedImage";
import SegmentedTabs, { SegmentedTab } from "@/components/shared/SegmentedTabs";
import EditableRecordSection, { CheckboxTile, FieldOption, FieldSpec } from "./EditableRecordSection";
import VisitPrescriptions from "./VisitPrescriptions";
import VisitStations from "./VisitStations";
import ReferralFormButton from "./ReferralFormButton";
import type { PatientInfo } from "@/lib/types/patient";
import { ENTER_FAST } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { MAX_REFERRAL_REASON, REFERRAL_DATES, formatReferralDay, parseReferralDestinations } from "@/constants/referral";
import { sevaReferralChoices } from "@/constants/sevaReferral";
import { TB_MIN_RED_FLAGS, TB_STATUS_LABELS, TbStatus, isTbFlagged, meetsTbThreshold } from "@/constants/tb";
import { PARTNER_NGO_NAME } from "@/constants/partnerNgo";
import { QUEUE_NO_ERROR, isValidQueueNo } from "@/lib/queueNumber";
import { useFormOptionsStore } from "@/stores/useFormOptionsStore";
import type { FormOption } from "@/lib/types/formOptions";
import { updateVisitDetails, updateVisitTb, updateVisitVitals } from "@/lib/api/visit/adminEdits";
import { saveMedicalHistory, savePresentingComplaint, saveVisualAcuity } from "@/lib/api/triage/triageService";
import { postSeva } from "@/lib/api/visit/seva/postSeva";
import { postPhysiotherapy } from "@/lib/api/visit/physiotherapy/postPhysiotherapy";
import { postDental } from "@/lib/api/visit/dental";
import { postConsultation } from "@/lib/api/visit/doctors-consultation/postConsultation";
import { postReferral } from "@/lib/api/visit/postReferral";
import { PainPoint } from "@/lib/types/physiotherapy";
import { VisitDetails } from "@/lib/types/visit";
import StickerColourSelect from "@/components/shared/StickerColourSelect";
import { StickerColourValue } from "@/components/shared/StickerTag";
import { formatDoctors } from "@/stores/useConsultDoctorStore";
import { HIGH_BP, isHighBp } from "@/lib/bloodPressure";

// Edit-form shapes. Numbers are kept as the text typed so partially entered values survive.
type VisitInfoDraft = { queue_no: string; visit_date: string; sticker_colour: string };
type VitalsDraft = {
  height: string; weight: string; bmi: string; below_3rd_percentile: boolean;
  bp_systolic: string; bp_diastolic: string; bp_systolic_2: string; bp_diastolic_2: string;
  temperature: string; notes: string;
};
// The at-risk card and NSSF answers are "yes", "no" or "" (not asked). know_of_hef ("Knows of HEF",
// no longer asked) is only in the draft, and so only saved, on visits that have an answer to it.
type HefDraft = { has_at_risk_card: YesNo; know_of_hef?: YesNo; has_hef: boolean; has_nssf: YesNo; notes: string };
type YesNo = "yes" | "no" | "";
const YES_NO_OPTIONS = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] as const;
const yesNo = (value: boolean | null | undefined): YesNo => (value == null ? "" : value ? "yes" : "no");
const fromYesNo = (value: YesNo) => (value === "" ? null : value === "yes");
// status "" = not reviewed yet (suspected).
type TbDraft = { status: TbStatus; red_flags: string[]; flag_notes: string; doctor_notes: string };
// Triage's Visual Acuity: the tick and notes. The readings and "Send to optician" are only on visits
// from before the eye check moved to Partner NGO, and are only in the draft (and so only saved) then.
type AcuityDraft = {
  suspected_eye_problems: boolean; notes: string;
  left_with_pinhole?: string; left_without_pinhole?: string;
  right_with_pinhole?: string; right_without_pinhole?: string;
  left_with_glasses?: string; right_with_glasses?: string; refer_optician?: boolean;
};
type ComplaintDraft = { history: string; red_flags: string; systems_review: string; drug_allergies: string };
type HistoryDraft = { past: string; drug_and_treatment: string; family: string; social: string; systems_review: string };
type SevaDraft = {
  left_with_pinhole_new: string; left_without_pinhole_new: string;
  right_with_pinhole_new: string; right_without_pinhole_new: string;
  left_with_glasses_new: string; right_with_glasses_new: string;
  refer_optician: boolean; diagnosis: string; referral: string; date_of_referral: string; notes: string;
};
type PhysioDraft = { notes: string; painpoints: PainPoint[] };
type DentalDraft = { notes: string; referral_needed: boolean };
type ConsultDraft = { notes: string; prescription: string; condition_categories: string[] | null };
type ReferralDraft = { referral_date: string; destinations: string[]; doctor_name: string; illness: string; duration: string; reason: string };

const text = (value: unknown) => (value === null || value === undefined ? "" : String(value));

const TB_STATUS_OPTIONS: FieldOption[] = (["suspected", "tb_likely", "cleared"] as const).map((status) => ({
  value: status,
  label: TB_STATUS_LABELS[status],
}));
const toFieldOptions = (items: FormOption[]): FieldOption[] => items.map((item) => ({ value: item.id, label: item.label }));

const VITALS_FIELDS: FieldSpec<VitalsDraft>[] = [
  { key: "height", label: "Height (cm)", kind: "number" },
  { key: "weight", label: "Weight (kg)", kind: "number" },
  { key: "bmi", label: "BMI (calculated)", kind: "number" },
  { key: "below_3rd_percentile", label: "Below 3rd Percentile", kind: "boolean" },
  { key: "bp_systolic", label: "BP Systolic (mmHg)", kind: "number", step: "1" },
  { key: "bp_diastolic", label: "BP Diastolic (mmHg)", kind: "number", step: "1" },
  // Taken only when the first reading is high; blank when not taken.
  { key: "bp_systolic_2", label: "BP Systolic, 2nd reading (mmHg)", kind: "number", step: "1" },
  { key: "bp_diastolic_2", label: "BP Diastolic, 2nd reading (mmHg)", kind: "number", step: "1" },
  { key: "temperature", label: "Temperature (°C)", kind: "number" },
  { key: "notes", label: "Notes", kind: "textarea", wide: true },
];
const HEF_FIELDS: FieldSpec<HefDraft>[] = [
  { key: "has_at_risk_card", label: "Has at-risk card", kind: "select", options: YES_NO_OPTIONS, allowBlank: "Not asked" },
  { key: "has_hef", label: "Has HEF", kind: "boolean" },
  { key: "has_nssf", label: "Has NSSF", kind: "select", options: YES_NO_OPTIONS, allowBlank: "Not asked" },
  { key: "notes", label: "Does patient use HEF/NSSF? Why or why not?", kind: "textarea", wide: true },
];
// A visit registered when "Does patient know about HEF?" was asked also shows that answer.
const EARLIER_HEF_FIELDS: FieldSpec<HefDraft>[] = [
  HEF_FIELDS[0],
  { key: "know_of_hef", label: "Knows of HEF (no longer asked)", kind: "select", options: YES_NO_OPTIONS },
  ...HEF_FIELDS.slice(1),
];
const ACUITY_FIELDS: FieldSpec<AcuityDraft>[] = [
  { key: "suspected_eye_problems", label: "Suspected eye problems", kind: "boolean" },
  { key: "notes", label: "Notes", kind: "textarea", wide: true },
];
// A visit from before the eye check moved to Partner NGO also shows the readings Triage took.
const EARLIER_ACUITY_FIELDS: FieldSpec<AcuityDraft>[] = [
  { key: "left_without_pinhole", label: "Left (without pinhole)", kind: "snellen" },
  { key: "right_without_pinhole", label: "Right (without pinhole)", kind: "snellen" },
  { key: "left_with_pinhole", label: "Left (with pinhole)", kind: "snellen" },
  { key: "right_with_pinhole", label: "Right (with pinhole)", kind: "snellen" },
  { key: "left_with_glasses", label: "Left (with glasses)", kind: "snellen" },
  { key: "right_with_glasses", label: "Right (with glasses)", kind: "snellen" },
  { key: "refer_optician", label: "Send to optician", kind: "boolean" },
  ...ACUITY_FIELDS,
];
const ACUITY_READING_KEYS = ["left_with_pinhole", "left_without_pinhole", "right_with_pinhole", "right_without_pinhole", "left_with_glasses", "right_with_glasses"] as const;
const COMPLAINT_FIELDS: FieldSpec<ComplaintDraft>[] = [
  { key: "history", label: "History", kind: "textarea", wide: true },
  { key: "red_flags", label: "Red Flags", kind: "textarea", wide: true },
  { key: "systems_review", label: "Systems Review", kind: "textarea", wide: true },
  { key: "drug_allergies", label: "Drug Allergies", kind: "textarea", wide: true },
];
const HISTORY_FIELDS: FieldSpec<HistoryDraft>[] = [
  { key: "past", label: "Past Medical History", kind: "textarea", wide: true },
  { key: "drug_and_treatment", label: "Drug and Treatment History", kind: "textarea", wide: true },
  { key: "family", label: "Family History", kind: "textarea", wide: true },
  { key: "social", label: "Social History", kind: "textarea", wide: true },
  { key: "systems_review", label: "Systems Review", kind: "textarea", wide: true },
];
// A referral type saved earlier stays a choice even if it has since been taken off the list.
const sevaFields = (referralTypes: FormOption[], savedType: string): FieldSpec<SevaDraft>[] => [
  { key: "left_without_pinhole_new", label: "Left (without pinhole)", kind: "snellen" },
  { key: "right_without_pinhole_new", label: "Right (without pinhole)", kind: "snellen" },
  { key: "left_with_pinhole_new", label: "Left (with pinhole)", kind: "snellen" },
  { key: "right_with_pinhole_new", label: "Right (with pinhole)", kind: "snellen" },
  { key: "left_with_glasses_new", label: "Left (with glasses)", kind: "snellen" },
  { key: "right_with_glasses_new", label: "Right (with glasses)", kind: "snellen" },
  { key: "refer_optician", label: "Send to optician", kind: "boolean" },
  { key: "diagnosis", label: "Diagnosis", kind: "textarea", wide: true },
  { key: "referral", label: "Referral Needed", kind: "select", options: toFieldOptions(sevaReferralChoices(referralTypes, savedType)), allowBlank: "No referral" },
  { key: "date_of_referral", label: "Date of Referral", kind: "date" },
  { key: "notes", label: "Notes", kind: "textarea", wide: true },
];
const DENTAL_FIELDS: FieldSpec<DentalDraft>[] = [
  { key: "notes", label: "What was done", kind: "textarea", wide: true },
  { key: "referral_needed", label: "Referral needed", kind: "boolean" },
];
const PHYSIO_FIELDS: FieldSpec<PhysioDraft>[] = [
  { key: "notes", label: "Notes", kind: "textarea", wide: true },
  {
    key: "painpoints",
    label: "Body Chart Indication",
    kind: "custom",
    wide: true,
    render: (value, onChange, editing) => {
      const points = value as PainPoint[];
      return (
        <>
          <DottedImage
            imageUrl="/bodychart.jpg"
            readOnly={!editing}
            positions={points}
            onClickFunction={editing ? (next) => onChange(next) : undefined}
          />
          {editing ? (
            <p className="mt-2 text-sm text-muted-foreground">Click the chart to add a point; click a point to remove it.</p>
          ) : (
            !points.length && <p className="mt-2 text-sm text-muted-foreground">No pain points marked.</p>
          )}
        </>
      );
    },
  },
];
// Fields with choices from the Station data page are built from the current lists.
const consultFields = (conditions: FormOption[]): FieldSpec<ConsultDraft>[] => [
  { key: "notes", label: "Notes", kind: "textarea", wide: true },
  // Free text from before prescribing used the pharmacy list; medicines are on the Pharmacy tab.
  { key: "prescription", label: "Written prescription", kind: "textarea", wide: true },
  {
    key: "condition_categories",
    label: "Conditions Addressed",
    kind: "custom",
    wide: true,
    render: (value, onChange, editing) => {
      const selected = value as string[] | null;
      if (!editing) {
        if (selected === null) return <p>Not recorded</p>;
        if (!selected.length) return <p>None of the listed conditions</p>;
        return <p>{selected.map((id) => conditions.find((c) => c.id === id)?.label ?? id).join(", ")}</p>;
      }
      // Same tri-state as the consultation form: null = not recorded, [] = none of the listed.
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          {conditions.map((condition) => (
            <CheckboxTile
              key={condition.id}
              label={condition.label}
              checked={selected?.includes(condition.id) ?? false}
              onChange={(checked) =>
                onChange(checked
                  ? [...(selected ?? []), condition.id]
                  : (selected ?? []).filter((id) => id !== condition.id))
              }
            />
          ))}
          <CheckboxTile
            label="None of the listed conditions"
            checked={selected !== null && selected.length === 0}
            onChange={(checked) => onChange(checked ? [] : null)}
          />
        </div>
      );
    },
  },
];
// A doctor name saved earlier stays a choice even if it has since been taken off the list. The
// referral date is one of the fixed REFERRAL_DATES, as on the referral form.
const REFERRAL_DATE_OPTIONS: FieldOption[] = REFERRAL_DATES.map((date) => ({ value: date, label: formatReferralDay(date) }));
const referralFields = (destinations: FormOption[], doctors: FormOption[], savedDoctor: string): FieldSpec<ReferralDraft>[] => [
  { key: "referral_date", label: "Referral Date", kind: "select", options: REFERRAL_DATE_OPTIONS, allowBlank: "Not chosen" },
  { key: "destinations", label: "Referral Destinations", kind: "checkboxes", options: toFieldOptions(destinations), wide: true },
  { key: "doctor_name", label: "Doctor's Name", kind: "select", allowBlank: "Not chosen",
    options: toFieldOptions(savedDoctor && !doctors.some((d) => d.label === savedDoctor) ? [...doctors, { id: savedDoctor, label: savedDoctor }] : doctors) },
  { key: "illness", label: "Condition / Illness", kind: "textarea" },
  { key: "duration", label: "Duration", kind: "text" },
  { key: "reason", label: "Reason for Referral", kind: "textarea", wide: true },
];
const tbNoteFields = (redFlags: FormOption[]): FieldSpec<TbDraft>[] => [
  { key: "red_flags", label: "Red Flags", kind: "checkboxes", options: toFieldOptions(redFlags), wide: true },
  { key: "flag_notes", label: "Registration Notes", kind: "textarea", wide: true },
  { key: "doctor_notes", label: "Doctor's TB Notes", kind: "textarea", wide: true },
];
// Suspected TB is a flag on the visit, so its status can be corrected at any time.
const tbFields = (redFlags: FormOption[]): FieldSpec<TbDraft>[] => [
  { key: "status", label: "TB Flag", kind: "select", options: TB_STATUS_OPTIONS, wide: true },
  ...tbNoteFields(redFlags),
];

// BMI follows height and weight, rounded like the registration form.
function deriveBmi(draft: VitalsDraft): VitalsDraft {
  const heightM = Number(draft.height) / 100;
  const weightKg = Number(draft.weight);
  if (!(heightM > 0 && weightKg > 0)) return draft;
  return { ...draft, bmi: String(Math.round((weightKg / (heightM * heightM)) * 10) / 10) };
}

function validateVitals(draft: VitalsDraft): string | null {
  const numbers: (keyof VitalsDraft)[] = ["height", "weight", "bmi", "bp_systolic", "bp_diastolic", "temperature"];
  const invalid = numbers.find((key) => !(Number(draft[key]) > 0));
  if (invalid) return `${VITALS_FIELDS.find((f) => f.key === invalid)?.label} must be a positive number.`;
  if (!Number.isInteger(Number(draft.bp_systolic)) || !Number.isInteger(Number(draft.bp_diastolic))) {
    return "Blood pressure must be whole numbers.";
  }
  const second = [draft.bp_systolic_2, draft.bp_diastolic_2].map((value) => value.trim());
  if (second.some(Boolean)) {
    if (!second.every((value) => Number.isInteger(Number(value)) && Number(value) > 0)) {
      return "The 2nd blood pressure reading needs both a systolic and a diastolic whole number, or leave both blank.";
    }
    if (!isHighBp({ systolic: draft.bp_systolic, diastolic: draft.bp_diastolic })) {
      return `A 2nd blood pressure reading is only kept when the first is high (${HIGH_BP.systolic}/${HIGH_BP.diastolic} or above). Clear it, or correct the first reading.`;
    }
  }
  return null;
}

// Panels stay mounted so an unsaved edit survives switching tabs. Showing a hidden panel
// replays its entrance animation, so every switch feels the same.
function StationPanel({ value, children }: { value: string; children: ReactNode }) {
  return (
    <TabsContent forceMount value={value} className={cn("space-y-4 data-[state=inactive]:hidden", ENTER_FAST)}>
      {children}
    </TabsContent>
  );
}

interface Props {
  visit: VisitDetails;
  canEdit: boolean;
  // Called after any section is saved, so the page can reload the visit and visit list.
  onSaved: () => Promise<void>;
  // The visit's patient, for the referral form; without it the form can't be opened here.
  patient?: PatientInfo;
  // Opens on Consultation with the referral form open (Analytics, "Sign in record").
  openReferral?: boolean;
}

/** Every record of one visit, grouped by station. Each section can be corrected or added. */
export default function VisitRecordTabs({ visit, canEdit, onSaved, patient, openReferral = false }: Props) {
  // A visit flagged for suspected TB opens on its TB record.
  const [activeTab, setActiveTab] = useState(openReferral ? "consult" : isTbFlagged(visit.tb?.status) ? "tb" : "registration");
  const visitId = visit.visit_id;
  const optionLists = useFormOptionsStore((state) => state.lists);
  const conditionItems = optionLists.consultation_conditions.items;
  const destinationItems = optionLists.referral_destinations.items;
  const redFlagItems = optionLists.tb_red_flags.items;
  const consultSpec = useMemo(() => consultFields(conditionItems), [conditionItems]);
  const doctorItems = optionLists.referral_doctors.items;
  const savedDoctor = visit.referrals[0]?.doctor_name ?? "";
  const referralSpec = useMemo(() => referralFields(destinationItems, doctorItems, savedDoctor), [destinationItems, doctorItems, savedDoctor]);
  // Red flags only noted at registration (below the threshold) are not a flag: no status to set.
  const referralTypeItems = optionLists.seva_referrals.items;
  const savedReferralType = visit.seva?.referral ?? "";
  const sevaSpec = useMemo(() => sevaFields(referralTypeItems, savedReferralType), [referralTypeItems, savedReferralType]);
  const tbObserved = visit.tb?.status === "observed";
  const tbSpec = useMemo(() => (tbObserved ? tbNoteFields(redFlagItems) : tbFields(redFlagItems)), [redFlagItems, tbObserved]);

  // Readings or "Send to optician" saved at Triage, before the eye check moved to Partner NGO.
  const va = visit.visual_acuity;
  const earlierAcuity = Boolean(va && (va.refer_optician === true || ACUITY_READING_KEYS.some((key) => va[key])));
  // Drafts are memoised per visit: sections reset their form whenever the record object changes.
  const drafts = useMemo(() => {
    const { vitals, hef, visual_acuity: va, presenting_complaint: pc, history, seva, physiotherapy, dental, consultation, tb } = visit;
    const referral = visit.referrals[0] ?? null;
    return {
      info: { queue_no: visit.queue_no, visit_date: visit.visit_date, sticker_colour: text(visit.sticker_colour) } as VisitInfoDraft,
      vitals: vitals && ({
        height: text(vitals.height), weight: text(vitals.weight), bmi: text(vitals.bmi),
        below_3rd_percentile: vitals.below_3rd_percentile, bp_systolic: text(vitals.bp_systolic),
        bp_diastolic: text(vitals.bp_diastolic), bp_systolic_2: text(vitals.bp_systolic_2),
        bp_diastolic_2: text(vitals.bp_diastolic_2), temperature: text(vitals.temperature), notes: text(vitals.notes),
      } as VitalsDraft),
      hef: hef && ({
        has_at_risk_card: yesNo(hef.has_at_risk_card),
        ...(hef.know_of_hef != null && { know_of_hef: yesNo(hef.know_of_hef) }),
        has_hef: hef.has_hef, has_nssf: yesNo(hef.has_nssf),
        notes: text(hef.notes),
      } as HefDraft),
      tb: tb && ({ status: tb.status, red_flags: tb.red_flags, flag_notes: text(tb.flag_notes), doctor_notes: text(tb.doctor_notes) } as TbDraft),
      acuity: va && ({
        suspected_eye_problems: va.suspected_eye_problems === true, notes: text(va.notes),
        ...(earlierAcuity && {
          left_with_pinhole: text(va.left_with_pinhole), left_without_pinhole: text(va.left_without_pinhole),
          right_with_pinhole: text(va.right_with_pinhole), right_without_pinhole: text(va.right_without_pinhole),
          left_with_glasses: text(va.left_with_glasses), right_with_glasses: text(va.right_with_glasses),
          refer_optician: va.refer_optician === true,
        }),
      } as AcuityDraft),
      complaint: pc && ({ ...pc } as ComplaintDraft),
      history: history && ({ ...history } as HistoryDraft),
      seva: seva && ({
        left_with_pinhole_new: text(seva.left_with_pinhole_new), left_without_pinhole_new: text(seva.left_without_pinhole_new),
        right_with_pinhole_new: text(seva.right_with_pinhole_new), right_without_pinhole_new: text(seva.right_without_pinhole_new),
        left_with_glasses_new: text(seva.left_with_glasses_new), right_with_glasses_new: text(seva.right_with_glasses_new),
        refer_optician: seva.refer_optician === true,
        diagnosis: text(seva.diagnosis), referral: text(seva.referral), date_of_referral: text(seva.date_of_referral),
        notes: text(seva.notes),
      } as SevaDraft),
      physio: physiotherapy && ({
        notes: text(physiotherapy.notes),
        painpoints: (physiotherapy.painpoints ?? []).map((p) => ({ xCoord: p.x_coord, yCoord: p.y_coord })),
      } as PhysioDraft),
      dental: dental && ({ notes: text(dental.notes), referral_needed: dental.referral_needed } as DentalDraft),
      consult: consultation && ({
        notes: text(consultation.notes), prescription: text(consultation.prescription),
        condition_categories: consultation.condition_categories,
      } as ConsultDraft),
      referral: referral && ({
        referral_date: (REFERRAL_DATES as readonly string[]).includes(text(referral.referral_date)) ? text(referral.referral_date) : "",
        destinations: parseReferralDestinations(referral.referral_type),
        doctor_name: text(referral.doctor_name),
        illness: text(referral.illness), duration: text(referral.duration), reason: text(referral.reason),
      } as ReferralDraft),
    };
  }, [visit, earlierAcuity]);

  const visitInfoFields: FieldSpec<VisitInfoDraft>[] = [
    { key: "queue_no", label: "Queue Number", kind: "text" },
    { key: "visit_date", label: "Visit Date", kind: "date" },
    {
      key: "sticker_colour",
      label: "Sticker colour",
      kind: "custom",
      render: (value, onChange, editing) => editing
        ? <StickerColourSelect value={value as string} onChange={onChange} />
        : <StickerColourValue id={value as string} />,
    },
  ];

  // Wraps a station save so the page reloads afterwards.
  const saved = <D,>(save: (draft: D) => Promise<unknown>) => async (draft: D) => {
    await save(draft);
    await onSaved();
  };

  const prescriptions = visit.prescriptions ?? [];
  const hasRegistration = Boolean(visit.vitals || visit.hef);
  const hasTriage = Boolean(visit.visual_acuity || visit.presenting_complaint || visit.history);
  const hasConsultation = Boolean(visit.consultation || visit.referrals.length);
  // Accounts that can edit open every tab, to add a missing record; others only tabs with data.
  const tab = (value: string, label: string, icon: SegmentedTab["icon"], hasData: boolean): SegmentedTab =>
    ({ value, label, icon, marked: hasData, disabled: !canEdit && !hasData });
  const tabs: SegmentedTab[] = [
    ...(visit.tb ? [tab("tb", tbObserved ? "TB red flags" : "TB Flag", ShieldAlert, true)] : []),
    tab("registration", "Registration", ClipboardList, hasRegistration),
    tab("triage", "Triage", STATION_ICONS.triage, hasTriage),
    // Clinic order (constants/stations.ts).
    tab("consult", "Consultation", STATION_ICONS.consultation, hasConsultation),
    tab("physio", "Physiotherapy", STATION_ICONS.physiotherapy, Boolean(visit.physiotherapy)),
    tab("dental", "Dental", STATION_ICONS.dental, Boolean(visit.dental)),
    tab("seva", PARTNER_NGO_NAME, STATION_ICONS.seva, Boolean(visit.seva)),
    // Read-only: medicines are prescribed at Consult and dispensed at Pharmacy.
    { value: "pharmacy", label: "Pharmacy", icon: STATION_ICONS.pharmacy, marked: prescriptions.length > 0, disabled: prescriptions.length === 0 },
  ];

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full gap-4">
      <VisitStations stations={visit.stations ?? []} completedAt={visit.completed_at} />
      <SegmentedTabs tabs={tabs} value={activeTab} label="Visit stations" markedLabel="has records" />

      {visit.tb && drafts.tb && (
        <StationPanel value="tb">
          <EditableRecordSection
            title={tbObserved ? "TB red flags noted at registration" : "Suspected TB"}
            record={drafts.tb}
            fields={tbSpec}
            canEdit={canEdit}
            readOnlyItems={tbObserved
              ? [{ label: "TB flag", value: `Not flagged (fewer than ${TB_MIN_RED_FLAGS} red flags). Flag at Triage if more appear.` }]
              : [{ label: "Last reviewed", value: visit.tb.reviewed_at ? new Date(visit.tb.reviewed_at).toLocaleString() : "Not yet" }]}
            editHint={tbObserved
              ? "These symptoms were noted at registration; the patient was not flagged for suspected TB."
              : "Set the TB flag to Removed if TB is ruled out; the patient's red queue marker goes away."}
            validate={(d: TbDraft) => {
              // Same rule as the server: only a change to the flags or status is checked.
              const original = drafts.tb!;
              const changed = d.status !== original.status || [...d.red_flags].sort().join() !== [...original.red_flags].sort().join();
              return changed && isTbFlagged(d.status) && !meetsTbThreshold(d.red_flags)
                ? `A flagged patient needs ${TB_MIN_RED_FLAGS} or more red flags. Tick more, or set the flag to Removed.`
                : null;
            }}
            onSave={saved((d: TbDraft) => updateVisitTb(visitId, {
              red_flags: d.red_flags,
              flag_notes: d.flag_notes,
              doctor_notes: d.doctor_notes,
              status: d.status,
            }))}
          />
        </StationPanel>
      )}

      <StationPanel value="registration">
        <EditableRecordSection
          title="Visit Details"
          record={drafts.info}
          fields={visitInfoFields}
          canEdit={canEdit}
          editHint="Queue numbers must be unique for the date."
          validate={(d) => {
            if (!isValidQueueNo(d.queue_no)) return QUEUE_NO_ERROR;
            if (!d.visit_date) return "Visit date is required.";
            return null;
          }}
          onSave={saved((d: VisitInfoDraft) => updateVisitDetails(visitId, {
            queue_no: d.queue_no.trim().toUpperCase(),
            visit_date: d.visit_date,
            sticker_colour: d.sticker_colour || null,
          }))}
        />
        <EditableRecordSection
          title="Vitals"
          record={drafts.vitals}
          fields={VITALS_FIELDS}
          canEdit={canEdit}
          emptyDraft={{ height: "", weight: "", bmi: "", below_3rd_percentile: false, bp_systolic: "", bp_diastolic: "", bp_systolic_2: "", bp_diastolic_2: "", temperature: "", notes: "" }}
          derive={deriveBmi}
          validate={validateVitals}
          onSave={saved((d: VitalsDraft) => updateVisitVitals(visitId, {
            vitals: {
              ...d,
              bp_systolic: Number(d.bp_systolic),
              bp_diastolic: Number(d.bp_diastolic),
              bp_systolic_2: d.bp_systolic_2.trim() ? Number(d.bp_systolic_2) : null,
              bp_diastolic_2: d.bp_diastolic_2.trim() ? Number(d.bp_diastolic_2) : null,
            },
          }))}
        />
        <EditableRecordSection
          title="HEF"
          record={drafts.hef}
          fields={visit.hef?.know_of_hef != null ? EARLIER_HEF_FIELDS : HEF_FIELDS}
          canEdit={canEdit}
          emptyDraft={{ has_at_risk_card: "", has_hef: false, has_nssf: "", notes: "" }}
          onSave={saved((d: HefDraft) => updateVisitVitals(visitId, {
            hef: {
              ...d,
              has_at_risk_card: fromYesNo(d.has_at_risk_card),
              know_of_hef: d.know_of_hef === undefined ? undefined : fromYesNo(d.know_of_hef),
              has_nssf: fromYesNo(d.has_nssf),
            },
          }))}
        />
      </StationPanel>

      <StationPanel value="triage">
        <EditableRecordSection
          title="Visual Acuity"
          record={drafts.acuity}
          fields={earlierAcuity ? EARLIER_ACUITY_FIELDS : ACUITY_FIELDS}
          canEdit={canEdit}
          emptyDraft={{ suspected_eye_problems: false, notes: "" }}
          onSave={saved((d: AcuityDraft) => saveVisualAcuity({ visit_id: visitId, ...d }))}
        />
        <EditableRecordSection
          title="Presenting Complaint"
          record={drafts.complaint}
          fields={COMPLAINT_FIELDS}
          canEdit={canEdit}
          emptyDraft={{ history: "", red_flags: "", systems_review: "", drug_allergies: "" }}
          onSave={saved((d: ComplaintDraft) => savePresentingComplaint({ visit_id: visitId, ...d }))}
        />
        <EditableRecordSection
          title="Medical History"
          record={drafts.history}
          fields={HISTORY_FIELDS}
          canEdit={canEdit}
          emptyDraft={{ past: "", drug_and_treatment: "", family: "", social: "", systems_review: "" }}
          onSave={saved((d: HistoryDraft) => saveMedicalHistory({ visit_id: visitId, ...d }))}
        />
      </StationPanel>

      <StationPanel value="pharmacy">
        <VisitPrescriptions prescriptions={prescriptions} />
      </StationPanel>

      <StationPanel value="seva">
        <EditableRecordSection
          title={`${PARTNER_NGO_NAME} Notes`}
          record={drafts.seva}
          fields={sevaSpec}
          canEdit={canEdit}
          emptyDraft={{
            left_with_pinhole_new: "", left_without_pinhole_new: "", right_with_pinhole_new: "", right_without_pinhole_new: "",
            left_with_glasses_new: "", right_with_glasses_new: "", refer_optician: false,
            diagnosis: "", referral: "", date_of_referral: "", notes: "",
          }}
          onSave={saved((d: SevaDraft) => postSeva({
            leftWithPinholeNew: d.left_with_pinhole_new,
            leftWithoutPinholeNew: d.left_without_pinhole_new,
            rightWithPinholeNew: d.right_with_pinhole_new,
            rightWithoutPinholeNew: d.right_without_pinhole_new,
            leftWithGlassesNew: d.left_with_glasses_new,
            rightWithGlassesNew: d.right_with_glasses_new,
            diagnosis: d.diagnosis,
            dateOfReferral: d.date_of_referral,
            referral: d.referral,
            referOptician: d.refer_optician,
            notes: d.notes,
          }, visitId))}
        />
      </StationPanel>

      <StationPanel value="physio">
        <EditableRecordSection
          title="Physiotherapy"
          record={drafts.physio}
          fields={PHYSIO_FIELDS}
          canEdit={canEdit}
          emptyDraft={{ notes: "", painpoints: [] }}
          onSave={saved((d: PhysioDraft) => postPhysiotherapy(d, visitId))}
        />
      </StationPanel>

      <StationPanel value="dental">
        <EditableRecordSection
          title="Dental"
          record={drafts.dental}
          fields={DENTAL_FIELDS}
          canEdit={canEdit}
          emptyDraft={{ notes: "", referral_needed: false }}
          onSave={saved((d: DentalDraft) => postDental(visitId, d))}
        />
      </StationPanel>

      <StationPanel value="consult">
        <EditableRecordSection
          title="Consultation"
          record={drafts.consult}
          fields={consultSpec}
          canEdit={canEdit}
          emptyDraft={{ notes: "", prescription: "", condition_categories: null }}
          readOnlyItems={visit.consultation?.doctor_names?.length
            ? [{ label: "Seen by", value: formatDoctors(visit.consultation.doctor_names) }]
            : []}
          onSave={saved((d: ConsultDraft) => postConsultation({
            notes: d.notes,
            prescription: d.prescription,
            conditionCategories: d.condition_categories,
            requireReferral: visit.referrals.length > 0,
            referral: null,
          }, visitId))}
        />
        <EditableRecordSection
          title="Referral"
          record={drafts.referral}
          fields={referralSpec}
          canEdit={canEdit}
          emptyMessage="No referral for this visit."
          readOnlyItems={visit.referrals[0]?.signer_name
            ? [{ label: "Signed By", value: visit.referrals[0].signer_name }]
            : []}
          editHint="The saved signature is kept unchanged. To re-sign or print, use Sign / print."
          validate={(d: ReferralDraft) => d.reason.length > MAX_REFERRAL_REASON
            ? `Reason for referral can be at most ${MAX_REFERRAL_REASON} characters, so the letter stays on one page.` : null}
          actions={canEdit && patient && (
            <ReferralFormButton
              visitId={visitId}
              patient={patient}
              hasReferral={visit.referrals.length > 0}
              onChanged={onSaved}
              autoOpen={openReferral}
            />
          )}
          onSave={saved((d: ReferralDraft) => postReferral({
            referralDate: d.referral_date,
            referralType: d.destinations,
            illness: d.illness,
            duration: d.duration,
            reason: d.reason,
            doctorName: d.doctor_name || null,
            // Resending the saved strokes keeps the original signer and signing time.
            signature: visit.referrals[0]?.signature ?? null,
          }, visitId))}
        />
      </StationPanel>
    </Tabs>
  );
}
