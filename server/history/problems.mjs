// Which problems a visit is about comes from two places: what the hospital said, matched to each problem's fixed definition (its medical
// codes and words), and, on a visit where that names nothing, what Jeff tagged, which is kept and never asked again. Everything after that follows fixed rules.
import { everyday } from "./suggest.mjs";

// Where each everyday problem sits in ICD-10. The longest code that fits wins.
const codes = {
  "neck pain": "M54.2 M50 S13 S16", "shoulder problem": "M75 M25.51 S43 S46", "elbow problem": "M77.0 M77.1 M25.52 S53", "wrist problem": "M25.53 G56.0 S63.5", "hand and finger problem": "M79.64 M65.3 S61 S62 S66", "thumb problem": "M18 M65.31",
  "upper back pain": "M54.6", "low back pain": "M54.3 M54.4 M54.5 M51 S33", "hip problem": "M16 M25.55 M70.6 M70.7 S73", "knee problem": "M17 M22 M23 M25.56 S83", "ankle problem": "M25.57 S93.4", "foot problem": "M20.1 M72.2 M79.67 S92 S93.3",
  "toe injury": "S90.1 S90.2 S92.4 S92.5", "jaw problem": "M26.6", "headaches": "G43 G44 R51", "concussion": "S06.0 F07.81", "dizziness": "R42 H81", "numbness and tingling": "R20", "sleep problem": "G47 F51", "anxiety": "F40 F41", "depression": "F32 F33", "ADHD": "F90",
  "eye strain": "H53.1", "red or irritated eye": "H10 H11 H57.1", "ringing in the ears": "H93.1", "ear infection": "H60 H65 H66", "sinus and nose problem": "J01 J32 J33 J34", "sore throat": "J02 J03", "dental problem": "K02 K03 K04 K08", "gum problem": "K05 K06", "mouth sores": "K12",
  "skin problem": "L20 L21 L22 L23 L24 L25 L26 L27 L28 L29 L30 L40 R21", "acne": "L70", "hair loss": "L63 L64 L65", "mole or skin spot": "D22", "high blood pressure": "I10 I11 I12 I13 I15 I16 I1A", "heart problem": "I20 I21 I22 I23 I24 I25 I3 I4 I50 I51 I52 R00", "high cholesterol": "E78",
  "asthma": "J45", "cough and breathing": "J20 J40 J41 J42 J43 J44 R05 R06", "allergies": "J30 T78", "cold and flu": "J00 J06 J09 J10 J11", "acid reflux": "K21", "stomach problem": "K25 K26 K27 K28 K29 K30 K31 R10 R11", "bowel problem": "K50 K51 K52 K57 K58 K59 R15 R19", "urinary problem": "N30 N39 R30 R31 R32 R35 R39",
  "kidney problem": "N17 N18 N19 N20", "diabetes": "E08 E09 E10 E11 E13", "thyroid problem": "E00 E01 E02 E03 E04 E05 E06 E07", "weight management": "E66 R63.4 R63.5", "fatigue": "R53 G93.3", "anemia": "D50 D51 D52 D53 D55 D56 D57 D58 D59 D60 D61 D62 D63 D64", "period problems": "N91 N92 N93 N94 N95", "pregnancy": "O", "birth control": "Z30",
};
Object.assign(codes, {
  "shingles": "B02", "stroke": "I63 I69.3", "mini-stroke": "G45.9", "gallstones": "K80", "gallbladder problem": "K81 K82", "polycystic ovaries": "E28.2", "Lyme disease": "A69.2", "mono": "B27", "lupus": "M32", "blood clot": "I82", "blood clot in the lung": "I26",
  "breast cancer": "C50", "prostate cancer": "C61", "colon cancer": "C18", "lung cancer": "C34", "melanoma": "C43 D03", "lymphoma": "C81 C82 C83 C84 C85", "leukemia": "C91 C92 C93 C94 C95", "hypermobile joints": "M35.7", "Ehlers-Danlos syndrome": "Q79.6", "POTS": "G90.A",
  "celiac disease": "K90.0", "hemorrhoids": "K64", "hernia": "K40 K41 K42 K43 K45 K46", "fibroids": "D25", "endometriosis": "N80", "fatty liver": "K76.0", "prediabetes": "R73.03", "enlarged prostate": "N40", "cataracts": "H25 H26", "glaucoma": "H40.1 H40.2 H40.9", "macular degeneration": "H35.31 H35.32 H35.30",
  "PTSD": "F43.1", "OCD": "F42.2 F42.8 F42.9", "bipolar disorder": "F31", "autism": "F84.0", "dementia": "F01 F02 F03", "Alzheimer's disease": "G30", "Parkinson's disease": "G20", "seizures": "G40 R56", "multiple sclerosis": "G35", "gout": "M10 M1A", "rheumatoid arthritis": "M05 M06.0 M06.8 M06.9",
  "osteoporosis": "M80 M81", "scoliosis": "M41", "varicose veins": "I83", "fainting": "R55", "pneumonia": "J12 J13 J14 J15 J16 J17 J18", "hives": "L50", "fungal skin infection": "B35", "thrush": "B37.0", "hearing loss": "H90 H91", "eating disorder": "F50.0 F50.2 F50.8 F50.9", "alcohol use": "F10", "lymphedema": "I89.0 I97.2",
  "nerve damage": "G60 G62 G63", "Bell's palsy": "G51.0", "menopause": "N95.1",
});
const places = Object.entries(codes).flatMap(([name, list]) => list.split(" ").map((code) => [code.replace(".", ""), name])).sort((a, b) => b[0].length - a[0].length);
// What came without that code is filed by its words, and only where they leave no doubt.
const pain = "(?:pain|ache|aches|sore|soreness|injury|problem|sprain|strain|fracture|arthritis|swelling|stiffness|instability|tear|tears|rupture|dislocation|laceration|tendinitis|tendonitis|bursitis|deformity)", part = (name) => new RegExp(`\\b(?:${name})s?\\b.{0,20}\\b${pain}\\b|\\b${pain}\\b.{0,20}\\b(?:${name})s?\\b|^(?:${name})s?$`, "i");
const said = [["concussion", /\bconcussi/i], ["neck pain", /\bneck pain|\bcervicalgia|\bwhiplash/i], ["shoulder problem", /\brotator cuff|\bfrozen shoulder/i, part("shoulder")], ["elbow problem", /\btennis elbow|\bepicondylitis/i, part("elbow")], ["wrist problem", /\bcarpal tunnel/i, part("wrist")],
  ["thumb problem", part("thumb")], ["hand and finger problem", /\btrigger finger/i, part("hand|finger")], ["upper back pain", /\bupper back pain|\bthoracic pain/i], ["low back pain", /\blow(?:er)? back (?:pain|ache)|\blumbago|\bsciatica|\blumbar radiculopathy/i], ["hip problem", part("hip")], ["knee problem", /\bmeniscus|\bACL\b/i, part("knee")],
  ["ankle problem", part("ankle")], ["foot problem", /\bplantar fasci|\bbunion/i, part("foot|feet|heel")], ["toe injury", part("toe")], ["jaw problem", /\bTMJ\b|\btemporomandibular/i, part("jaw")], ["headaches", /\bmigraine|\bheadache/i], ["dizziness", /\bdizz|\bvertigo/i], ["numbness and tingling", /\bnumbness|\btingling|\bparesthesia/i],
  ["sleep problem", /\binsomnia|\bsleep apnea|\btrouble sleeping/i], ["anxiety", /\banxiety\b|\bpanic (?:attack|disorder)/i], ["depression", /\bdepress(?:ion|ive)\b/i], ["ADHD", /\bADHD\b|\battention.deficit/i], ["eye strain", /\beye ?strain|\basthenopia/i], ["red or irritated eye", /\bconjunctivitis|\bpink ?eye|\bred eye/i],
  ["ringing in the ears", /\btinnitus/i], ["ear infection", /\botitis|\bear infection/i], ["sinus and nose problem", /\bsinusitis|\bdeviated septum/i], ["sore throat", /\bsore throat|\bpharyngitis|\bstrep throat|\btonsillitis/i], ["dental problem", /\btooth ?ache|\bdental (?:caries|pain)|\bcavit(?:y|ies)\b/i], ["gum problem", /\bgingivitis|\bperiodontitis/i], ["mouth sores", /\bcanker|\bmouth (?:sore|ulcer)|\bstomatitis/i],
  ["mole or skin spot", /\bnev(?:us|i)\b|\bmoles?\b/i], ["acne", /\bacne\b/i], ["hair loss", /\balopecia|\bhair loss/i], ["skin problem", /\bdermatitis|\beczema|\bpsoriasis|\brash\b/i], ["high blood pressure", /\b(?<!pulmonary )hypertension\b|\bhigh blood pressure\b/i], ["high cholesterol", /\bhyperlipid|\bhypercholesterol|\bhigh cholesterol|\bdyslipid/i],
  ["heart problem", /\bheart (?!burn)|\bcardiomyopath|\barrhythmia|\batrial fib|\bangina\b|\bcoronary/i], ["asthma", /\basthma/i], ["allergies", /\ballerg(?:y|ies|ic rhinitis)\b|\bhay fever/i], ["cold and flu", /\binfluenza|\bcommon cold|\bupper respiratory infection|\bURI\b/i], ["cough and breathing", /\bcough|\bshortness of breath|\bdyspnea|\bbronchitis|\bCOPD\b/i],
  ["acid reflux", /\breflux\b|\bGERD\b|\bheartburn/i], ["stomach problem", /\bstomach ?ache|\babdominal pain|\bgastritis|\bnausea/i], ["bowel problem", /\bconstipation|\bdiarrhea|\birritable bowel|\bcolitis|\bcrohn/i], ["urinary problem", /\burinary (?:tract infection|incontinence|frequency|retention)|\bUTI\b|\bcystitis/i], ["kidney problem", /\bkidney (?:stone|disease|injury)|\brenal (?:failure|insufficiency)/i],
  ["diabetes", /(?<!pre-?)\bdiabet(?:es|ic)\b(?! insipidus)/i], ["thyroid problem", /thyroid/i], ["weight management", /\bobesity\b|\boverweight\b|\bweight (?:loss|gain|management)/i], ["fatigue", /\bfatigue\b/i], ["anemia", /\banemia\b/i], ["period problems", /\bmenorrhagia|\bdysmenorrhea|\bamenorrhea|\bmenstrua\w* (?:pain|cramp|irregular)|\birregular (?:period|menses)/i], ["pregnancy", /\bpregnan(?!cy test)/i], ["birth control", /\bcontracepti|\bbirth control/i]];
