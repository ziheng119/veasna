/* eslint-disable @next/next/no-head-element, @next/next/no-img-element -- Standalone print document, not a Next route. */
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { printPageCss } from "@/lib/printPage";
import { unknownBirthDateText } from "@/lib/birthDate";
import { HefStatus, Referral } from "@/lib/types/consultation";
import { PatientInfo } from "@/lib/types/patient";
import { LETTERHEAD } from "@/constants/letterhead";
import { formatReferralDay } from "@/constants/referral";
import { SignatureImage } from "./SignaturePad";

export interface PrintOptions {
  // Absolute URL of the letterhead logo; omitted, the letterhead shows the name only.
  logoUrl?: string;
}

/** Separate printable document: React escapes all patient/user-entered text. */
export function referralDocumentHtml(referral: Referral, patient: PatientInfo, visitId: number, { hef, visitDate, ...options }: PrintOptions & { hef?: HefStatus; visitDate?: string | null } = {}) {
  return referralBatchDocumentHtml([{ referral, patient, visitId, hef, visitDate }], options);
}

export interface PrintableReferral {
  referral: Referral;
  patient: PatientInfo;
  visitId: number;
  hef?: HefStatus;
  // The screening day, "YYYY-MM-DD": the letter's date and the day the patient was assessed.
  visitDate?: string | null;
}

const yesNo = (value?: boolean | null) => value == null ? "Not recorded" : value ? "Yes" : "No";

const BLANK = " "; // keeps an empty signature-block row its height, for writing by hand

function ReferralPage({ referral, patient, visitId, hef, visitDate, logoUrl }: PrintableReferral & PrintOptions) {
  const field = (label: string, value?: string | null, className = "field") => value?.trim() ? <div className={className}><strong>{label}</strong><span>{value}</span></div> : null;
  const destinations = referral.referralType.filter(type => type.trim()).join(", ");
  const signedDate = referral.signedAt?.slice(0, 10);
  // The letter is dated the screening day; the referral date is the day to go to the hospital.
  const letterDate = visitDate?.slice(0, 10) || signedDate;
  const referredTo = destinations && referral.referralDate ? `${destinations} on ${formatReferralDay(referral.referralDate)}` : destinations;
  return (<article>
    <header className="letterhead">
      {logoUrl && <img className="logo" src={logoUrl} alt={`${LETTERHEAD.organisation} logo`} />}
      <div className="organisation">
        <h1>{LETTERHEAD.organisation}</h1>
        <div>{LETTERHEAD.subtitle} · Clinical referral</div>
      </div>
      <div className="meta">
        {letterDate && <div>Date: {letterDate}</div>}
        <div>Ref: {visitId}</div>
      </div>
    </header>

    <h2>REFERRAL LETTER</h2>
    {field("Referred to", referredTo)}

    {/* Three columns in three rows, so the reason for referral has the most room on the page:
        names and sex; date of birth; the three health-coverage cards together on the last line.
        The address is left off the letter. */}
    <section className="patient">
      {field("Patient name", patient.english_name)}
      {field("Khmer name", patient.khmer_name)}
      {field("Sex", patient.sex)}
      {/* "Age 45, DOB unknown" breaks only after the comma, even in the narrow third column. */}
      {field("Date of birth", unknownBirthDateText(patient.date_of_birth, patient.date_of_birth_estimated) ?? patient.date_of_birth?.slice(0, 10), "field dob")}
      {field("At-risk card", yesNo(hef?.hasAtRiskCard), "field cards")}
      {field("HEF", yesNo(hef?.hasHef))}
      {field("NSSF", yesNo(hef?.hasNssf))}
    </section>

    {/* One line each. */}
    <p className="greeting">Dear Doctor,</p>
    <p className="opening">
      Thank you for assessing and managing this patient, seen at our screening clinic{letterDate ? ` on ${letterDate}` : ""}.
    </p>
    <section>
      {field("Condition", referral.illness)}
      {field("Duration", referral.duration)}
      {referral.reason.trim() && <><h3>Reason for referral</h3><p>{referral.reason}</p></>}
    </section>
    {/* The closing and signature sit at the foot of the page, above the footer. */}
    <div className="closing">
      <p>Yours sincerely,</p>

      <div className="signature">
        <div className="sign-space">{referral.signature && <SignatureImage value={referral.signature} />}</div>
        <div className="sign-line">Doctor&apos;s signature</div>
        {/* The doctor chosen in the pop-up, not the account that signed: day accounts are shared. */}
        <div className="sign-row"><strong>Name</strong><span>{referral.doctorName || BLANK}</span></div>
        <div className="sign-row"><strong>Date</strong><span>{signedDate || BLANK}</span></div>
        <div className="sign-row"><strong>Organisation</strong><span>{LETTERHEAD.organisation}</span></div>
        {!referral.signature && <p className="unsigned">Unsigned draft: sign above by hand.</p>}
      </div>
    </div>

    <footer>{LETTERHEAD.organisation} · Referral for continuing care · Please send any findings back with the patient.</footer>
  </article>);
}

