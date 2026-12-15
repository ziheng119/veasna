"use client"

import { StationTitle } from "@/components/shared/StationBadge";
import { formatQuantity } from "@/constants/drugUnits"
import React, { useEffect, useRef, useState } from "react"
import { Drug, PharmacyStats } from "@/lib/types/drug"
import { getDrugs, getPharmacyStats, dispenseDrug } from "@/lib/api/pharmacy/pharmacy"
import { useUserStore } from "@/stores/useUserStore"
import { can } from "@/lib/permissions"
import { useRealtimeStore } from "@/stores/useRealtimeStore"
import { DashboardStats } from "@/components/pharmacy/DashboardStats"
import DownloadStockButton from "@/components/pharmacy/DownloadStockButton"
import { MedicationTable } from "@/components/pharmacy/MedicationTable"
import { DispenseForm } from "@/components/pharmacy/DispenseForm"
import { retryableRequestId } from "@/lib/requestId"
import { PageCard } from "@/components/shared/PageCard"
import PageHeader from "@/components/shared/PageHeader"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { Settings } from "lucide-react"
import toast from "react-hot-toast"
import { PAGE_SHELL, PANEL_GRID, PANEL_WRAPPER } from "@/lib/pageLayout";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import PendingPrescriptions from "@/components/pharmacy/PendingPrescriptions"
import PatientPrescriptionHistory from "@/components/pharmacy/PatientPrescriptionHistory"
import { Boxes, ClipboardList, Users } from "lucide-react"
import QueuePatientPicker from "@/components/shared/QueuePatientPicker"
import { useReportOpenPatient } from "@/hooks/useOpenPatients"
import { StationDepartureNotice, StationFlowProvider } from "@/components/shared/StationFlow"
import { QueuedPatient } from "@/lib/types/patient"

// Prescriptions waiting to be dispensed come first: they are the pharmacy's main queue.
const PHARMACY_TABS = [
  { value: "prescriptions", label: "Prescriptions to dispense", icon: ClipboardList },
  { value: "inventory", label: "Inventory", icon: Boxes },
  { value: "patients", label: "Patients", icon: Users },
]

export default function Pharmacy() {
    const [drugs, setDrugs] = useState<Drug[]>([])
    const [stats, setStats] = useState<PharmacyStats | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [tab, setTab] = useState("prescriptions")
    // The patient picked in the Pharmacy queue; their prescriptions are shown. None shows all.
    const [selectedPatient, setSelectedPatient] = useState<QueuedPatient | null>(null)
    // Other devices' queues show this patient as being seen while they're open here.
    useReportOpenPatient("pharmacy", selectedPatient?.visit_id)

    // Dispensing changes stock: the "Pharmacy stock" permission (the host refuses it otherwise).
    const canDispense = useUserStore((state) => can(state.user, "pharmacy"))
    // Prescribing elsewhere changes available stock; reload when another device makes a change.
    const revision = useRealtimeStore((state) => state.revision)


    async function fetchData() {
      try {
        const [drugsData, statsData] = await Promise.all([
          getDrugs(),
          getPharmacyStats(),
        ]);
        setDrugs(drugsData);
        setStats(statsData);
      } catch (error) {
        toast.error("Failed to load pharmacy data.");
      } finally {
        setIsLoading(false);
      }
    }

    useEffect(() => {
      fetchData();
    }, [revision]);

    // Sent again if Dispense is pressed after a failure, so a dispense the host already made isn't repeated.
    const dispenseRequest = useRef(retryableRequestId());
    const handleDispense = async (drugId: number, quantity: number) => {
      const drug = drugs.find(d => d.id === drugId);
      if (!drug) return;

      try {
        const updatedDrug = await dispenseDrug(drugId, quantity, dispenseRequest.current.get(`${drugId}:${quantity}`));
        dispenseRequest.current.saved();
        setDrugs(prev => prev.map(d => d.id === drugId ? updatedDrug : d));
        if (stats) {
          const newStats = await getPharmacyStats();
          setStats(newStats);
        }
        toast.success(`Dispensed ${formatQuantity(quantity, drug.unit)} × ${drug.drug_name}. ${formatQuantity(updatedDrug.available_count ?? updatedDrug.stock_count, drug.unit)} available.`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to dispense medication.");
        // Stock may have changed on another device; show the current counts.
        void fetchData();
      }
    };

    return (
      <div className={PAGE_SHELL}>
        <PageHeader title="Pharmacy" actions={<>
          <DownloadStockButton />
          <Button asChild variant="outline">
            <Link href="/pharmacy/dashboard"><Settings aria-hidden="true" />Manage inventory</Link>
          </Button>
        </>} />

        {stats && <DashboardStats stats={stats} />}

        <Tabs value={tab} onValueChange={setTab} className="gap-4 xl:min-h-0 xl:flex-1">
          {/* Same section tabs as the registration form: a muted track, the open section in brand blue. */}
          <TabsList aria-label="Pharmacy sections" className="grid w-full grid-cols-3 bg-muted/80">
            {PHARMACY_TABS.map(({ value, label, icon: Icon }) => (
              <TabsTrigger key={value} value={value} title={label}
                className="min-w-0 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                <Icon aria-hidden="true" />
                <span className="truncate">{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="prescriptions" className="mt-0">
            {/* Pharmacy is the last station for prescribed patients: Finish completes their visit. */}
            <StationFlowProvider station="pharmacy" onSelectPatient={setSelectedPatient}>
              <div className={PANEL_GRID}>
                <QueuePatientPicker
                  station="pharmacy"
                  onSelectPatient={setSelectedPatient}
                  selectedVisitId={selectedPatient?.visit_id}
                />
                <div data-tour="pharmacy-prescriptions" className={`${PANEL_WRAPPER} xl:col-span-8`}>
                  <PageCard
                    title={<StationTitle station="pharmacy">{selectedPatient ? `Prescriptions for ${selectedPatient.english_name || "this patient"}` : "Prescriptions to dispense"}</StationTitle>}
                    action={selectedPatient && (
                      <button type="button" className="text-sm text-primary underline" onClick={() => setSelectedPatient(null)}>Show all</button>
                    )}
                    contentClassName="px-0"
                  >
                    {/* The patient open here was finished on another device. */}
                    {!selectedPatient && <StationDepartureNotice className="mx-6 mb-4" />}
                    <PendingPrescriptions patient={selectedPatient} onStockChanged={() => void fetchData()} />
                  </PageCard>
                </div>
              </div>
            </StationFlowProvider>
          </TabsContent>

          <TabsContent value="inventory" className="mt-0 xl:min-h-0">
            <div className={PANEL_GRID}>
              {/* Medication Table */}
              <div className={`${PANEL_WRAPPER} xl:col-span-8`}>
                <MedicationTable drugs={drugs} isLoading={isLoading} />
              </div>

              {/* Dispense Sidebar */}
              <div className={`${PANEL_WRAPPER} xl:col-span-4`}>
                <PageCard title="Dispense Medication">
                  {canDispense
                    ? <DispenseForm drugs={drugs} onDispense={handleDispense} />
                    : <p className="text-sm text-muted-foreground">Dispensing needs the &quot;Pharmacy stock&quot; permission. Ask the admin to turn it on in Accounts.</p>}
                </PageCard>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="patients" className="mt-0">
            <PageCard title="Patients: prescribed and dispensed" contentClassName="px-0">
              <PatientPrescriptionHistory />
            </PageCard>
          </TabsContent>
        </Tabs>
      </div>
    )
}
