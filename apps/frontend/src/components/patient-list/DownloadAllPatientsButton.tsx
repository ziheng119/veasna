"use client";

import { useState } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import toast from "react-hot-toast";
import { ChevronDown, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { backend_url } from "@/constants/env_variable";
import { useUserStore } from "@/stores/useUserStore";
import { can } from "@/lib/permissions";
import { downloadFile, toCsv } from "@/components/analytics/exportCsv";
import { hostToday } from "@/stores/useHostClockStore";
import { apiFetch, readError } from "@/lib/api/request";

const formats = [
  { extension: "xlsx", label: "Excel (.xlsx)" },
  { extension: "csv", label: "CSV (.csv)" },
] as const;
const workbookType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const zipFileHeader = 0x504b0304;

export default function DownloadAllPatientsButton() {
  const user = useUserStore((state) => state.user);
  const [busy, setBusy] = useState(false);
  if (!can(user, "print")) return null;

  const download = async (format: (typeof formats)[number]["extension"]) => {
    setBusy(true);
    try {
      const query = format === "xlsx" ? "?format=xlsx" : "";
      const res = await apiFetch(`${backend_url}/api/export/patients${query}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${user?.token}` },
        // Every patient and visit: allow longer than an ordinary request.
        timeoutMs: 120_000,
      });
      if (!res.ok) throw new Error(await readError(res, "Download failed"));
      if (res.status === 204) {
        toast("There are no patients to download yet.");
        return;
      }
      const filename = `veasna-all-patients-${hostToday()}.${format}`;
      if (format === "xlsx") {
        const workbook = await res.blob();
        const header = new DataView(await workbook.slice(0, 4).arrayBuffer());
        if (workbook.type !== workbookType || header.byteLength !== 4 || header.getUint32(0) !== zipFileHeader) {
          throw new Error("The host returned an invalid Excel file. Try again or choose CSV.");
        }
        downloadFile(workbook, filename);
        toast.success("Excel workbook ready.");
        return;
      }
      const rows: Record<string, string | number | boolean | null>[] = await res.json();
      if (!rows.length) {
        toast("There are no patients to download yet.");
        return;
      }
      const columns = Object.keys(rows[0]);
      downloadFile(toCsv([columns, ...rows.map(row => columns.map(column => row[column]))]), filename);
      toast.success(`Downloaded ${rows.length} rows.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to download patient data.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Menu.Root>
      <Menu.Trigger asChild disabled={busy}>
        <Button type="button" variant="outline" aria-busy={busy}>
          <Download className="size-4" aria-hidden="true" />
          {busy ? "Preparing..." : "Download patient data"}
          <ChevronDown className="size-4" aria-hidden="true" />
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={4} className="z-50 min-w-36 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
          {formats.map(({ extension, label }) => (
            <Menu.Item key={extension} onSelect={() => void download(extension)}
              className="cursor-pointer select-none rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground">
              {label}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
