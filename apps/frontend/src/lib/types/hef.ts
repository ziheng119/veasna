export interface HEF {
    // "Does patient have at-risk card?" It replaced "Does patient know about HEF?" (know_of_hef),
    // which is no longer asked or sent.
    has_at_risk_card: "yes" | "no" | "";
    has_hef: "yes" | "no" | "";
    // NSSF: the National Social Security Fund.
    has_nssf: "yes" | "no" | "";
    // Whether the patient uses HEF/NSSF is no longer asked as yes/no; notes holds the answer and why.
    notes: string;
}