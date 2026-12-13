import { Stethoscope } from "lucide-react";
import { OpenPatient } from "@/stores/useRealtimeStore";
import { stationLabel } from "@/constants/stations";
import { formatDoctors } from "@/stores/useConsultDoctorStore";
import { cn } from "@/lib/utils";

/**
 * On a queue card: the patient is open on a station page right now (on any device), so ushers don't
 * call them again. "With Dr Lim Huai Yang" at Consult once the doctor has said who they are, else "Being
 * seen"; `showStation` adds where (the clinic-wide queue on Registration).
 */
export default function BeingSeenBadge({ open, showStation = false, className }: { open: OpenPatient[]; showStation?: boolean; className?: string }) {
  if (!open.length) return null;
  const stations = Array.from(new Set(open.map((entry) => entry.station)));
  const doctors = Array.from(new Set(open.flatMap((entry) => (entry.doctor ? [entry.doctor] : []))));
  const who = doctors.length ? `With ${formatDoctors(doctors)}` : "Being seen";
  const where = showStation ? ` at ${stations.map((station) => stationLabel(station)).join(", ")}` : "";
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1 rounded-full bg-info-tint px-2 py-0.5 text-xs font-medium text-info-ink", className)}>
      <Stethoscope className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{who}{where}</span>
    </span>
  );
}
