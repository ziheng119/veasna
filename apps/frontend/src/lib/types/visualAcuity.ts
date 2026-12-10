// The saved visual_acuity record of a visit. Triage fills in "Suspected eye problems" and notes;
// the readings and refer_optician were taken at Triage before the eye check moved to Partner NGO,
// so only earlier visits have them.
export interface VisualAcuity {
    left_with_pinhole: string;
    left_without_pinhole: string;
    right_with_pinhole: string;
    right_without_pinhole: string;
    // With the patient's own glasses; optional.
    left_with_glasses: string;
    right_with_glasses: string;
    notes?: string;
    // Ticked at Triage before the eye check moved to Partner NGO (listed on Analytics).
    refer_optician?: boolean;
    // Ticked at Triage from asking the patient: they go to Partner NGO for an eye check.
    suspected_eye_problems?: boolean;
}

// What Triage's Visual Acuity tab saves.
export interface TriageEyeCheck {
    suspected_eye_problems: boolean;
    notes: string;
}
