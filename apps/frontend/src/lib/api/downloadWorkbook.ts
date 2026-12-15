import { backend_url } from "@/constants/env_variable";
import { downloadFile } from "@/components/analytics/exportCsv";
import { apiFetch, readError } from "@/lib/api/request";

const workbookType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const zipFileHeader = 0x504b0304;

/**
 * Downloads an Excel workbook from the host (`path` under /api) and saves it as `filename`.
 * Resolves false when the host has nothing to put in it (204). Throws with a message to show
 * when the request fails or what came back is not an Excel file.
 */
export async function downloadWorkbook(path: string, filename: string, token: string | undefined,
  { timeoutMs, fallback = "Download failed", invalid = "The host returned an invalid Excel file. Please try again." }:
    { timeoutMs?: number; fallback?: string; invalid?: string } = {}): Promise<boolean> {
  const res = await apiFetch(`${backend_url}/api/${path}`, {
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}` },
    timeoutMs,
  });
  if (!res.ok) throw new Error(await readError(res, fallback));
  if (res.status === 204) return false;
  const workbook = await res.blob();
  const header = new DataView(await workbook.slice(0, 4).arrayBuffer());
  if (workbook.type !== workbookType || header.byteLength !== 4 || header.getUint32(0) !== zipFileHeader) {
    throw new Error(invalid);
  }
  downloadFile(workbook, filename);
  return true;
}
