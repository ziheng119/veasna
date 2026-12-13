// Drawn strokes: points scaled 0..1 to the signature box.
export type SignatureStrokes = [number, number][][];
// An uploaded picture of a signature, shrunk to the signature box: a PNG or JPEG data URL.
export type SignatureUpload = { image: string };
export type Signature = SignatureStrokes | SignatureUpload;

export const isSignatureUpload = (value: Signature | null | undefined): value is SignatureUpload =>
    !!value && !Array.isArray(value);

export interface Referral {
    signature?: Signature | null;
    signerName?: string | null;
    signerId?: number | null;
    signedAt?: string | null;
    // Doctor named under the signature on the printed letter (referral_doctors list); null if none.
    doctorName?: string | null;
    // The day the patient goes to the hospital (REFERRAL_DATES), "YYYY-MM-DD"; "" when not chosen.
    referralDate: string;
    referralType: string[];
    illness: string;
    duration: string;
    reason: string;
}

export interface Consultation {
    conditionCategories?: string[] | null;
    hasSavedNotes?: boolean;
    // Initials of each doctor who saved the notes, in order (Consult laptops send them).
    doctorInitials?: string[];
    notes: string;
    prescription: string;
    requireReferral: boolean;
    referral: Referral | null
    // The visit's registration answers, printed on the referral letter; null when not recorded.
    hef?: HefStatus;
    // The screening day (the visit's date), "YYYY-MM-DD": the letter's date.
    visitDate?: string | null;
}

export interface HefStatus {
    hasAtRiskCard?: boolean | null;
    hasHef: boolean | null;
    hasNssf: boolean | null;
}