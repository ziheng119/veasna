"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUserStore } from "@/stores/useUserStore";
import { can } from "@/lib/permissions";
import { hostToday } from "@/stores/useHostClockStore";
import { downloadWorkbook } from "@/lib/api/downloadWorkbook";

/**
 * Downloads the pharmacy stock as an Excel workbook: every drug with its unit, counts, total
 * stock level and stock status. Shown with the "Print and download" permission, like the patient
 * data download.
 */
export default function DownloadStockButton() {
  const user = useUserStore((state) => state.user);
  const [busy, setBusy] = useState(false);
  if (!can(user, "print")) return null;

  const download = async () => {
    setBusy(true);
    try {
      const saved = await downloadWorkbook("export/pharmacy", `veasna-pharmacy-stock-${hostToday()}.xlsx`, user?.token,
        { fallback: "Unable to download the pharmacy stock." });
      if (saved) toast.success("Pharmacy stock workbook ready.");
      else toast("There are no drugs in the pharmacy yet.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to download the pharmacy stock.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button type="button" variant="outline" disabled={busy} aria-busy={busy} onClick={() => void download()}>
      <Download className="size-4" aria-hidden="true" />
      {busy ? "Preparing..." : "Download stock (Excel)"}
    </Button>
  );
}
