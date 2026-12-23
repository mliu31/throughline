import { titleCase } from "../../../../shared/words.js";

// What each search of a health system brings, in a patient's words.
const fileLabels: Record<string, string> = {
  Encounter: "Visits", DocumentReference: "Notes and documents", DiagnosticReport: "Reports", Observation: "Vital signs, labs and other observations",
  Condition: "Conditions", MedicationRequest: "Medication orders", ServiceRequest: "Orders and referrals", Other: "Other files",
  Procedure: "Procedures and surgeries", Immunization: "Vaccines", AllergyIntolerance: "Allergies", FamilyMemberHistory: "Family history",
  MedicationDispense: "Pharmacy fills", CarePlan: "Care plans", Goal: "Goals", CareTeam: "Care team", Device: "Implants and devices",
  QuestionnaireResponse: "Questionnaires", Appointment: "Appointments",
};
const searchLabels: Record<string, string> = {
  "Condition · problem-list-item": "Problem list", "Condition · encounter-diagnosis": "Visit diagnoses", "Condition · medical-history": "Medical history",
  "Condition · reason-for-visit": "Reasons for visit", "DiagnosticReport · LAB": "Lab reports", "DiagnosticReport · RAD": "Imaging",
  "Observation · laboratory": "Lab values", "Observation · vital-signs": "Vital signs",
  "Observation · imaging": "Imaging findings", "Observation · genomics": "Genetic findings", "Observation · social-history": "Social history",
  "Observation · survey": "Assessments", "Observation · functional-mental-status": "Daily activities", "Observation · obstetrics-gynecology": "OB/GYN history",
  "Observation · external-results": "Results from other hospitals", "Observation · external-vital-signs": "Vital signs from other hospitals",
  "Condition · health-concern": "Health concerns", "Condition · infection": "Infections", "Condition · genomics": "Genetic conditions",
  "Condition · external-problem-list-item": "Problems from other hospitals", "Condition · external-encounter-diagnosis": "Diagnoses from other hospitals",
  "DiagnosticReport · LP29708-2": "Heart reports", "DiagnosticReport · LP7839-6": "Pathology reports",
  "DiagnosticReport · external-diagnosticreport": "Reports from other hospitals",
  "DocumentReference · type=11502-2": "Written lab reports", "DocumentReference · imaging-result": "Written imaging reports",
  "DocumentReference · external-clinical-note": "Notes from other hospitals", "DocumentReference · document-information": "Scanned documents",
  "DocumentReference · correspondence": "Letters",
  "CarePlan · 38717003": "Long-term care plans", "CarePlan · 734163000": "Visit care plans", "CarePlan · 736271009": "Outpatient care plans",
};
// Epic's own names for the APIs behind each search. One without a name here covers several of them.
const epicApis: Record<string, string> = {
  Encounter: "Patient Chart", MedicationRequest: "Signed Medication Order", ServiceRequest: "Orders",
  "Observation · vital-signs": "Vital Signs", "Observation · laboratory": "Labs", "Observation · genomics": "Genomics",
  "Observation · social-history": "Social History", "Observation · survey": "Assessments",
  "Observation · functional-mental-status": "Activities of Daily Living", "Observation · obstetrics-gynecology": "Obstetrics and Gynecology",
  "Observation · external-results": "Outside Record Results", "Observation · external-vital-signs": "Outside Record Vital Signs",
  "Condition · problem-list-item": "Problems", "Condition · encounter-diagnosis": "Encounter Diagnosis", "Condition · medical-history": "Medical History",
  "Condition · reason-for-visit": "Reason for Visit", "Condition · health-concern": "Health Concerns", "Condition · infection": "Infection",
  "Condition · genomics": "Genomics", "Condition · external-problem-list-item": "Outside Record Problems",
  "Condition · external-encounter-diagnosis": "Outside Record Encounter Diagnosis",
  "DiagnosticReport · LAB": "Results", "DiagnosticReport · RAD": "Results", "DiagnosticReport · LP29708-2": "Results",
  "DiagnosticReport · LP7839-6": "Results", "DiagnosticReport · external-diagnosticreport": "Outside Record Results",
  "DocumentReference · clinical-note": "Clinical Notes", "DocumentReference · type=11502-2": "Labs", "DocumentReference · imaging-result": "Radiology Results",
  "DocumentReference · external-clinical-note": "Outside Record - Clinical Notes", "DocumentReference · document-information": "Document Information",
  "DocumentReference · correspondence": "Correspondences",
  "CarePlan · 38717003": "Longitudinal", "CarePlan · 736271009": "Outpatient",
};
const lookupLabels: Record<string, string> = {
  "Referenced visits": "Visits other records mention", "Referenced results": "Results that reports mention",
  "Referenced orders and referrals": "Orders other records mention",
};
export const searchLabel = (name: string): string => titleCase(lookupLabels[name] || searchLabels[name] || fileLabels[name.split(" · ")[0]!] || name);
export function apiName(platform: string, { name, type }: { name: string; type: string }) {
  if (lookupLabels[name]) return type + ".Read";
  const [, category] = name.split(" · "), epic = platform === "epic" && epicApis[name];
  return type + ".Search" + (epic ? " (" + epic + ")" : category ? " (" + titleCase(category.replace(/-/g, " ")) + ")" : "");
}
