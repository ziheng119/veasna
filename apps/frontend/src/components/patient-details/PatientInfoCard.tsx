"use client";

import { useMemo } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PersonIcon } from "@/assets/icons";
import EditableRecordSection, { FieldOption, FieldSpec } from "./EditableRecordSection";
import { calculateAge } from "@/helper/calculate_age";
import { unknownBirthDateText } from "@/lib/birthDate";
import { updatePatient } from "@/lib/api/patient/updatePatient";
import { PatientInfo } from "@/lib/types/patient";
import { useUserStore } from "@/stores/useUserStore";

type PatientDraft = {
  english_name: string;
  khmer_name: string;
  date_of_birth: string;
  // Typed when the date of birth is unknown; saved as 1 January of the year (estimated).
  age: string;
  sex: string;
  phone_number: string;
  address: string;
  nid: string;
};

const SEX_OPTIONS: FieldOption[] = [
  { value: "M", label: "Male" },
  { value: "F", label: "Female" },
];

// The patient record as returned by GET /api/patient/:id.
export type PatientRecord = PatientInfo & {
  last_updated_at?: string;
};

interface Props {
  patient: PatientRecord;
  canEdit: boolean;
  onSaved: (patient: PatientRecord) => void;
  // The details were saved on another device since this page loaded them: load them again.
  onStale: () => void;
}

/** Demographics of the patient, corrected by accounts that may edit them; the Unique ID is regenerated on save. */
export default function PatientInfoCard({ patient, canEdit, onSaved, onStale }: Props) {
  const token = useUserStore((state) => state.user?.token);

  const record = useMemo<PatientDraft>(() => ({
    english_name: patient.english_name ?? "",
    khmer_name: patient.khmer_name ?? "",
    // A date worked out from an age is edited as that age, not as the made-up 1 January.
    date_of_birth: patient.date_of_birth && !patient.date_of_birth_estimated ? patient.date_of_birth.split("T")[0] : "",
    age: patient.date_of_birth_estimated ? String(calculateAge(patient.date_of_birth) ?? "") : "",
    sex: patient.sex ?? "",
    phone_number: patient.phone_number ?? "",
    address: patient.address ?? "",
    nid: patient.nid ?? "",
  }), [patient]);

  const fields: FieldSpec<PatientDraft>[] = [
    { key: "english_name", label: "English Name", kind: "text" },
    { key: "khmer_name", label: "Khmer Name", kind: "text" },
    { key: "date_of_birth", label: "Date of Birth", kind: "birthDate",
      blankLabel: unknownBirthDateText(patient.date_of_birth, patient.date_of_birth_estimated) ?? "N/A" },
    { key: "age", label: "Age, if date of birth unknown", kind: "number", step: "1", editOnly: true },
    { key: "sex", label: "Sex", kind: "select", options: SEX_OPTIONS },
    { key: "phone_number", label: "Phone Number", kind: "text" },
    { key: "address", label: "Address", kind: "textarea", wide: true },
    { key: "nid", label: "Cambodian National Identity Card (NID)", kind: "text" },
  ];

  const age = calculateAge(patient.date_of_birth);
  const lastUpdated = patient.last_updated_at ?? patient.lastUpdated;

  const save = async (draft: PatientDraft) => {
    if (!token) throw new Error("User not authenticated");
    const result = await updatePatient(patient.id, {
      ...draft,
      sex: draft.sex as PatientInfo["sex"],
    }, token, patient.last_updated_at);
    // Saved elsewhere: what was typed stays, the saved details load underneath, and Save again
    // (now with their version) replaces them.
    if (result.conflict) onStale();
    if (!result.success) throw new Error(result.error);
    onSaved(result.data.patient);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-3">
          <PersonIcon className="h-8 w-8 text-primary" />
          <div>
            <CardTitle className="text-xl"><h1>{patient.english_name || "N/A"}</h1></CardTitle>
            <CardDescription>{patient.khmer_name || "N/A"}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <EditableRecordSection
          title="Patient Information"
          record={record}
          fields={fields}
          canEdit={canEdit}
          framed={false}
          editHint="If the date of birth is unknown, leave it blank and type the age: it is saved as 1 January of that year and shown as unknown. The Unique ID is regenerated from the names and date of birth when you save."
          // A typed date of birth replaces an age.
          derive={(d) => (d.date_of_birth && d.age ? { ...d, age: "" } : d)}
          readOnlyItems={[
            { label: "Unique ID", value: patient.face_id || "N/A" },
            { label: "Age", value: age === null ? "N/A" : `${age} years` },
            { label: "Family", value: patient.family ? `Family ${patient.family}` : "None" },
            { label: "Last Updated", value: lastUpdated ? new Date(lastUpdated).toLocaleString() : "N/A" },
          ]}
          validate={(d) => {
            if (!d.english_name.trim()) return "English name is required.";
            const age = d.age.trim();
            if (!d.date_of_birth && age && !(Number.isInteger(Number(age)) && Number(age) >= 0 && Number(age) <= 130)) {
              return "Age must be a whole number of years from 0 to 130, or leave it blank.";
            }
            if (!d.sex) return "Sex is required.";
            return null;
          }}
          onSave={save}
        />
      </CardContent>
    </Card>
  );
}