/** One print job, sharing the individual template; every referral starts a fresh page. */
export function referralBatchDocumentHtml(referrals: PrintableReferral[], { logoUrl }: PrintOptions = {}) {
  return letterDocumentHtml(`${LETTERHEAD.organisation} — Referral`,
    referrals.map(item => <ReferralPage key={item.visitId} {...item} logoUrl={logoUrl} />));
}

/**
 * A printable document of referral letters, one <article> per letter, each starting a fresh A4 page.
 * The styles are shared by every kind of referral letter (Consult and Partner NGO).
 */
export function letterDocumentHtml(title: string, pages: ReactNode) {
  return "<!doctype html>" + renderToStaticMarkup(<html lang="en"><head>
    <meta charSet="utf-8" /><title>{title}</title>
    <style>{`
      ${printPageCss("A4", "12mm 16mm", "article")}
      * { box-sizing: border-box; }
      body { margin: 0; color: #222; font: 11.5pt Georgia, serif; }
      /* One A4 page (297mm, with 1mm to spare against rounding), its margins as padding, so the
         closing can be pushed to its foot. A longer letter just grows. */
      article { max-width: 210mm; margin: auto; display: flex; flex-direction: column; min-height: 296mm; }
      .closing { margin-top: auto; break-inside: avoid; }
      article + article { break-before: page; page-break-before: always; }
      .letterhead { display: flex; align-items: center; gap: 6mm; padding-bottom: 3mm; border-bottom: 2px solid #333; }
      .logo { height: 18mm; width: auto; object-fit: contain; }
      .organisation { flex: 1; }
      .organisation div, .meta { font-size: 9.5pt; color: #444; }
      .meta { text-align: right; line-height: 1.6; }
      h1 { font-size: 20pt; margin: 0 0 1mm; }
      h2 { text-align: center; font-size: 17pt; letter-spacing: 0.08em; margin: 4mm 0 2mm; }
      .field { display: flex; gap: 5mm; margin: 1.2mm 0; white-space: pre-wrap; overflow-wrap: anywhere; }
      .field strong { flex: 0 0 38mm; white-space: nowrap; } .field span { min-width: 0; }
      .patient { display: grid; grid-template-columns: 1.15fr 1fr 0.85fr; column-gap: 4mm; margin: 2mm 0 2.5mm; padding: 1mm 3mm; border: 1px solid #bbb; border-radius: 2mm; font-size: 10pt; }
      .patient .field { gap: 2.5mm; margin: 0.3mm 0; line-height: 1.2; }
      .patient .field strong { flex-basis: auto; }
      .patient .cards { grid-column-start: 1; }
      .patient .dob span { overflow-wrap: normal; }
      .greeting { margin: 2mm 0 0.5mm; }
      .opening { margin: 0 0 1.5mm; }
      section { margin-top: 3mm; } section h3 { font-size: 11.5pt; margin: 3mm 0 1.5mm; }
      p { margin: 2.5mm 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.45; }
      .signature { width: 75mm; margin: 2mm 0 2mm; break-inside: avoid; }
      .sign-space { height: 11mm; color: #222; }
      .sign-space svg, .sign-space img { width: 45mm; height: 11mm; }
      .sign-line { border-top: 1px solid #333; padding-top: 1.5mm; font-size: 9pt; color: #555; margin-bottom: 1.5mm; }
      .sign-row { display: flex; gap: 3mm; margin: 0.8mm 0; }
      .sign-row strong { flex: 0 0 30mm; white-space: nowrap; }
      .sign-row span { flex: 1; border-bottom: 1px dotted #999; min-height: 5mm; }
      .unsigned { font-weight: bold; margin-top: 3mm; font-size: 10pt; }
      footer { border-top: 1px solid #aaa; padding: 2mm 0; font-size: 8.5pt; color: #555; }
    `}</style>
  </head><body>{pages}</body></html>);
}
