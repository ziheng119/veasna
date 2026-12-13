export interface Vitals {
    height: string;
    weight: string;
    bmi: string;
    below_3rd_percentile: boolean;
    category: string;
    bp_systolic: string;
    bp_diastolic: string;
    // The optional second reading, offered only when the first is high (lib/bloodPressure.ts).
    // Missing in drafts kept before it was added.
    bp_systolic_2?: string;
    bp_diastolic_2?: string;
    temperature: string;
    notes: string;
}
