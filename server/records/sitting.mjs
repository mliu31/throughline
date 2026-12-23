// Papers from one sitting. Four x-ray pictures from one cleaning are one visit, not four, so a paper saved for a day and
// place the patient already has a visit for goes under that visit.
import { doctorKey } from "./links.mjs";

const plain = (value) => String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
const person = (name) => doctorKey(name) || plain(name);
// The visit the patient added by hand for this day and place. A surgeon and a therapist can both be seen on one day, so a
// paper that names someone else is another visit. One that names nobody says nothing against it.
export function sameSitting(nodes, { date, title, clinician }) {
  const who = person(clinician);
  return nodes.find((n) => n.kind === "visit" && n.source === "journal" && !!date && n.date === date && !!plain(title) && plain(n.title) === plain(title) &&
    (!who || !(n.clinicians || []).length || n.clinicians.some((name) => person(name) === who)));
}
// What a later paper adds to the visit: only what the visit did not say yet. Nothing the patient already saved is changed.
export function fillVisit(visit, story, { clinician, specialty, mode, complaint, diagnosis, treatment }) {
  const said = { complaint, diagnosis, treatment }, missing = Object.fromEntries(Object.entries(said).filter(([key, words]) => plain(words) && !story?.[key]));
  return { clinicians: (visit.clinicians || []).length || !plain(clinician) ? visit.clinicians || [] : [clinician], specialty: visit.specialty || specialty || "", mode: visit.mode || mode || "",
    story: { ...missing, ...story } };
}