const told = (text) => said.filter(([, ...tests]) => tests.some((test) => test.test(text))).map(([name]) => name);

const plain = (text) => String(text || "").trim().toLowerCase();
const named = (title) => { const text = String(title).trim(); return text.slice(0, 1).toUpperCase() + text.slice(1); };
export const slug = (title) => "found:" + plain(title).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
// A hospital's entry made by mistake, or a diagnosis it ruled out, is not a problem.
export const mistaken = (raw) => (raw?.verificationStatus?.coding || []).some(({ code }) => code === "entered-in-error" || code === "refuted") || raw?.verificationStatus === "entered-in-error" || raw?.verificationStatus === "refuted";
// The problem one saved diagnosis is about. Nothing for a checkup, a past habit or a reason that names no problem.
export function problemOf({ title, raw, visitReason }) {
  if (!title?.trim() || title === "Condition" || mistaken(raw)) return "";
  const known = (raw?.code?.coding || []).filter(({ system }) => /icd-10/i.test(system || "")).map(({ code }) => String(code || "").replace(".", "").toUpperCase()).filter(Boolean);
  const place = known.map((code) => places.find(([start]) => code.startsWith(start))?.[1]).find(Boolean);
  if (place) return named(place);
  // Codes that start with Z are visits and circumstances. V to Y say how something happened.
  if (known.length && known.every((code) => /^[V-Z]/.test(code))) return "";
  const words = everyday.find((name) => plain(name) === plain(title)) || told(title)[0];
  if (words) return named(words);
  return visitReason || !known.length && /\b(?:exam(?:ination)?|visit|check.?up|screening|vaccin\w*|immunization|follow.?up|smoker|counsel\w*)\b/i.test(title) ? "" : named(title);
}

