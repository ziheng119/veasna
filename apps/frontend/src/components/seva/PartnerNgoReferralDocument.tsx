/* eslint-disable @next/next/no-img-element -- Standalone print document, not a Next route. */
import { unknownBirthDateText } from "@/lib/birthDate";
import type { PartnerNgoReferral, PartnerNgoReferralType } from "@/lib/api/analytics";
import { LETTERHEAD } from "@/constants/letterhead";
import { PARTNER_NGO_ORGANISATION } from "@/constants/partnerNgo";
import { formatReferralDay } from "@/constants/referral";
import { letterDocumentHtml, PrintOptions } from "@/components/doctors-consultation/ReferralDocument";

const BLANK = " "; // keeps an empty signature-block row its height, for writing by hand

function field(label: string, value?: string | null, className = "field") {
  return value?.trim() ? <div className={className}><strong>{label}</strong><span>{value}</span></div> : null;
}

/**
 * One Partner NGO referral letter: the screening letterhead, the referral type (the place the
 * patient is sent) and date, the patient, the diagnosis, and a sign-off in the partner NGO's name
 * with the signature, name and date left blank to fill in by hand. Laid out like the Consult letter.
 */
function PartnerNgoReferralPage({ row, destination, logoUrl }: { row: PartnerNgoReferral; destination: string } & PrintOptions) {
  // Dated the screening day, like the Consult letter; the referral date is the day to go.
  const letterDate = row.visitDate?.slice(0, 10);
  const referredTo = row.referralDate ? `${destination} on ${formatReferralDay(row.referralDate)}` : destination;
  return (<article>
    <header className="letterhead">
      {logoUrl && <img className="logo" src={logoUrl} alt={`${LETTERHEAD.organisation} logo`} />}
      <div className="organisation">
        <h1>{LETTERHEAD.organisation}</h1>
        <div>{LETTERHEAD.subtitle} · {PARTNER_NGO_ORGANISATION} referral</div>
      </div>
      <div className="meta">
        {letterDate && <div>Date: {letterDate}</div>}
        <div>Ref: {row.visitId}</div>
      </div>
    </header>

    <h2>REFERRAL LETTER</h2>
    {field("Referred to", referredTo)}

    <section className="patient">
      {field("Patient name", row.englishName)}
      {field("Khmer name", row.khmerName)}
      {field("Sex", row.sex)}
      {field("Date of birth", unknownBirthDateText(row.dateOfBirth, row.dateOfBirthEstimated) ?? row.dateOfBirth?.slice(0, 10), "field dob")}
      {field("Phone", row.phone)}
    </section>

    <p className="greeting">Dear Doctor,</p>
    <p className="opening">
      Thank you for assessing and managing this patient, referred by {PARTNER_NGO_ORGANISATION} from our screening clinic{letterDate ? ` on ${letterDate}` : ""}.
    </p>
    <section>
      {row.diagnosis?.trim() && <><h3>Diagnosis</h3><p>{row.diagnosis}</p></>}
    </section>

    <div className="closing">
      <p>Yours sincerely,</p>
      <div className="signature">
        <div className="sign-space" />
        <div className="sign-line">Signature</div>
        <div className="sign-row"><strong>Name</strong><span>{BLANK}</span></div>
        <div className="sign-row"><strong>Date</strong><span>{BLANK}</span></div>
        <div className="sign-row"><strong>Organisation</strong><span>{PARTNER_NGO_ORGANISATION}</span></div>
      </div>
    </div>

    <footer>{PARTNER_NGO_ORGANISATION} with {LETTERHEAD.organisation} · Referral for continuing care · Please send any findings back with the patient.</footer>
  </article>);
}

/** Every patient in the tables, in the order shown (by referral type, then as listed), one letter each. */
export function partnerNgoLettersHtml(types: PartnerNgoReferralType[], { logoUrl }: PrintOptions = {}) {
  const letters = types.flatMap(type => type.patients.map(row => ({ row, destination: type.label })));
  return letterDocumentHtml(`${PARTNER_NGO_ORGANISATION} — Referral`,
    letters.map(({ row, destination }) => <PartnerNgoReferralPage key={`${row.visitId}-${row.referral}`} row={row} destination={destination} logoUrl={logoUrl} />));
}

export const partnerNgoLetterCount = (types: PartnerNgoReferralType[]) =>
  types.reduce((sum, type) => sum + type.patients.length, 0);
