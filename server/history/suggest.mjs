// Which health problems a visit may be about, from what Jeff said of its words. Jeff is a small model that runs on this
// computer (adapters/jeff.mjs). It only suggests: nothing is filed under a problem until the patient says so.
import { noteSections } from "../../shared/history.js";

// The everyday problems people file records under. A patient's own problems are asked about too, in their own words.
const common = ["neck pain", "shoulder problem", "elbow problem", "wrist problem", "hand and finger problem", "thumb problem",
  "upper back pain", "low back pain", "hip problem", "knee problem", "ankle problem", "foot problem", "toe injury", "jaw problem",
  "headaches", "concussion", "dizziness", "numbness and tingling", "sleep problem", "anxiety", "depression", "ADHD", "eye strain",
  "red or irritated eye", "ringing in the ears", "ear infection", "sinus and nose problem", "sore throat", "dental problem", "gum problem",
  "mouth sores", "skin problem", "acne", "hair loss", "mole or skin spot", "high blood pressure", "heart problem", "high cholesterol",
  "asthma", "cough and breathing", "allergies", "cold and flu", "acid reflux", "stomach problem", "bowel problem", "urinary problem",
  "kidney problem", "diabetes", "thyroid problem", "weight management", "fatigue", "anemia", "period problems", "pregnancy", "birth control"];
// Illnesses with a name of their own. Where each one sits in the hospitals' codes is in problems.mjs.
// Going through the whole code list (about 8,500 names) was tested too. It found no more of the right ones, and four times the wrong ones.
const illnesses = ["shingles", "stroke", "mini-stroke", "gallstones", "gallbladder problem", "polycystic ovaries", "Lyme disease", "mono", "lupus", "blood clot", "blood clot in the lung",
  "breast cancer", "prostate cancer", "colon cancer", "lung cancer", "melanoma", "lymphoma", "leukemia", "hypermobile joints", "Ehlers-Danlos syndrome", "POTS", "celiac disease", "hemorrhoids",
  "hernia", "fibroids", "endometriosis", "fatty liver", "prediabetes", "enlarged prostate", "cataracts", "glaucoma", "macular degeneration", "PTSD", "OCD", "bipolar disorder", "autism", "dementia",
  "Alzheimer's disease", "Parkinson's disease", "seizures", "multiple sclerosis", "gout", "rheumatoid arthritis", "osteoporosis", "scoliosis", "varicose veins", "fainting", "pneumonia", "hives",
  "fungal skin infection", "thrush", "hearing loss", "eating disorder", "alcohol use", "lymphedema", "nerve damage", "Bell's palsy", "menopause"];
export const everyday = [...common, ...illnesses];
// A visit is read in several pieces, and each one is another chance to be wrong, so a suggestion has to be fairly sure.
export const likely = 0.7;
// A wrong illness is worse than a wrong "Knee problem", so those have to be surer.
export const surer = 0.9;
const barFor = (title) => illnesses.some((name) => same(name, title)) ? surer : likely;
const most = 3, size = 700;
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
// One problem is one question, however it is capitalized.
const asked = (title) => everyday.find((name) => same(name, title)) || title.trim();

