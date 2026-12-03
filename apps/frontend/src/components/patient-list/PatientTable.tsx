"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { PatientInfo } from '@/lib/types/patient';
import { PatientTableRow } from './PatientTableRow';
import { PersonIcon } from '@/assets/icons';
import { groupFamilies } from '@/lib/family';
import { DEFAULT_PATIENT_SORT, describeSort, nextPatientSort, PatientSort, PatientSortKey, sortPatients } from '@/lib/patientSort';
import { cn } from '@/lib/utils';
import { STABLE_SCROLLBAR } from '@/lib/pageLayout';

interface PatientTableProps {
    patients: PatientInfo[];
    // Everyone on the list before searching, for finding family members; defaults to patients.
    allPatients?: PatientInfo[];
    onViewPatient?: (patientId: number) => void
    onDeletePatient?: (patientId: number) => void;
    // Called after a family changed, to reload the list.
    onFamilyChanged?: () => void | Promise<unknown>;
}

// Columns in display order; every one but Actions sorts the list.
const COLUMNS: { key: PatientSortKey; label: string; width?: string }[] = [
  { key: 'english_name', label: 'English Name' },
  { key: 'khmer_name', label: 'Khmer Name' },
  { key: 'date_of_birth', label: 'Date of Birth', width: 'w-[8.5%]' },
  { key: 'age', label: 'Age', width: 'w-[5%]' },
  { key: 'sex', label: 'Sex', width: 'w-[5%]' },
  { key: 'phone_number', label: 'Phone No.', width: 'w-[9.5%]' },
  { key: 'address', label: 'Address' },
  { key: 'face_id', label: 'Unique ID', width: 'w-[12%]' },
  { key: 'last_visit_date', label: 'Last Seen', width: 'w-[8.5%]' },
  { key: 'current_station', label: 'Current Station', width: 'w-[10%]' },
];

// 30% less rounded than the usual card (rounded-xl) and header buttons (rounded-md).
const TABLE_RADIUS = 'rounded-[calc((var(--radius)_+_4px)*0.7)]';
const HEADER_RADIUS = 'rounded-[calc((var(--radius)_-_2px)*0.7)]';

const HEADER_TEXT = 'uppercase text-left text-xs font-medium text-muted-foreground tracking-wider';

export function PatientTable({ patients, allPatients = patients, onViewPatient, onDeletePatient, onFamilyChanged }: PatientTableProps) {
    // Kept in this page only: sorting is instant and doesn't change anyone else's list.
    const [sort, setSort] = useState<PatientSort>(DEFAULT_PATIENT_SORT);
    // Members of the same family sit together, where the first of them falls in the chosen order.
    const rows = useMemo(
      () => groupFamilies(sortPatients(patients, sort), (patient) => patient.family),
      [patients, sort],
    );

    // The scrollbar starts under the column headers (globals.css .scroll-below-head): their
    // height, kept up to date, moves the top of the scrollbar's track down.
    const scrollRef = useRef<HTMLDivElement>(null);
    const headRef = useRef<HTMLTableSectionElement>(null);
    useEffect(() => {
      const scroller = scrollRef.current, head = headRef.current;
      if (!scroller || !head || typeof ResizeObserver === 'undefined') return;
      const update = () => scroller.style.setProperty('--table-head', `${head.offsetHeight}px`);
      update();
      const observer = new ResizeObserver(update);
      observer.observe(head);
      return () => observer.disconnect();
    }, []);

    return (
      // Sized to its rows (no empty space under the last one), scrolling once it reaches the page bottom.
      <div className={cn("bg-card border border-border shadow-sm overflow-hidden xl:flex xl:min-h-0 xl:flex-col", TABLE_RADIUS)}>

        {/* The scrollbar's room is always kept, so columns don't shift when it comes and goes (e.g.
            while the list loads). */}
        <div ref={scrollRef} className={cn("scroll-below-head overflow-x-auto xl:min-h-0 xl:overflow-y-auto", STABLE_SCROLLBAR)}>
          <table className="w-full min-w-[1300px] table-fixed">
            <caption className="sr-only">
              Patients sorted by {COLUMNS.find((column) => column.key === sort.key)?.label}, {describeSort(sort)}
            </caption>
            <thead ref={headRef} className="bg-muted sticky top-0 z-10">
              <tr>
                {COLUMNS.map(({ key, label, width }, index) => {
                  const active = sort.key === key;
                  // Points the way the values grow: down for A to Z (ascending), up for Z to A.
                  const Arrow = sort.direction === 'asc' ? ArrowDown : ArrowUp;
                  return (
                    <th
                      key={key}
                      aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                      className={cn(width, 'py-1.5', index === 0 ? 'pl-4 pr-3' : 'px-3')}
                    >
                      <button
                        type="button"
                        onClick={() => setSort(nextPatientSort(sort, key))}
                        title={active ? "Reverse order" : `Sort by ${label}`}
                        className={cn(
                          HEADER_TEXT,
                          HEADER_RADIUS,
                          'flex w-full cursor-pointer items-center gap-1 px-2 py-1.5 transition-[color,background-color,box-shadow] duration-200',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          // The sorted column stands out: raised, darker and bolder, with a coloured arrow.
                          active
                            ? 'bg-background font-semibold text-foreground shadow-sm ring-1 ring-border'
                            : 'hover:bg-background/60 hover:text-foreground',
                        )}
                      >
                        <span className="truncate">{label}</span>
                        {/* Space is kept for the arrow on every column, so headers don't shift when sorting.
                            Keyed on the direction so the arrow replays its entrance when it flips. */}
                        <Arrow key={active ? sort.direction : 'idle'} aria-hidden="true"
                          className={cn('size-3.5 shrink-0', active ? 'text-primary animate-in fade-in zoom-in-50 duration-200 motion-reduce:animate-none' : 'invisible')} />
                      </button>
                    </th>
                  );
                })}
                <th className={cn(HEADER_TEXT, 'w-32 py-3 pl-5 pr-6')}>Actions</th>
              </tr>
            </thead>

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