// What one saved record says it was for: a diagnosis, or the reason on an order, a medicine or a scan.
function reasonsOf(n, saved) {
  const raw = saved.get(n.id)?.raw;
  if (n.kind === "condition") return [problemOf({ title: n.title, raw, visitReason: n.visitReason })].filter(Boolean);
  const prefix = n.id.split("/")[0] + "/", concepts = (raw?.reasonCode || []).map((c) => problemOf({ title: c.text || c.coding?.find((x) => x.display)?.display, raw: { code: c }, visitReason: true }));
  const pointed = [...raw?.reasonReference || [], ...(raw?.diagnosis || []).map((d) => d?.condition)].map((ref) => { const to = saved.get(prefix + String(ref?.reference || "").split("/").slice(-2).join("/")); return to ? problemOf({ title: to.title, raw: to.raw, visitReason: true }) : problemOf({ title: ref?.display, visitReason: true }); });
  return [...new Set([...concepts, ...pointed].filter(Boolean))];
}
// The words of a paper visit's own lines, leaving out what it says the patient does not have.
const wordsFor = (text) => [...new Set(String(text || "").split(/[.;\n]|\bbut\b/).filter((one) => !/\b(?:no|not|denies|without|negative for|never|ruled? out)\b/i.test(one)).flatMap(told))].map(named);
// The problems one visit was about, as its records say it.
export function visitProblems({ visit, records }, saved, story = {}) {
  const by = new Set([visit, ...records].flatMap((n) => reasonsOf(n, saved)));
  for (const title of [...visit.reasons || [], ...visit.diagnoses || []]) { const name = problemOf({ title, visitReason: true }); if (name) by.add(name); }
  if (!by.size) for (const name of wordsFor(story.diagnosis).length ? wordsFor(story.diagnosis) : wordsFor(story.complaint)) by.add(name);
  return [...by];
}

