"use client";

import { Printer } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import type { PartnerNgoReferralType } from "@/lib/api/analytics";
import { can } from "@/lib/permissions";
import { writeAndPrint } from "@/lib/printDocument";
import { letterheadLogoUrl } from "@/constants/letterhead";
import { useUserStore } from "@/stores/useUserStore";
import { partnerNgoLetterCount, partnerNgoLettersHtml } from "./PartnerNgoReferralDocument";

/** Opens the print window with a referral letter for every patient in the tables. Call it straight from a click. */
export function printPartnerNgoLetters(types: PartnerNgoReferralType[]): boolean {
  if (partnerNgoLetterCount(types) === 0) { toast("No referrals to print."); return false; }
  const popup = window.open("", "_blank");
  if (!popup) { toast.error("Allow pop-ups to print referral letters."); return false; }
  writeAndPrint(popup, partnerNgoLettersHtml(types, { logoUrl: letterheadLogoUrl() }));
  return true;
}

/**
 * "Print referral letters" for the Partner NGO referral tables: one letter per patient shown, each on
 * its own page. Needs the "Print and download" permission, like Consult referrals; hidden without it.
 */
export default function PrintPartnerNgoLetters({ types, disabled = false }: { types: PartnerNgoReferralType[]; disabled?: boolean }) {
  const allowed = useUserStore((state) => can(state.user, "print"));
  if (!allowed) return null;
  const count = partnerNgoLetterCount(types);
  return (
    <Button type="button" variant="outline" size="sm" disabled={disabled || count === 0}
      onClick={() => printPartnerNgoLetters(types)}
      title={count ? `Print ${count} referral ${count === 1 ? "letter" : "letters"}, one per page` : "No referrals to print"}>
      <Printer className="size-4" aria-hidden="true" />
      Print referral letters{count > 0 && ` (${count})`}
    </Button>
  );
}
