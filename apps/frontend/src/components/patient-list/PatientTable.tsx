"use client";

import { useMemo, useState } from 'react';
import { PatientInfo } from '@/lib/types/patient';
import { PatientTableRow } from './PatientTableRow';
import { PersonIcon } from '@/assets/icons';
import { groupFamilies } from '@/lib/family';
import { DEFAULT_PATIENT_SORT, describeSort, nextPatientSort, PatientSort, PatientSortKey, sortPatients } from '@/lib/patientSort';
import { SortableColumn, SortableTableHead, TABLE_HEADER_TEXT, useStickyTableHead } from '@/components/shared/SortableTableHead';
import { cn } from '@/lib/utils';
import { STABLE_SCROLLBAR } from '@/lib/pageLayout';

interface PatientTableProps {
    patients: PatientInfo[];
    // Everyone on the list before searching, for finding family members; defaults to patients.
    allPatients?: PatientInfo[];
    onViewPatient?: (patientId: number) => void
    onDeletePatient?: (patientId: number) => void;
    // Called after a family changed or a patient was brought back into screening, to reload the list.
    onFamilyChanged?: () => void | Promise<unknown>;
}

// Columns in display order; every one but Actions sorts the list. Header labels wrap at spaces, so
// each width fits at least the label's longest word and its sort arrow (and the column's values);
// on wide screens (2xl) Date of Birth and Current Station get room for one line. The names and
// address share the rest: about 100px of text each at the table's narrowest (1002px of fixed
// columns in 1370px), so names wrap at spaces. (Widths are plain pixels: a fixed-layout table
// treats max()/calc() widths as automatic.)
const COLUMNS: SortableColumn<PatientSortKey>[] = [
  { key: 'queue_no', label: 'Queue No.', width: 'w-[108px]' },
  { key: 'english_name', label: 'English Name' },
  { key: 'khmer_name', label: 'Khmer Name' },
  { key: 'date_of_birth', label: 'Date of Birth', width: 'w-[120px] 2xl:w-[140px]' },
  { key: 'age', label: 'Age', width: 'w-[68px]' },
  { key: 'sex', label: 'Sex', width: 'w-[68px]' },
  { key: 'phone_number', label: 'Phone No.', width: 'w-[104px]' },
  { key: 'address', label: 'Address' },
  { key: 'face_id', label: 'Unique ID', width: 'w-[150px]' },
  { key: 'last_visit_date', label: 'Last Seen', width: 'w-[104px]' },
  { key: 'current_station', label: 'Current Station', width: 'w-[152px] 2xl:w-[184px]' },
];

// 30% less rounded than the usual card (rounded-xl).
const TABLE_RADIUS = 'rounded-[calc((var(--radius)_+_4px)*0.7)]';

export function PatientTable({ patients, allPatients = patients, onViewPatient, onDeletePatient, onFamilyChanged }: PatientTableProps) {
    // Kept in this page only: sorting is instant and doesn't change anyone else's list.
    const [sort, setSort] = useState<PatientSort>(DEFAULT_PATIENT_SORT);
    // Members of the same family sit together, where the first of them falls in the chosen order.
    const rows = useMemo(
      () => groupFamilies(sortPatients(patients, sort), (patient) => patient.family),
      [patients, sort],
    );

    const { scrollRef, headRef } = useStickyTableHead();

    return (
      // Sized to its rows (no empty space under the last one), scrolling once it reaches the page bottom.
      <div className={cn("bg-card border border-border shadow-sm overflow-hidden xl:flex xl:min-h-0 xl:flex-col", TABLE_RADIUS)}>

        {/* The scrollbar's room is always kept, so columns don't shift when it comes and goes (e.g.
            while the list loads). */}
        <div ref={scrollRef} className={cn("scroll-below-head overflow-x-auto xl:min-h-0 xl:overflow-y-auto", STABLE_SCROLLBAR)}>
          <table className="w-full min-w-[1370px] table-fixed">
            <caption className="sr-only">
              Patients sorted by {COLUMNS.find((column) => column.key === sort.key)?.label}, {describeSort(sort)}
            </caption>
            <SortableTableHead
              columns={COLUMNS}
              sort={sort}
              onSort={(key) => setSort(nextPatientSort(sort, key))}
              headRef={headRef}
              dense
              trailing={<th className={cn(TABLE_HEADER_TEXT, 'w-32 py-3 pl-3 pr-6')}>Actions</th>}
            />

            <tbody className="bg-card divide-y divide-border">
              {rows.map((patient, index) => (
                <PatientTableRow
                  key={patient.id}
                  index={index}
                  patient={patient}
                  allPatients={allPatients}
                  onViewPatient={onViewPatient}
                  onDeletePatient={onDeletePatient}
                  onFamilyChanged={onFamilyChanged}
                />
              ))}
            </tbody>
          </table>

          {patients.length === 0 && (
            <div className="text-center py-12">
              <PersonIcon className="mx-auto h-16 w-16 text-muted-foreground/50"/>
              <h3 className="mt-4 text-lg font-medium text-foreground">No Patients Found</h3>
              <p className="mt-2 text-muted-foreground">
                Try adjusting your search criteria or check your spelling.
              </p>
            </div>
          )}
        </div>
      </div>
    )
}
