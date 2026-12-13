"use client";

import SavedRecordFields from "@/components/shared/SavedRecordFields";
import { PARTNER_NGO_NAME } from "@/constants/partnerNgo";
import { useSavedRecordAccess } from "@/hooks/useSavedRecordAccess";
import { useCallback, useState } from "react";
import SaveButton from "../shared/SaveButton";
import { SaveAndNextButton, StationDonePrompt, useSaveBeforeNext } from "../shared/StationFlow";
import { LiveRecordNotice, useLiveRecord } from "../shared/LiveRecord";
import VerticalLabelInputPair from "../shared/VerticalLabelInputPair";
import toast from "react-hot-toast";
import { Seva } from "@/lib/types/seva";
import { QueuedPatient } from "@/lib/types/patient";
import { getSeva } from "@/lib/api/visit/seva/getSeva";
import { postSeva } from "@/lib/api/visit/seva/postSeva";
import formatDate from "@/helper/format_date";
import StationForm from "../shared/StationForm";
import EyeReadingsGrid, { EMPTY_EYE_READINGS, EYE_READING_FIELDS, EyeReadingField, EyeReadings, REQUIRED_EYE_READING_FIELDS } from "../shared/EyeReadingsGrid";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SevaReferral, sevaReferralChoices } from "@/constants/sevaReferral";
import { useFormOptions } from "@/stores/useFormOptionsStore";
import { normalizeSnellenFields, SNELLEN_ERROR } from "@/lib/snellen";
import { useRecordLoad } from "@/hooks/useRecordLoad";
import { getTriageRecord } from "@/lib/api/triage/triageService";
import { VisualAcuity } from "@/lib/types/visualAcuity";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

// Radix Select items cannot have an empty value, so "no referral" needs a stand-in.
const NO_REFERRAL = "none";

// Each eye reading and its field in the partner NGO record (left_with_pinhole -> leftWithPinholeNew).
type SevaReadingKey = Exclude<keyof Seva, "diagnosis" | "dateOfReferral" | "referral" | "referOptician" | "notes">;
const sevaKey = (field: EyeReadingField) =>
  `${field.replace(/_(\w)/g, (_, letter: string) => letter.toUpperCase())}New` as SevaReadingKey;

interface Props {
  patient: QueuedPatient;
}

// The saved partner NGO record (null when there is none) and, for a new record, Triage's Visual
// Acuity notes to start the Notes box with.
interface SevaLoad {
  seva: Seva | null;
  triageNotes: string;
}

// Loads the record; with none saved yet, also Triage's notes on the patient's eyes.
async function loadSeva(patientId: number, visitId: number): Promise<SevaLoad> {
  const seva = await getSeva(visitId);
  if (seva) return { seva, triageNotes: "" };
  const triage = await getTriageRecord<VisualAcuity>("visual-acuity", patientId, visitId);
  return { seva: null, triageNotes: triage?.notes?.trim() ?? "" };
}

// The form's values for a saved record (empty when there is none, but for Triage's notes copied
// into Notes, which staff can edit), in the order the form saves them.
function sevaFormValues({ seva: data, triageNotes }: SevaLoad) {
  return {
    readings: Object.fromEntries(EYE_READING_FIELDS.map((field) => [field, data?.[sevaKey(field)] ?? ""])) as EyeReadings,
    diagnosis: data?.diagnosis ?? "",
    dateOfReferral: data?.dateOfReferral ? formatDate(data.dateOfReferral) : "",
    referral: (data?.referral ?? "") as SevaReferral,
    referOptician: data?.referOptician ?? false,
    additionalNotes: data ? data.notes ?? "" : triageNotes,
  };
}

const CHECKBOX_CLASS = "bg-background data-[state=checked]:bg-primary data-[state=checked]:border-primary";

