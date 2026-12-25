// The kinds of care, in people's words. Hospitals and papers spell one many ways ("Orthopaedic Surgery", "ORTHOPEDICS", "Sports Med"),
// and each is one name here. The first that fits wins, so the narrow ones come before the wide ones: "Oral Surgery" is Dental, not Surgery.
/** @type {[string, RegExp][]} */
export const specialties = [
  ["Physical Therapy", /\bphysical therap|\bphysiotherap|\bpt\b|\brehab/i],
  ["Occupational Therapy", /\boccupational therap|\bhand therap/i],
  ["Chiropractic", /\bchiropract/i],
  ["Massage", /\bmassage/i],
  ["Dental", /\bdent(al|ist|istry)\b|\borthodon|\bendodon|\bperiodon|\boral surg|\bstomatolog/i],
  ["Eye Care", /\bophthal|\boptom|\beyes?\b|\beye ?care|\bvision\b|\boptic(al|ian)/i],
  ["Neurology", /\bneuro|\bconcussion/i],
  ["Orthopedics", /\borthop|\bsports med/i],
  ["Dermatology", /\bdermat|\bskin\b/i],
  ["Cardiology", /\bcardi|\bheart\b/i],
  ["Gastroenterology", /\bgastro|\bdigesti|\bhepat/i],
  ["Endocrinology", /\bendocrin|\bdiabet|\bthyroid/i],
  ["Rheumatology", /\brheum/i],
  ["Allergy", /\ballerg|\bimmunolog/i],
  ["Lungs", /\bpulm|\brespirat|\blungs?\b/i],
  ["Kidney and Urology", /\bnephro|\burolog|\brenal\b/i],
  ["Ear, Nose and Throat", /\botolaryng|\bent\b|\baudiolog|\bear,? nose/i],
  ["Women's Health", /\bobstet|\bgyn|\bwomen|\bmidwi/i],
  ["Mental Health", /\bpsych|\bmental health|\bbehaviou?ral|\bcounsel/i],
  ["Cancer Care", /\boncolog|\bcancer\b/i],
  ["Blood", /\bhematolog/i],
  ["Podiatry", /\bpodiatr|\bfoot (and|&) ankle/i],
  ["Urgent Care", /\burgent care/i],
  ["Emergency", /\bemergen/i],
  ["Surgery", /\bsurg(ery|ical|eon)/i],
  ["Radiology", /\bradiolog|\bimaging\b/i],
  ["Lab", /\blab(oratory)?\b|\bpatholog/i],
  ["Pediatrics", /\bpediatr/i],
  ["Primary Care", /\bprimary care|\bfamily (med|pract)|\binternal med|\bgeneral pract/i],
];
// The one name for what a hospital, a form or a sign on the door calls it. The first hint that names one wins.
export const specialtyNamed = (...hints) => {
  for (const hint of hints) if (hint) { const found = specialties.find(([, pattern]) => pattern.test(hint)); if (found) return found[0]; }
  return "";
};
// The letters after a clinician's name say what they do: "Sam Lee, DDS" is a dentist. "MD", "PA" and "NP" say nothing of the kind of care.
/** @type {[string, RegExp][]} */
const letters = [["Dental", /^(DDS|DMD)$/], ["Eye Care", /^OD$/], ["Physical Therapy", /^(PT|DPT|MPT|PTA)$/], ["Occupational Therapy", /^(OT|OTR|OTD|COTA)$/],
  ["Chiropractic", /^DC$/], ["Podiatry", /^DPM$/], ["Massage", /^LMT$/], ["Mental Health", /^(PsyD|LCSW|LPC|LMFT|LMHC)$/], ["Ear, Nose and Throat", /^AuD$/]];
export const specialtyByLetters = (name) => {
  for (const word of String(name || "").split(",").slice(1).flatMap((part) => part.trim().split(/[\s/]+/))) { const found = letters.find(([, pattern]) => pattern.test(word.replace(/\./g, ""))); if (found) return found[0]; }
  return "";
};