const entities = { lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " ", amp: "&" };
const htmlText = (html) => html.replace(/<(script|style|title)\b[\s\S]*?<\/\1>/gi, "").replace(/<\/(p|div|li|tr|h\d|table|ul)>|<br\s*\/?>/gi, "\n")
  .replace(/<[^>]+>/g, " ").replace(/&(lt|gt|quot|#39|nbsp|amp);/g, (_, name) => entities[name]).replace(/&#(\d{2,5});/g, (_, code) => String.fromCharCode(code));
// The written words of one saved record: its own text, then a note that came with it.
export function wordsIn(record) {
  if (record.fullText?.text) return record.fullText.text;
  const note = (record.attachments || []).find((file) => file.available && file.data && /^text\/(html|plain)/.test(file.contentType));
  if (!note) return record.text && record.text !== record.title ? record.text : "";
  const words = Buffer.from(note.data, "base64").toString("utf8");
  return note.contentType.startsWith("text/html") ? htmlText(words) : words;
}
// Lines that say nothing about why the patient was there: a phone or fax line, a signature, or a checklist of what they do not have.
const furniture = /\b(ph|phone|tel|fax)\b[^a-z]{0,4}\(?\d{3}|electronically signed|licensed from|^entered in error$/i;
const telling = (line) => !furniture.test(line) && (line.match(/\b(no|not|denies|normal|negative|none|non)\b/gi) || []).length < 3;
// Jeff was tested on passages of about 700 characters, so longer text is read in pieces that end at a line.
export function pieces(text) {
  const found = [];
  let piece = "";
  for (const line of text.split(/\r?\n/).map((value) => value.replace(/\s+/g, " ").trim()).filter((line) => line && telling(line)).flatMap((value) => value.match(/.{1,700}(?:\s|$)|\S{700}/g) || [value])) {
    if (piece && piece.length + line.length > size) { found.push(piece); piece = ""; }
    piece += (piece ? "\n" : "") + line.trim();
  }
  return piece ? [...found, piece] : found;
}
const written = ["document", "note", "scan", "imaging"];
// What a visit was about: its reasons, diagnoses and orders, then its notes and reports.
// A note that labels its complaint, assessment and plan is read there. The rest is often a history copied from visit to visit.
export function passagesOf(visit, records, story = {}) {
  const titles = (kinds) => records.filter((n) => kinds.includes(n.kind)).map((n) => n.title);
  const about = [visit.title, ...visit.reasons || [], ...visit.diagnoses || [], ...titles(["condition"]), ...titles(["request", "treatment"]),
    visit.text !== visit.title && visit.text].filter(Boolean);
  const notes = records.filter((n) => written.includes(n.kind) || n.reportType === "imaging").flatMap((n) => {
    const words = wordsIn(n), parts = Object.values(noteSections(words));
    return pieces(parts.length ? parts.join("\n") : words);
  });
  // A visit with only a name has nothing to go on.
  // What the patient wrote is a piece of its own, so editing it leaves the rest as it was read.
  return [...new Set([...(about.length > 1 ? pieces([...new Set(about)].join("\n")) : []), ...pieces(Object.values(story).join("\n")), ...notes])];
}
// The general name each specific one belongs to. Where both fit, the specific one is enough.
const broader = { "thumb problem": "hand and finger problem", "toe injury": "foot problem", "acne": "skin problem", "mole or skin spot": "skin problem",
  "shingles": "skin problem", "hives": "skin problem", "fungal skin infection": "skin problem", "melanoma": "mole or skin spot", "endometriosis": "period problems", "fibroids": "period problems", "celiac disease": "stomach problem",
  "pneumonia": "cough and breathing", "fainting": "dizziness", "blood clot in the lung": "blood clot", "Alzheimer's disease": "dementia" };
const isEveryday = (title) => everyday.some((name) => same(name, title));
// What the hospital itself said a visit was for, its diagnoses first. A kind of visit ("Telehealth", "Annual physical") is not a problem.
const visitKind = /\b(tele\w*|video|virtual|physical|follow.?up|visit|exam(ination)?|check.?up|consult\w*|refill|screening|vaccin\w*|immunization|referral|results?|new patient|procedure)\b/i;
export const hospitalWords = (visit, records) => [...visit.diagnoses || [], ...records.filter((n) => n.kind === "condition").map((n) => n.title), ...visit.reasons || []]
  .filter((title) => title?.trim() && title !== "Condition" && !visitKind.test(title));
// The problems worth suggesting on one visit, most likely first. `chance` is Jeff's answer for a passage and a name.
// The few are picked before looking at what the patient answered, so each answer shortens the list and never brings up a weaker guess.
// Where Jeff is sure of nothing, the hospital's own reason or diagnosis is the suggestion. `read` is false while Jeff is still reading.
export function suggest({ visit, passages, words = [], problems, tagged, dismissed = [], read = true }, chance) {
  const over = (n) => n.resolvedOn && visit.date && n.resolvedOn < visit.date;
  const worth = (items) => items.map((item) => ({ ...item, chance: Math.max(0, ...passages.map((passage) => chance(passage, asked(item.title)) ?? 0)) }))
    .filter((item) => item.chance >= barFor(item.title)).sort((a, b) => b.chance - a.chance);
  const own = problems.filter((n) => !isEveryday(n.title)), mine = worth(own.filter((n) => !over(n)));
  // The patient's own words win. "Migraines" on a visit is not followed by a suggestion of "Headaches".
  const general = mine.length || own.some((n) => tagged.has(n.id)) ? [] : worth(everyday.map((name) =>
    problems.find((n) => same(n.title, name)) || { title: name[0].toUpperCase() + name.slice(1) }).filter((n) => !over(n)));
  const [named] = words;
  const likeliest = [...mine, ...general].slice(0, most);
  const few = likeliest.length || !read || !named || tagged.size ? likeliest : [problems.find((n) => same(n.title, named)) || { title: named[0].toUpperCase() + named.slice(1) }], covered = few.map(({ title }) => broader[asked(title)]);
  return few.filter(({ id, title }) => !covered.includes(asked(title)) && !tagged.has(id) && !dismissed.some((name) => same(name, title)))
    .map(({ id, title }) => ({ ...(id && { id }), title }));
}
export const namesFor = (problems) => [...new Set([...everyday, ...problems.map((n) => asked(n.title))])];