export default function SevaNotesContainer({ patient }: Props) {
  const { editable, saved, markSaved, savedVersion } = useSavedRecordAccess(patient.visit_id);
  const [readings, setReadings] = useState<EyeReadings>(EMPTY_EYE_READINGS);
  const [diagnosis, setDiagnosis] = useState<string>("");
  const [dateOfReferral, setDateOfReferral] = useState<string>("");
  const [referral, setReferral] = useState<SevaReferral>("");
  // Editable on the Station data page; a type saved on this visit stays a choice if since removed.
  const referralOptions = sevaReferralChoices(useFormOptions("seva_referrals"), referral);
  const [additionalNotes, setAdditionalNotes] = useState<string>("");
  // "Suspected myopia" shows "Send to optician" (saved as refer_optician, listed on Analytics).
  const [referOptician, setReferOptician] = useState(false);
  const [myopiaOpen, setMyopiaOpen] = useState(false);
  const suspectedMyopia = myopiaOpen || referOptician;
  const setSuspectedMyopia = (on: boolean) => {
    setMyopiaOpen(on);
    if (!on) setReferOptician(false);
  };

  const load = useCallback(() => loadSeva(patient.patient_id, patient.visit_id), [patient.patient_id, patient.visit_id]);
  const show = useCallback((data: SevaLoad) => {
    markSaved(data.seva !== null);
    const values = sevaFormValues(data);
    setReadings(values.readings);
    setDiagnosis(values.diagnosis);
    setDateOfReferral(values.dateOfReferral);
    setReferral(values.referral);
    setReferOptician(values.referOptician);
    setAdditionalNotes(values.additionalNotes);
  }, [markSaved]);

  useRecordLoad(load, show, `Couldn't load the ${PARTNER_NGO_NAME} notes`);

  // Resolves to whether the notes were saved.
  const handleSave = async (): Promise<boolean> => {
    if (!editable) return false;
    const normalized = normalizeSnellenFields(readings);
    if (!normalized) {
      toast.error(SNELLEN_ERROR);
      return false;
    }

    setReadings(normalized);
    const fractions = Object.fromEntries(EYE_READING_FIELDS.map((field) => [sevaKey(field), normalized[field]])) as Record<SevaReadingKey, string>;
    const data: Seva = {
      ...fractions,
      diagnosis: diagnosis,
      dateOfReferral: dateOfReferral,
      referral: referral,
      referOptician,
      notes: additionalNotes,
    };

    try {
      await postSeva(data, patient.visit_id);
      markSaved();
      toast.success("Save Success");
      return true;
    } catch (error) {
      toast.error("An error has occurred");
      return false;
    }
  };
  // Next on the queue card saves this form first.
  useSaveBeforeNext(patient.visit_id, savedVersion, { readings, diagnosis, dateOfReferral, referral, referOptician, additionalNotes }, handleSave);
  // Saves made for this visit on another device show here too.
  const live = useLiveRecord({
    visitId: patient.visit_id, savedVersion, values: { readings, diagnosis, dateOfReferral, referral, referOptician, additionalNotes },
    load, apply: show, valuesOf: sevaFormValues,
    draft: { form: "seva", restore: (draft: ReturnType<typeof sevaFormValues>) => {
      setReadings(draft.readings);
      setDiagnosis(draft.diagnosis);
      setDateOfReferral(draft.dateOfReferral);
      setReferral(draft.referral);
      setReferOptician(draft.referOptician ?? false);
      setAdditionalNotes(draft.additionalNotes);
    } },
  });

  // With glasses is optional, so only the pinhole readings are needed to finish.
  const eyeReadingsComplete = REQUIRED_EYE_READING_FIELDS.every((field) => Boolean(readings[field]));

  const buttons = (
    <>
      <SaveButton onClick={handleSave} disabled={!editable} />
      <SaveAndNextButton patient={patient} onSave={handleSave} ready={saved || (eyeReadingsComplete && diagnosis.trim() !== "")}
        locked={saved && !editable} disabled={!editable && !saved} hint="Take the eye readings without and with pinhole, and write a diagnosis, to finish" />
    </>
  );

  // In the open patient's column on the partner NGO page (StationSurface), under what was recorded before.
  return (
    <StationForm station="seva" title={`${PARTNER_NGO_NAME} Notes`} footer={buttons} footerDisabled={!editable}>
      <StationDonePrompt patient={patient} done={saved} />
      <LiveRecordNotice live={live} />
      <SavedRecordFields locked={!editable}>
        {/* The eye check: Triage only asks about the eyes, so the readings are taken here. */}
        <section aria-labelledby="seva-eye-readings" className="space-y-4">
          <h2 id="seva-eye-readings" className="text-[15px] font-semibold">Visual acuity</h2>
          <EyeReadingsGrid values={readings} onChange={(field, value) => setReadings((previous) => ({ ...previous, [field]: value }))} />
          <div className="rounded-lg border border-border p-3">
            <div className="flex items-start gap-2">
              <Checkbox id="seva-suspected-myopia" checked={suspectedMyopia} onCheckedChange={(c) => setSuspectedMyopia(c === true)}
                className={`mt-0.5 ${CHECKBOX_CLASS}`} />
              <Label htmlFor="seva-suspected-myopia">Suspected myopia</Label>
            </div>
            {suspectedMyopia && (
              <div className="mt-3 flex items-start gap-2 pl-6">
                <Checkbox id="seva-refer-optician" checked={referOptician} onCheckedChange={(c) => setReferOptician(c === true)}
                  aria-describedby="seva-refer-optician-hint" className={`mt-0.5 ${CHECKBOX_CLASS}`} />
                <div>
                  <Label htmlFor="seva-refer-optician">Send to optician</Label>
                  <p id="seva-refer-optician-hint" className="mt-1 text-xs text-muted-foreground">Listed on the Analytics page.</p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Kept deliberately simple: the fields may change with the partner NGO's requests. Notes
            start with what Triage wrote about the eyes. */}
        <div className="flex w-full">
          <VerticalLabelInputPair
            label="Notes"
            onChangeFunction={setAdditionalNotes}
            value={additionalNotes}
          />
        </div>

        <div className="flex flex-col gap-2 w-full">
          <h2 id="seva-referral-heading" className="text-[15px] font-semibold">Referral needed</h2>
          <Select
            value={referral || NO_REFERRAL}
            onValueChange={(value) =>
              setReferral(value === NO_REFERRAL ? "" : value)
            }
          >
            <SelectTrigger className="w-full" aria-labelledby="seva-referral-heading">
              <SelectValue />
            </SelectTrigger>
            <SelectContent
              side="bottom"
              avoidCollisions={false}
              className="bg-popover border-border"
            >
              <SelectItem value={NO_REFERRAL}>No referral</SelectItem>
              {referralOptions.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-2 w-full">
          <h2 id="seva-referral-date-heading" className="text-[15px] font-semibold">Date of Referral</h2>
          <input
            type="date"
            aria-labelledby="seva-referral-date-heading"
            placeholder="DD/MM/YYYY"
            className="bg-background border border-input rounded-sm p-2 w-40 text-foreground"
            onChange={(e) => setDateOfReferral(e.target.value)}
            value={dateOfReferral}
          />
        </div>

        <VerticalLabelInputPair
          label="Diagnosis"
          onChangeFunction={setDiagnosis}
          value={diagnosis}
        />

      </SavedRecordFields>
    </StationForm>
  );
}
