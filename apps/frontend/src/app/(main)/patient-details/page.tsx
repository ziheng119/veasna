"use client"

import { useRouter, useSearchParams } from "next/navigation";
import { PARTNER_NGO_NAME } from "@/constants/partnerNgo";
import { useEffect, useState, useMemo, useCallback } from "react";
import { useUserStore } from "@/stores/useUserStore";
import { ArrowLeftIcon, SearchIcon, CalendarIcon, ChevronRightIcon, Lock, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { deleteVisit } from "@/lib/api/visit/adminEdits";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import PatientInfoCard, { PatientRecord } from "@/components/patient-details/PatientInfoCard";
import VisitRecordTabs from "@/components/patient-details/VisitRecordTabs";
import { clearPatientCache, getPatient } from "@/lib/api/patient/getPatients";
import { clearVisitCache, getVisit } from "@/lib/api/visit/getVisit";
import { can, canEditSavedData, canEditVisit as canEditVisitFor, isAdmin } from "@/lib/permissions";
import { hostToday } from "@/stores/useHostClockStore";
import formatDate from "@/helper/format_date";
import { VisitDetails, VisitSummary } from "@/lib/types/visit";
import { PAGE_SHELL, PANEL_SCROLL, PANEL_WRAPPER, STABLE_SCROLLBAR } from "@/lib/pageLayout";
import { ENTER, ENTER_FAST, PRESS } from "@/lib/motion";
import { cn } from "@/lib/utils";

// Back buttons nudge their arrow on hover, like the analytics page.
const BACK_BUTTON = cn("group flex items-center gap-2 rounded-full", PRESS);
const BACK_ARROW = "w-4 h-4 transition-transform duration-200 group-hover:-translate-x-0.5 motion-reduce:transform-none";
// Stagger the first few visit cards; later ones appear together so long lists stay quick.
const MAX_STAGGERED_VISITS = 8;

interface PatientData {
  patient: PatientRecord;
  visits: VisitSummary[];
}

/**
 * A patient's demographics and full visit history. Every account can read it and correct the
 * patient details. A visit's records are changed one section at a time: by the admin on any visit,
 * by other accounts only on their day's visit (earlier visits are read-only for them, as the server
 * enforces). Only an admin deletes a visit.
 */
export default function PatientDetailsPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const patientId = Number(searchParams.get('id'));
  // Opened from a patient's card in a station queue (Past visits): Back returns there. Only paths in
  // this app are followed.
  const from = searchParams.get('from');
  const backTo = from && from.startsWith('/') && !from.startsWith('//') ? from : null;
  const token = useUserStore((state) => state.user?.token);
  const user = useUserStore((state) => state.user);
  const canEdit = canEditSavedData(user);
  // Deleting a visit can't be undone, so it stays with the admin account.
  const canDelete = useUserStore((state) => isAdmin(state.user?.role));
  // Without "See past visits" the host sends only this account's day's visits.
  const seesPastVisits = can(user, "view_past_visits");

  const [patientData, setPatientData] = useState<PatientData | null>(null);
  const [selectedVisitId, setSelectedVisitId] = useState<number | null>(null);
  const [visitDetails, setVisitDetails] = useState<VisitDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingVisit, setIsLoadingVisit] = useState(false);
  const [dateSearch, setDateSearch] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!patientId) {
      setIsLoading(false);
      return;
    }
    if (!token) return;

    setIsLoading(true);
    getPatient(patientId, token)
      .then(data => {
        if (data) setPatientData(data);
      })
      .catch(console.error)
      .finally(() => setIsLoading(false));
  }, [patientId, token]);

  const filteredVisits = useMemo(() => {
    if (!patientData?.visits) return [];
    if (!dateSearch.trim()) return patientData.visits;
    return patientData.visits.filter(visit => visit.visit_date.includes(dateSearch));
  }, [patientData?.visits, dateSearch]);

  const handleVisitClick = async (visit: VisitSummary) => {
    if (!token) return;
    setSelectedVisitId(visit.visit_id);
    setIsLoadingVisit(true);
    try {
      setVisitDetails(await getVisit(visit.visit_id, token));
    } catch (error) {
      console.error('Error fetching visit details:', error);
    } finally {
      setIsLoadingVisit(false);
    }
  };

  // Opened with &visit=<id> (and &signReferral=1, from Analytics "Sign in record"): that visit opens,
  // on Consultation with the referral form open. The parameters are removed so a reload doesn't redo it.
  const openVisitId = Number(searchParams.get('visit')) || null;
  const signReferral = searchParams.get('signReferral') === '1';
  const [referralVisitId, setReferralVisitId] = useState<number | null>(null);
  useEffect(() => {
    if (!openVisitId || !patientData) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete('visit');
    params.delete('signReferral');
    router.replace(`/patient-details?${params}`);
    const visit = patientData.visits.find(item => item.visit_id === openVisitId);
    if (!visit) return;
    if (signReferral) setReferralVisitId(visit.visit_id);
    void handleVisitClick(visit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openVisitId, patientData]);

  // After an edit, reload the visit and the visit list (queue number, date and badges).
  const reloadSelectedVisit = useCallback(async () => {
    if (!token || selectedVisitId === null) return;
    clearVisitCache(selectedVisitId);
    clearPatientCache(patientId);
    const [details, patient] = await Promise.all([
      getVisit(selectedVisitId, token),
      getPatient(patientId, token),
    ]);
    if (details) setVisitDetails(details);
    if (patient) setPatientData(patient);
  }, [token, selectedVisitId, patientId]);

  // The patient's details were saved on another device since this page loaded them.
  const reloadPatient = useCallback(async () => {
    if (!token) return;
    clearPatientCache(patientId);
    const patient = await getPatient(patientId, token).catch(() => null);
    if (patient) setPatientData(patient);
  }, [token, patientId]);

  const handleBackToVisitList = () => {
    setSelectedVisitId(null);
    setVisitDetails(null);
    setReferralVisitId(null);
  };

  // Admin only: removes the selected visit (e.g. registered by mistake) and returns to the list.
  const handleDeleteVisit = async () => {
    if (!token || selectedVisitId === null) return;
    setDeleting(true);
    try {
      await deleteVisit(selectedVisitId);
      clearVisitCache(selectedVisitId);
      clearPatientCache(patientId);
      const patient = await getPatient(patientId, token);
      if (patient) setPatientData(patient);
      setConfirmDelete(false);
      handleBackToVisitList();
      toast.success("Visit deleted.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to delete the visit.");
    } finally {
      setDeleting(false);
    }
  };

  if (isLoading) {
    return <div className="flex items-center justify-center h-screen">Loading patient details...</div>;
  }

  if (!patientData) {
    return <div className="flex items-center justify-center h-screen">Patient not found.</div>;
  }

  const { patient, visits } = patientData;
  const selectedSummary = visits.find(visit => visit.visit_id === selectedVisitId);
  // Visits this account can't change are read-only (the server sends `editable` per visit).
  const canEditVisit = canEditVisitFor(user, selectedSummary);
  // The visit on the host's clinic day is the current one; every other visit is a past one.
  const today = hostToday();
  const isCurrent = (visitDate: string | null | undefined) => visitDate === today;

  return (
    <div className={PAGE_SHELL}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <Button
          variant="ghost"
          onClick={() => router.push(backTo ?? '/patient-list')}
          className={BACK_BUTTON}
        >
          <ArrowLeftIcon className={BACK_ARROW} />
          {backTo ? 'Back to queue' : 'Back to Patient List'}
        </Button>
        {!canEdit && (
          <p className="text-sm text-muted-foreground">Read-only. This account can&apos;t change saved data.</p>
        )}
      </div>

      {/* Main Layout: Patient Info (Left 1/3) + Visits/Details (Right 2/3) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 xl:grid-rows-1 xl:min-h-0 xl:flex-1">
        <div className={cn("lg:col-span-1", PANEL_SCROLL, STABLE_SCROLLBAR, ENTER)}>
          <PatientInfoCard
            patient={patient}
            // Without "Edit past visits", only a patient with a visit this account may change (queued today).
            canEdit={canEdit && (user?.role === "admin" || visits.some(visit => visit.editable))}
            onSaved={(updated) => setPatientData(previous => previous && { ...previous, patient: { ...previous.patient, ...updated } })}
            onStale={reloadPatient}
          />
        </div>

        {/* Right Side: Visits List OR Visit Details */}
        <div className={`min-w-0 lg:col-span-2 ${PANEL_WRAPPER}`}>
          {selectedVisitId === null ? (
            <Card key="visit-list" className={cn("xl:min-h-0 xl:max-h-full", ENTER_FAST)}>
              <CardHeader>
                <div>
                  <CardTitle>Visit History</CardTitle>
                  <CardDescription>
                    {visits.length} total visits
                    {!seesPastVisits && " shown. Earlier visits need the \"See past visits\" permission."}
                  </CardDescription>
                </div>
                <div className="relative mt-4">
                  <SearchIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    type="date"
                    placeholder="Search by date..."
                    value={dateSearch}
                    onChange={(e) => setDateSearch(e.target.value)}
                    className="pl-10"
                  />
                </div>
              </CardHeader>
              <CardContent className={cn(PANEL_SCROLL, STABLE_SCROLLBAR, "xl:flex-1")}>
                {/* Padding leaves room for the hover lift and focus ring inside the scrolling panel. */}
                <div className="space-y-3 p-1">
                  {filteredVisits.length === 0 ? (
                    <p className="text-center text-muted-foreground py-8">
                      {dateSearch ? 'No visits found for this date' : 'No visits recorded'}
                    </p>
                  ) : (
                    filteredVisits.map((visit, index) => {
                      const current = isCurrent(visit.visit_date);
                      return (
                      <button
                        type="button"
                        key={visit.visit_id}
                        onClick={() => handleVisitClick(visit)}
                        style={{ animationDelay: `${Math.min(index, MAX_STAGGERED_VISITS) * 40}ms` }}
                        className={cn(
                          "group block w-full cursor-pointer rounded-xl border p-4 text-left",
                          current ? "border-primary/60 bg-primary/5 ring-1 ring-primary/30" : "border-border bg-card",
                          "transition duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:translate-y-0 motion-reduce:transform-none",
                          ENTER_FAST, PRESS,
                        )}
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-2">
                              <CalendarIcon className="h-5 w-5 text-primary" />
                              <span className="font-bold text-lg text-foreground">
                                {formatDate(visit.visit_date)}
                              </span>
                              {current ? <Badge className="border-primary bg-primary text-primary-foreground">Current visit</Badge> : <Badge variant="inactive">Past visit</Badge>}
                            </div>
                            <div className="text-sm text-muted-foreground ml-7">
                              Queue: <span className="font-medium">{visit.queue_no}</span>
                            </div>
                            {/* What the visit has records for, in clinic order. */}
                            <div className="flex gap-2 mt-3 ml-7 flex-wrap">
                              {visit.has_tb_flag && <Badge variant="destructive">Suspected TB</Badge>}
                              {(visit.has_triage ?? visit.has_presenting_complaint) && <Badge variant="active">Triage</Badge>}
                              {visit.has_dental && <Badge variant="info">Dental</Badge>}
                              {visit.has_consultation && <Badge variant="secondary">Consultation</Badge>}
                              {visit.has_referral && <Badge variant="outline">Referral</Badge>}
                              {visit.has_physiotherapy && <Badge variant="warning">Physiotherapy</Badge>}
                              {visit.has_seva && <Badge variant="info">{PARTNER_NGO_NAME}</Badge>}
                              {!!visit.prescription_count && <Badge variant="success">{visit.prescription_count} {visit.prescription_count === 1 ? "medicine" : "medicines"}</Badge>}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            Updated: {new Date(visit.last_updated_at).toLocaleDateString()}
                            <ChevronRightIcon
                              aria-hidden="true"
                              className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-primary motion-reduce:transform-none"
                            />
                          </div>
                        </div>
                      </button>
                      );
                    })
                  )}
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card key="visit-details" className={cn("xl:min-h-0 xl:max-h-full", ENTER_FAST)}>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleBackToVisitList}
                    className={BACK_BUTTON}
                  >
                    <ArrowLeftIcon className={BACK_ARROW} />
                    Back to Visits
                  </Button>
                  {canDelete && (
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmDelete(true)}>
                      <Trash2 className="size-4" aria-hidden="true" />
                      Delete visit
                    </Button>
                  )}
                </div>
                <div className="mt-2">
                  {/* Prefer the loaded visit so edits to date or queue show at once. */}
                  <CardTitle className="flex items-center gap-2 text-2xl">
                    {formatDate(visitDetails?.visit_date ?? selectedSummary?.visit_date ?? null)}
                    {isCurrent(visitDetails?.visit_date ?? selectedSummary?.visit_date)
                      ? <Badge className="border-primary bg-primary text-primary-foreground">Current visit</Badge>
                      : <Badge variant="inactive">Past visit</Badge>}
                  </CardTitle>
                  <CardDescription className="text-base mt-1">
                    Queue {visitDetails?.queue_no ?? selectedSummary?.queue_no}
                  </CardDescription>
                  {canEdit && !canEditVisit && (
                    <p className={cn("mt-2 flex items-center gap-1.5 text-sm text-muted-foreground", ENTER_FAST)}>
                      <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                      Read-only: changing this visit needs the &quot;Edit past visits&quot; permission.
                    </p>
                  )}
                </div>
              </CardHeader>
              <CardContent className={cn(PANEL_SCROLL, STABLE_SCROLLBAR, "xl:flex-1")}>
                {isLoadingVisit ? (
                  <div className="space-y-4" aria-busy="true" aria-label="Loading visit details">
                    <div className="h-11 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />
                    {[0, 1].map((i) => (
                      <div key={i} className="h-40 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" style={{ animationDelay: `${i * 100}ms` }} />
                    ))}
                  </div>
                ) : visitDetails ? (
                  <VisitRecordTabs visit={visitDetails} canEdit={canEditVisit} onSaved={reloadSelectedVisit} patient={patient}
                    openReferral={referralVisitId === visitDetails.visit_id} />
                ) : (
                  <div className="flex items-center justify-center py-12">
                    <p className="text-muted-foreground">Failed to load visit details</p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      <ConfirmDialog open={confirmDelete} busy={deleting} title="Delete this visit?"
        description="The visit and all its records (triage, station notes, referral, TB flag and prescriptions) are removed for good. Pending prescriptions release their stock. The patient and their other visits stay."
        confirmLabel="Delete visit" onConfirm={handleDeleteVisit} onCancel={() => setConfirmDelete(false)} />
    </div>
  );
}