// Every problem the records name, with the visits and records that name it.
export function namedProblems({ visits, nodes, saved, stories = {}, suggestions = {}, refused = {} }) {
  const all = new Map(), at = new Map();
  for (const { visit, records } of visits) for (const n of records) at.set(n.id, [...at.get(n.id) || [], visit.id]);
  const no = (key, title) => refused[key]?.some((name) => plain(name) === plain(title));
  const item = (title) => { if (!all.has(plain(title))) all.set(plain(title), { title: named(title), visits: new Set(), hospital: new Set(), records: [], own: new Set(), says: new Set(), dates: [] }); return all.get(plain(title)); };
  for (const one of visits) for (const title of visitProblems(one, saved, stories[one.visit.id])) if (!no(one.visit.id, title)) { item(title).visits.add(one.visit.id); item(title).hospital.add(one.visit.id); }
  for (const { visit } of visits) for (const { id, title } of suggestions[visit.id] || []) if (!id) item(title).visits.add(visit.id);
  for (const n of nodes) for (const title of reasonsOf(n, saved)) {
    const held = at.get(n.id) || [];
    if (held.length && held.every((id) => no(id, title))) continue;
    const one = item(title), raw = saved.get(n.id)?.raw;
    one.own.add(n.id);
    if (n.kind !== "condition") continue;
    one.records.push(n.id); one.says.add(plain(n.title));
    const day = [raw?.onsetDateTime, raw?.onsetPeriod?.start, raw?.recordedDate, n.date].find((x) => /^\d{4}/.test(x || ""));
    if (day) one.dates.push(day.slice(0, 10));
  }
  // An order for a visit that never happened names nothing by itself.
  return [...all.values()].filter(({ title, visits: held, records }) => (held.size || records.length) && !no("*", title));
}
