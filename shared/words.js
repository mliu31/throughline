// People's words for what a hospital's system sends. The server passes every record through present() on its way to the
// page, so every screen shows the same words. What is saved stays as the hospital sent it, so a better rule here fixes
// every record at once. The page uses the same helpers for its own labels.
import { coverageOf } from "./coverage.js";

const smallWords = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into", "of", "on", "or", "the", "to", "vs", "with"]);
// Units (mg, mL) and codes with a digit and a mark in them (c.1249C>T) are left exactly as written.
const units = /^(mg|mcg|g|kg|ml|mL|l|cm|mm|in|lb|oz|iu|meq|mmol|units?|tabs?|caps?|hr|hrs|min|sec)$/;
const keepAsIs = (word) => units.test(word) || /\d/.test(word) && /[^A-Za-z0-9]/.test(word);

// Headings in Title Case. Words that already carry a capital (UW, MHMC, OB/GYN) stay as they are.
// A word of four or five letters with no vowel ("mhmc", "Uwmc") is an abbreviation and reads in capitals.
const abbreviation = (word) => /^[b-df-hj-np-tv-xz]{4,5}$/i.test(word);
export const titleCase = (text) => String(text ?? "").replace(/(^|[\s(/–-])([A-Za-z][\w'’.>]*)/g, (whole, before, word, at) =>
  before + (keepAsIs(word) || (at && smallWords.has(word)) ? word : abbreviation(word) ? word.toUpperCase()
    : /^[a-z]/.test(word) ? word[0].toUpperCase() + word.slice(1) : word));

// From all capitals, short words keep theirs, as they are usually abbreviations (CT, MRI, LT), and so does anything in brackets.
// A short word joined to another by a hyphen ("END-DIASTOLIC") is part of a word, not an abbreviation.
// Short everyday words sent in capitals (EYE, HIP, END) are words, not abbreviations.
const everyday = new Set(["the", "eye", "ear", "arm", "leg", "hip", "toe", "end", "top", "new", "old", "day", "per", "all", "any", "not", "one", "two", "six", "ten",
  "see", "use", "due", "mid", "low", "big", "bed", "air", "age", "bad", "cut", "dry", "fat", "gum", "jaw", "lip", "rib", "sex", "via", "web", "far", "red", "son", "up"]);
const fromCapitals = (text, word) => text.replace(/\([^)]*\)|[A-Za-z][A-Za-z'’]*/g, (part, at, all) => part.startsWith("(") ? part
  : at && smallWords.has(part.toLowerCase()) ? part.toLowerCase()
  : /\d/.test(all[at - 1] || "") || /\d/.test(all[at + part.length] || "") || abbreviation(part) ? part
  : part.length <= 3 && !everyday.has(part.toLowerCase()) && all[at - 1] !== "-" && all[at + part.length] !== "-" ? part : word(part));
const shouting = (text) => !/[a-z]/.test(text) && /[A-Z]{4}/.test(text);

// A record's title the way a person would write it. Hospitals send some in capitals, some in lower case, some with a stray colon.
export function recordTitle(title) {
  let text = String(title ?? "").trim().replace(/[\s:;,]+$/, "");
  if (!/[A-Z]/.test(text)) return titleCase(text);
  text = text.replace(/\b[A-Za-z]{4,5}\b/g, (word) => abbreviation(word) ? word.toUpperCase() : word);
  if (shouting(text)) text = fromCapitals(text, (part) => part[0] + part.slice(1).toLowerCase());
  return text.replace(/^[a-z]/, (letter) => letter.toUpperCase()).replace(/(\d)\s?(MG|MCG|ML|G|KG)\b/g, (_, n, unit) => n + " " + unit.toLowerCase().replace("ml", "mL"))
    .replace(/\ba1c\b/gi, "A1c").replace(/\bW\/ O\b/g, "W/O");
}
// A sentence the hospital sent in capitals, in ordinary case.
// A short piece with no sentence in it ("JULES STEIN EYE INSTITUTE", "IRENE MEDINA, MD") is a name and takes capitals like one.
const sentence = (text) => !shouting(text) ? text : !/[:.!?]/.test(text) && text.trim().split(/\s+/).length <= 5 ? recordTitle(text)
  : fromCapitals(text, (part) => part.toLowerCase()).replace(/^[a-z]/, (letter) => letter.toUpperCase());

const roleOnly = /^(clinical record|physician|np|pa|pa-c|md|do|rn|attending|resident|nurse|provider|author|clinician|user|other)$/i;
// A role on its own ("Physician", "NP") or a bare reference ("Practitioner/a-80000") names no one. Only a person's name is shown.
export function personName(author) {
  const name = String(author ?? "").replace(/\s*\([^)]*\)$/, "").trim();
  // A person has a first and a last name. One word alone ("Imaging", "Nutrition", "Physician") is a department or a role.
  return !name || !/\S[\s,]+\S/.test(name) || roleOnly.test(name) ||
    /^[A-Z][A-Za-z]+\/\S+$/.test(name) ? "" : name;
}

// A status worth saying. The usual ones (a report that is final, a visit that took place) go without saying.
const routine = /^(final|amended|corrected|appended|registered|arrived|finished|fulfilled|completed|complete|active|current|in-progress|confirmed|unconfirmed|resolved|unknown|planned|booked|accepted|recorded|available|routine|normal|historical|historical med|print|e-prescribe|phone in|no print|fax|otc|sample)$/i;
export const notableStatus = (status) => !routine.test(String(status ?? "").trim());
// Statuses in words: "entered-in-error" reads "Entered in error", "noshow" reads "Missed".
const statusNames = { noshow: "Missed", cancelled: "Canceled", waitlist: "On the waitlist", proposed: "Requested", pending: "Requested", "not-done": "Not given", "on-hold": "On hold", stopped: "Stopped" };
export const statusWords = (status) => statusNames[String(status).toLowerCase()] || String(status).replace(/-/g, " ").replace(/^[a-z]/, (letter) => letter.toUpperCase());

// What systems call the parts of a result, in words.
export const fieldNames = {
  "gene-studied": "Gene", "dna-chg": "DNA change", "dna-chg-type": "Change type", "amino-acid-chg": "Protein change", "amino-acid-chg-type": "Protein change type",
  "molecular-consequence": "Effect", "variation-code": "Variant", "genomic-source-class": "Source", "transcript-ref-seq": "Transcript",
  "allelic-frequency": "Allele frequency", "sample-allelic-frequency": "Allele frequency", "allelic-state": "Allelic state",
  "mode-of-inheritance": "Inheritance", "variant-inheritance": "Inheritance", "clinical-significance": "Significance", "variant-id": "Variant ID",
};
// Any other system name ("cytogenomic-nomenclature") reads as words.
export const fieldName = (name) => fieldNames[String(name).toLowerCase()] ||
  (/^[a-z]+(-[a-z]+)+$/.test(name) ? name.replace(/-/g, " ").replace(/^[a-z]/, (letter) => letter.toUpperCase()) : sentence(String(name).replace(snomedTags, "")));

const unitWords = [[/mm\[Hg\]/g, "mmHg"], [/ Cel\b/g, " °C"], [/\[degF\]/g, "°F"], [/\[lb_av\]/g, "lb"], [/\[in_i\]/g, "in"], [/\{?alcoholic_units\}?\/day/g, "drinks a day"]];
const snomedTags = /\s*\((observable entity|finding|disorder|procedure|qualifier value|body structure|situation|regime\/therapy|morphologic abnormality)\)/gi;
const month = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export const day = (iso) => month.format(new Date(iso.slice(0, 10) + "T12:00:00Z"));
const pad = (n) => String(n).padStart(2, "0");
// Dates in any of the ways systems write them: 2022-02-28T00:00:00, Tue 5/28/2019, 09-13-2021.
const dates = (text, formatDate = day) => text
  .replace(/\b(\d{4}-\d{2}-\d{2})(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?\b/g, (_, iso) => formatDate(iso))
  .replace(/\b(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]* )?(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/g, (_, m, d, y) => formatDate(y + "-" + pad(m) + "-" + pad(d)));
// One value as a person would write it.
export function plainValue(value, formatDate) {
  let words = String(value ?? "").replace(/\r/g, "").trim().replace(snomedTags, "");
  for (const [unit, plain] of unitWords) words = words.replace(unit, plain);
  return sentence(dates(words, formatDate)).replace(/^[a-z](?=[a-z]{2})/, (letter) => letter.toUpperCase());
}

// Fields a patient has no use for: how the order was keyed in, and the pharmacy's fax, phone and codes.
const clerical = /^(ordering mode|order type|order class|vfc status|vfc status code|ndc|ndc description|ndc code|administer user|entered by|perform date|pharmacy (fax|phone|zip|state|id|ncpdp|npi))$/i;
// Field names as a person would put them.
const labelWords = { sig: "Directions", "start date": "Started", "stop date": "Until", "end date": "Until" };
// Words as a person would write them, piece by piece: units, dates and field labels in plain form, codes and clerical fields
// left out, a blood pressure as one reading, and a finding's heading dropped when the next piece spells it out.
export function plainText(text, formatDate) {
  const pharmacy = [];
  let pieces = String(text ?? "").split(" · ").map((piece) => piece.replace(/\r/g, "").trim().replace(/^[·•\-–]\s*/, "")).flatMap((piece) => {
    const labelled = piece.match(/^\(([^)]+)\)\s*(.*)$/);
    if (labelled) {
      const [, label, value] = labelled;
      if (clerical.test(label) || !value) return [];
      if (/^pharmacy (name|address|city)$/i.test(label)) return pharmacy.push(value), [];
      const name = labelWords[label.toLowerCase()];
      if (name === "Directions") return [sentence(value)];
      return [name && /^(Started|Until)$/.test(name) ? name + " " + value : (name || label[0] + label.slice(1).toLowerCase()) + ": " + sentence(value).replace(/^[a-z](?=[a-z]{2,}\b)/, (letter) => letter.toUpperCase())];
    }
    const named = piece.match(/^([a-z]+(?:-[a-z]+)+)\s+(\S.*)$/i);
    if (named && fieldNames[named[1].toLowerCase()]) return [fieldNames[named[1].toLowerCase()] + ": " + named[2]];
    // Epic's order class trails the directions: "…each day., Starting Tue 5/28/2019, Until Wed 5/27/2020, Normal".
    return [piece.replace(/\.,/g, ",").replace(/,\s*(Normal|Historical Med|Print|E-Prescribe|Phone In|No Print|Fax|OTC|Sample)$/i, "")
      .replace(/, (Starting|Until) /g, (_, word) => ", " + word.toLowerCase() + " ").replace(/\s+,/g, ",").replace(/\s*\b(N\/A|Unknown)\b/g, "")];
  }).map((piece) => statusNames[piece.toLowerCase()] || /^[a-z]+(-[a-z]+)+$/.test(piece) && /^(entered-in-error|on-hold|not-done)$/.test(piece) && statusWords(piece) || plainValue(piece, formatDate))
    .filter((piece) => piece && !/^\d{5,}$/.test(piece) && !/^[a-z]+(-[a-z]+)+$/i.test(piece) && notableStatus(piece) && !roleOnly.test(piece));
  if (pharmacy.length) pieces.push("Pharmacy: " + pharmacy.join(", "));
  // "Systolic blood pressure 118 mmHg · Diastolic blood pressure 76 mmHg" reads 118/76 mmHg.
  const top = pieces.findIndex((piece) => /^systolic blood pressure\b/i.test(piece)), bottom = pieces.findIndex((piece) => /^diastolic blood pressure\b/i.test(piece));
  if (top >= 0 && bottom >= 0) {
    const [high, unit = ""] = pieces[top].replace(/^systolic blood pressure:?\s*/i, "").split(/\s+(.+)/), low = pieces[bottom].replace(/^diastolic blood pressure:?\s*/i, "").split(/\s+/)[0];
    pieces = [(high + "/" + low + " " + unit).trim(), ...pieces.filter((_, i) => i !== top && i !== bottom)];
  }
  // "Left ventricle findings: End-diastolic volume" is only the heading of "End-diastolic volume: Mild increase".
  const heads = new Set(pieces.filter((piece) => piece.includes(": ")).map((piece) => piece.split(": ")[0].toLowerCase()));
  const after = (piece) => piece.split(": ").slice(1).join(": ").toLowerCase();
  pieces = pieces.filter((piece) => piece.includes(": ") ? !heads.has(after(piece)) : !heads.has(piece.toLowerCase()))
    // A value that only repeats its own name ("Cardiomyopathy: cardiomyopathy type") is a blank the system left.
    .filter((piece) => !piece.includes(": ") || !after(piece).startsWith(piece.split(": ")[0].toLowerCase()))
    .map((piece) => piece.replace(/^([^:]{2,60}: )([a-z])(?=[a-z]{2,}\b)/, (_, name, letter) => name + letter.toUpperCase()));
  return [...new Set(pieces)].join(" · ");
}

// Titles that name their own kind ("Allergy · lisinopril") or a system's filing ("Care plan · Longitudinal"). The kind is
// already shown next to the title, so the title keeps only what is particular to this record.
function ownTitle(title, type) {
  const text = String(title ?? "");
  if (type === "AllergyIntolerance") {
    const name = text.replace(/^Allergy · /, "");
    return /^(not on file|none|no known allergies|nkda|nka)$/i.test(name) ? "No Known Allergies" : name;
  }
  if (type === "CarePlan") return /^care plan\b/i.test(text) ? "Care Plan" : text;
  if (type === "CareTeam") return /^care team$/i.test(text) ? "Care Team" : text;
  return text;
}

// One record, in people's words: its title, the line about it, who it names, and the details of its popup.
const visitWords = "encounter|visit|appointment|admission|consult|telehealth|telemedicine|video|phone|office|inpatient|outpatient|emergency|hospital|clinic";
// A visit's name that only says what kind of visit it was ("Outpatient", "Office Visit") and nothing about it.
export const onlyVisitKind = (title) => new RegExp("^\\W*(" + visitWords + ")(\\W+(" + visitWords + "))*\\W*$", "i").test(String(title ?? "")) || scheduled.test(String(title ?? ""));
// The slot a clinic's schedule or bill calls a visit: "FOLLOW UP 15", "OFFICE/ OUTPATIENTVISIT EST MOD-HIGH", "PR OFFICE OUTPATIENT VISIT 5 MINUTES".
const slotWords = visitWords + "|outpatientvisit|indirect|virtual|pr|e&m|new|est|established|patient|follow.?up|return|procedure|low|mod|moderate|high|level|minutes?|mins?|\\d+";
const scheduled = new RegExp("^\\W*(?=.*[a-z])(?:" + slotWords + ")(?:\\W+(?:" + slotWords + "))*\\W*$", "i");
// What a visit is called: what it was for, then what was found there, then plainly what kind it was.
export function visitTitle({ title = "", types = [], reasons = [], found = [] }) {
  const own = (list) => [...new Map(list.filter((one) => one && !onlyVisitKind(one)).map((one) => [one.toLowerCase(), titleCase(recordTitle(one))])).values()];
  const why = own([title]).length ? own([title]) : own(reasons).length ? own(reasons) : own(types).length ? own(types) : own(found);
  // Three or more is a list, and the first of them would pass for all of it.
  if (why.length && (why.length < 3 || why[0] !== own(found)[0])) return why.slice(0, 2).join(" and ");
  const kind = [title, ...types].join(" ");
  return /emergency/i.test(kind) ? "Emergency Visit" : /indirect|virtual|video|phone|tele(?:health|medicine)/i.test(kind) ? "Phone or Online Visit" : /procedure/i.test(kind) ? "Procedure"
    : /follow.?up/i.test(kind) ? "Follow-Up Visit" : /inpatient|admission|hospital/i.test(kind) ? "Hospital Visit" : /office|established|\bnew\b|\best\b/i.test(kind) ? "Office Visit" : /outpatient/i.test(kind) ? "Outpatient Visit" : kind.trim() ? "Visit" : "";
}
export function present(n) {
  const type = n.resourceType;
  const facts = (n.facts || []).map(([name, values]) => {
    // An allergy or a health problem's date is when it began, not when it was written down.
    if (name === "When") return [/^(AllergyIntolerance|Condition)$/.test(type) && values.filter(Boolean).length === 1 ? "Since" : name, values];
    const shown = values.map((value) => name === "Who" ? personName(value) : name === "Status" ? (notableStatus(value) ? statusWords(value) : "") : plainText(value)).filter(Boolean);
    return [fieldName(name), [...new Set(shown)]];
  });
  // A blood pressure's two parts read as one reading.
  const high = facts.find(([name]) => /^systolic blood pressure$/i.test(name))?.[1][0], low = facts.find(([name]) => /^diastolic blood pressure$/i.test(name))?.[1][0];
  if (high && low) {
    const [top, unit = ""] = high.split(/\s+(.+)/), reading = ["Result", [(top + "/" + low.split(/\s+/)[0] + " " + unit).trim()]];
    const first = facts.findIndex(([name]) => /^(systolic|diastolic) blood pressure$/i.test(name));
    facts.splice(0, facts.length, ...facts.filter(([name], i) => i === first || !/^(systolic|diastolic) blood pressure$/i.test(name)).map((row) => /^(systolic|diastolic) blood pressure$/i.test(row[0]) ? reading : row));
  }
  const lines = String(n.text ?? "").replace(/\r/g, "").split("\n").map((line) => line.trim()).filter(Boolean)
    .reduce((kept, line) => {
      const last = kept.at(-1);
      // A long line with no end to its sentence was wrapped. The next line carries on the same sentence.
      if (last && last.length >= 60 && !/[.!?:;]$/.test(last) && /^[A-Za-z][a-z]/.test(line)) kept[kept.length - 1] = last + " " + line[0].toLowerCase() + line.slice(1);
      else kept.push(line);
      return kept;
    }, []);
  // A result in sentences that is the record's whole text is shown once, as its words.
  const same = (value) => String(value).replace(/[·•\s]+/g, " ").trim().toLowerCase();
  for (let i = facts.length - 1; i >= 0; i--) if (facts[i][1].length === 1 && facts[i][1][0].length > 40 && same(lines.join(" ")).includes(same(facts[i][1][0]).slice(0, 200))) facts.splice(i, 1);
  const title = recordTitle(ownTitle(n.title, type));
  // A type that is the title again says nothing. A billing code's short prefix ("PR office outpatient visit") is not words.
  for (const row of facts) if (row[0] === "Type") row[1] = row[1].map((value) => value.replace(/^[A-Z]{2,3} (?=[a-z])/, "").replace(/^[a-z]/, (letter) => letter.toUpperCase()))
    .filter((value) => value.toLowerCase() !== title.toLowerCase());
  // A visit's type is the kind of visit ("Hospital Encounter"). Another value beside it is why the visit happened, said as Why like every visit's reason.
  const typed = facts.find(([name]) => name === "Type");
  if (type === "Encounter" && typed && typed[1].length > 1) {
    const kind = (value) => new RegExp("\\b(" + visitWords + ")\\b", "i").test(value);
    const visitKinds = typed[1].filter(kind), forWhat = typed[1].filter((value) => !kind(value));
    const why = facts.find(([name]) => name === "Why");
    if (visitKinds.length && forWhat.length) typed[1] = visitKinds, why ? why[1].push(...forWhat.filter((value) => !why[1].includes(value))) : facts.splice(facts.indexOf(typed) + 1, 0, ["Why", forWhat]);
  }
  // A record is dated by when it was true, not when it was written up. One date is the header's, not a row.
  const when = facts.findIndex(([name, values]) => name === "When" && values.filter(Boolean).length === 1);
  const date = when >= 0 ? String(facts[when][1].find(Boolean)).slice(0, 10) : undefined;
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) facts.splice(when, 1);
  // A title that carries the record's date ("Care Plan created on 09-13-2021") gives the record that date.
  const titled = !n.date && !date && String(n.title ?? "").match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  const dated = date || (titled ? titled[3] + "-" + pad(titled[1]) + "-" + pad(titled[2]) : undefined);
  // A beginning on the day the record is dated is already in its header.
  const since = facts.findIndex(([name, values]) => name === "Since" && String(values[0]).slice(0, 10) === String(n.date ?? "").slice(0, 10));
  if (since >= 0) facts.splice(since, 1);
  // A note keeps its lines. Each line is made plain on its own.
  let plain = n.text === n.title ? "" : lines.map((line) => plainText(line)).filter(Boolean).join("\n");
  // When it started and stopped, and where it is filled, are details of the record. Every system shows them as rows.
  if (n.facts) for (const [pattern, name] of [[/^Started (.+)$/, "Started"], [/^Until (.+)$/, "Until"], [/^Pharmacy: (.+)$/, "Pharmacy"]]) {
    const pieces = plain.split(" · "), found = pieces.find((piece) => pattern.test(piece));
    if (!found) continue;
    if (!facts.some(([row]) => row === name)) facts.push([name, [found.match(pattern)[1]]]);
    plain = pieces.filter((piece) => piece !== found).join(" · ");
  }
  // A care team is what each person does, beside who does it: "Primary Care Provider" beside "Dr. Irene Medina".
  // The team's own name is its title ("Family Medicine"); the kind of record already says it is a care team.
  let named = title;
  if (type === "CareTeam" && n.facts) {
    const kept = [], roles = new Map();
    for (const line of plain.split("\n")) {
      const [who, ...role] = line.split(" · ");
      if (!role.length) { kept.push(line); continue; }
      const { title: what, name } = personTitle(who), lettered = name !== who.trim();
      const job = role.join(" · ");
      const shown = lettered && what === "Dr." ? "Dr. " + name : who;
      if (!(roles.get(job) || []).includes(shown)) roles.set(job, [...roles.get(job) || [], shown]);
    }
    for (const [job, people] of roles) facts.push([job, people]);
    if (/^care team$/i.test(title) && kept.length) named = recordTitle(kept.shift());
    plain = kept.join("\n");
  }
  // How to take a medicine is its Directions, whichever system sent it: a row, like every other detail.
  if (/^(MedicationRequest|MedicationStatement|Immunization)$/.test(type) && n.facts && !facts.some(([name]) => name === "Directions")) {
    // An instruction is a sentence of a few words ("Inject 0.5 milliliter…"), not a status ("Not given").
    const how = plain.split("\n")[0].split(" · ").find((piece) => !/^Entered in error$/.test(piece) && !piece.includes(": ") && /^[A-Z][a-z]+( \S+){2,}/.test(piece) &&
      !Object.values(statusNames).includes(piece));
    // The card still shows it as its line; the popup does not repeat a line its Details already say.
    if (how) facts.unshift(["Directions", [how]]);
  }
  // A group that only lists the names of its members ("Variant · Diagnostic Implication") says nothing about this patient.
  if (n.siblings && plain && !plain.includes("\n") && plain.split(" · ").every((piece) => piece.toLowerCase() !== String(n.title).toLowerCase() &&
    [...n.siblings].some((other) => other === piece.toLowerCase() || other.startsWith(piece.toLowerCase() + " ")))) plain = "";
  // A record entered in error says so first, wherever it is shown.
  const wrong = facts.some(([name, values]) => name === "Status" && values.includes("Entered in error"));
  const text = wrong && !/^Entered in error/.test(plain) ? ["Entered in error", plain].filter(Boolean).join(" · ") : plain;
  return { title: named, text: text === named ? "" : text, author: personName(n.author), ...(dated && /^\d{4}-\d{2}-\d{2}$/.test(dated) ? { date: dated } : {}),
    ...(n.facts ? { facts: facts.filter(([, values]) => values.length) } : {}) };
}

// The documents a record can open, one of each: a note sent as a web page and as rich text is one note. A copy that is
// plain words (a web page or text) is not listed: its words are shown on the record itself.
// A system's own name for a file ("Clinical document") says nothing, so it reads "Open the Document".
const formats = ["application/pdf", "text/html", "text/plain", "text/rtf", "application/xml"];
export function documents(attachments) {
  const rank = (a) => { const at = formats.indexOf(String(a.contentType).split(";")[0]); return at < 0 ? formats.length : at; };
  const best = new Map();
  (attachments || []).forEach((a, i) => {
    if (!a.available) return;
    const key = String(a.title || "").toLowerCase(), kept = best.get(key);
    if (!kept || rank(a) < rank(kept.a)) best.set(key, { a, i });
  });
  return [...best.values()].filter(({ a }) => !/^text\/(html|plain)/.test(String(a.contentType))).sort((x, y) => x.i - y.i).map(({ a, i }) => ({ i, label: !a.title || /^(clinical )?document$/i.test(a.title) ? "Open the Document" : a.title }));
}

// What a scanner calls a set of images ("T2 AXIAL OBL", "3pl Loc"), in words.
const scanWords = { sag: "Sagittal", ax: "Axial", axial: "Axial", cor: "Coronal", obl: "Oblique", loc: "Localizer", localizer: "Localizer", "3pl": "Three-plane",
  fs: "Fat-suppressed", stir: "STIR", fstir: "Fat-suppressed STIR", ap: "Front to back", pa: "Back to front", lat: "Side", standing: "Standing" };
// Sequence names a radiologist would say as letters (STIR, FLAIR) stay. Turbo spin echo (TSE, FSE) is how, not what, so it goes.
const scanLetters = /^(STIR|DWI|ADC|FLAIR|SWI|MPR|MIP|GRE|DTI|PD|CT|MR|MRA|CTA|PET|DXA|T1|T2)$/i;
export const scanSet = (name) => String(name ?? "").replace(/\bFAT[\s-]*(SAT|SUP+|SUPPRESSED)?\b/gi, "FS").replace(/\b(TSE|FSE)\b/gi, "").split(/\s+/).filter(Boolean)
  .map((word) => scanWords[word.toLowerCase()] || (scanLetters.test(word) ? word.toUpperCase()
    : word.replace(/[A-Za-z]{3,}/g, (part) => part[0].toUpperCase() + part.slice(1).toLowerCase()))).join(" ");
// A place as written by a person: "UW health - lake street clinic" reads "UW Health – Lake Street Clinic".
// A name that is one short word in capitals (UPMC, HCA) is how that place writes itself.
// A medicine or vaccine by the name a person would use. "Influenza, Injectable, Quadrivalent" is the Influenza Vaccine. "Lf" measures only
// vaccines, so "Boostrix Tdap 2.5 Lf unit-8 mcg-5 Lf/0.5 mL syringe" is one too, and its name ends where the amounts begin. Any other
// medicine keeps its whole name: two strengths can be two drugs ("hydrocodone 5 mg-acetaminophen 325 mg").
export const isVaccine = (title) => /\d\s?Lf\b/.test(String(title ?? ""));
export function medicineName(title, vaccine = false) {
  let text = String(title ?? "").replace(/\s+/g, " ").trim();
  if (isVaccine(text)) [vaccine, text] = [true, text.replace(/\s*(?:\(|\d[\d.]*\s?Lf\b).*$/, "")];
  if (vaccine) text = text.split(/, |\s*\(/)[0].replace(/\s+(?:polysaccharide|conjugate|PPS?V ?\d+|PCV ?\d+)\b.*$/i, "");
  text = titleCase(recordTitle(text.replace(/,(?=[a-z])/gi, ", "))).replace(/\bcovid\b/gi, "COVID").replace(/\b(?:Ec|Er|Xr|Sr|Odt|Hfa)\b/g, (short) => short.toUpperCase()).replace(/ Per /g, " per ")
    .replace(/(\d)\s?(mg|mcg|ml|g|kg|units?)\b/gi, (_, n, unit) => n + " " + unit.toLowerCase().replace("ml", "mL"));
  return vaccine && text && !/\bvaccine\b/i.test(text) ? text + " Vaccine" : text;
}
// A hospital known by its initials keeps them, however its system wrote them: "Upmc" is UPMC.
const initials = (name) => /^[A-Z]{2,5}$/.test(name) || /^[A-Z][b-df-hj-np-tv-xz]{3,4}$/.test(name) && !/(?:ch|sh|th|s)$/.test(name);
export const placeName = (name) => initials(String(name ?? "").trim()) ? String(name).trim().toUpperCase() : titleCase(recordTitle(String(name ?? "").replace(/\s+-\s+/g, " – ")));
// A scan the way a person says it: "X-RAY HIP UNILATERAL W/PEL 2-3 VIEWS LEFT" is "Left Hip X-Ray". Anything else keeps its own title.
const scanKinds = [[/\bpet ?\/ ?ct\b/i, "PET/CT Scan"], [/\bpet\b/i, "PET Scan"], [/\b(?:ct|cat)\b/i, "CT Scan"], [/\bmri\b/i, "MRI"], [/\bmra\b/i, "MRA"], [/\b(?:x-?rays?|xr)\b/i, "X-Ray"], [/\b(?:ultrasound|us)\b/i, "Ultrasound"], [/\bdexa\b/i, "DEXA Scan"], [/\bmammogram\b/i, "Mammogram"]];
export function scanName(title) {
  const text = String(title ?? "").replace(/\s+/g, " ").trim(), [find, kind] = scanKinds.find(([pattern]) => pattern.test(text)) || [];
  if (!kind) return recordTitle(text);
  const side = /\b(?:bilateral|both)\b/i.test(text) ? "" : /\b(?:left|lt)\b/i.test(text) ? "Left " : /\b(?:right|rt)\b/i.test(text) ? "Right " : "";
  const dye = /\bwith (?:and without )?(?:iv )?contrast|\bw\/? ?(?:and|&) ?w\/?o\b|\bw\/? (?:iv )?contrast/i.test(text) && !/\bwithout contrast|\bw\/? ?o\b(?! ?(?:and|&))/i.test(text.replace(/with and without/i, "")) ? " With Contrast" : "";
  const part = text.replace(find, " ").replace(/\b(?:scan|exam)\b/gi, " ").replace(/\b(?:with|without|when|w\/?|wo)(?=[\s/]|$).*$|\bw\/.*$/i, " ").replace(/\d+ ?(?:-|to|or) ?\d+ views?|\d+\+? views?|\bviews?\b/gi, " ")
    .replace(/\b(?:unilateral|bilateral|both|left|right|lt|rt|limited(?: area)?|complete|portable|minimum|min|ap|lat|lateral|frontal|pa|routine|contrast)\b/gi, " ").replace(/[^A-Za-z/ -]/g, " ").replace(/(?:^|\s)[-/&](?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  return (side + titleCase(part.toLowerCase()) + " " + kind).trim().replace(/\s+/g, " ") + dye;
}
// Whether a title already names a kind ("X-Ray Right Knee" names "X-ray").
export const names = (title, kind) => !!kind && String(title ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").includes(String(kind).toLowerCase().replace(/[^a-z0-9]/g, ""));

// What a person is, from the letters after their name ("Irene Medina, MD", "Sam Lee RN"). Doctors (and anyone whose
// letters the system left off) are "Dr."; others are named for what they are, since calling a nurse "Dr." would be untrue.
const credentials = [
  [/^(MD|DO|MBBS|DDS|DMD|DPM|OD|PHD|PSYD)$/, "Dr."], [/^(RN|LPN|LVN|BSN|MSN)$/, "Nurse"], [/^(NP|APRN|ARNP|FNP|FNP-C|FNP-BC|CNP|ANP|DNP)$/, "Nurse Practitioner"],
  [/^(PA|PA-C)$/, "Physician Assistant"], [/^(CRNA)$/, "Nurse Anesthetist"], [/^(CNM)$/, "Nurse Midwife"], [/^(RD|RDN)$/, "Dietitian"],
  [/^(PT|DPT)$/, "Physical Therapist"], [/^(OT|OTR|OTR\/L)$/, "Occupational Therapist"], [/^(LCSW|MSW|LICSW)$/, "Social Worker"],
  [/^(PHARMD|RPH)$/, "Pharmacist"], [/^(MA|CMA)$/, "Medical Assistant"], [/^(RT|RRT)$/, "Respiratory Therapist"], [/^(SLP|CCC-SLP)$/, "Speech Therapist"],
];
export function personTitle(person) {
  const words = String(person ?? "").trim().split(/[\s,]+/), found = [];
  // Letters after a name are written in capitals (PhD, PsyD and PharmD aside).
  // A name keeps at least two words: "Robert MA" is a name, not Robert, a medical assistant.
  while (words.length > 2) {
    const last = words.at(-1), title = (last === last.toUpperCase() || /^(PhD|PsyD|PharmD)$/.test(last)) && credentials.find(([pattern]) => pattern.test(last.toUpperCase()))?.[1];
    if (!title) break;
    found.push(title), words.pop();
  }
  // A title can come first too ("Dr. Ana Ruiz", "Nurse Sam Lee"). A name keeps at least two words.
  const before = { dr: "Dr.", "dr.": "Dr.", doctor: "Dr.", nurse: "Nurse" };
  while (words.length > 2 && before[words[0].toLowerCase()]) found.push(before[words.shift().toLowerCase()]);
  const name = found.length ? words.join(" ") : String(person ?? "").trim();
  return { title: found.includes("Dr.") || !found.length ? "Dr." : found.at(-1), name };
}
// A person as the patient would say them: "Dr. Megan Jones". Someone whose letters say they are not a doctor is written
// the way the hospital wrote them ("Sam Lee, RN"), so no one is called a doctor who is not one.
// A place or a team is not a person ("Stanford Neuro Opthalmology Dept", "Mercy Eye Care"), so it is never "Dr.".
const placeWords = /\b(dept|department|clinic|center|centre|hospital|health|medical|medicine|group|institute|institude|care|services?|associates|pharmacy|lab|laboratory|imaging|radiology|practice|system|university|team|unit|office|partners|specialists?)\b/i;
// The patient's own entries say "You": what they reported is theirs, not a clinician's.
const sameName = (a, b) => { const words = (name) => String(name ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean).sort().join(" "); return !!words(a) && words(a) === words(b); };
export function personShown(person, patient = "") {
  if (sameName(person, patient)) return "You";
  if (placeWords.test(String(person ?? ""))) return recordTitle(String(person).trim());
  const { title, name } = personTitle(person);
  return title === "Dr." ? "Dr. " + name : String(person ?? "").trim();
}

// Why something did not arrive, for a person to read: a search's coverage (shared/coverage.js), or a file's reason in the
// import's or a vendor's words. When trying again can help, it says so.
const again = " Refresh to try again.";
function failedStatus(status, said = "") {
  if (status === 429) return "The portal was too busy." + again;
  if (status >= 500 || /\btransient\b/i.test(said)) return "The portal had a problem sending this." + again;
  if (status === 401 || status === 403) return "The portal didn’t allow it.";
  if (status === 404 || status === 410) return "The portal couldn’t find it.";
  if (status) return "The portal turned down the request.";
  return "";
}
const reasonWords = {
  http: ({ status }) => failedStatus(status),
  unreachable: () => "The portal couldn’t be reached." + again,
  busy: () => failedStatus(429),
  unreadable: () => "The portal’s answer couldn’t be read." + again,
  limit: () => "There were too many to fetch in one go.",
  "no-patient": ({ count }) => count === 1 ? "One record didn’t say whose it is, so it was left out." : count + " records didn’t say whose they are, so they were left out.",
  "not-configured": () => "Order and referral access not configured.",
  "signed-out": () => "The sign-in ended before this arrived." + again,
};
// What the network or a parser says when a read fails. Files saved by older imports kept it as their reason.
const networkSaid = /^(fetch failed|terminated|other side closed|socket hang up|the operation (was aborted|timed out)\b.*|.*\b(ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|UND_ERR_[A-Z_]+)\b.*)$/i;
const parserSaid = /^(Unexpected (token|end of JSON)\b.*|Unexpected .*\bJSON\b.*|.* is not valid JSON.*)$/;
export function refusal(value) {
  const coverage = coverageOf(value), said = String(value ?? "");
  const words = coverage ? coverage.reasons.map((reason) => reasonWords[reason.code]?.(reason) || reasonWords.unreadable())
    : networkSaid.test(said) ? [reasonWords.unreachable()] : parserSaid.test(said) ? [reasonWords.unreadable()]
    : [failedStatus(Number(said.match(/\bHTTP (\d{3})\b|\((\d{3})\)/)?.slice(1).find(Boolean)), said) || said.replace(/^./, (letter) => letter.toUpperCase()).replace(/\.?$/, ".")];
  const once = [...new Set(words)], retry = once.some((line) => line.endsWith(again));
  return once.map((line) => line.replace(again, "")).join(" ") + (retry ? again : "");
}
// What the patient reads when an import brought nothing it could keep.
export const importFailure = {
  signedOut: "The sign-in ended before your records arrived. Sign in again.",
  nothing: "Nothing arrived from this health system. Try again later.",
};

// Is the name a person typed the one on a record? Their first and last names must be there. A middle name, an accent, capitals
// and a short form ("Meg" for "Megan") do not matter.
export const nameWords = (name) => String(name ?? "").normalize("NFKD").replace(/[\u0300-\u036f'’.]/g, "").toLowerCase().split(/[^\p{L}]+/u).filter((word) => word && !/^(jr|sr|ii|iii|iv|mr|mrs|ms|miss|dr)$/.test(word));
export function sameNamed(typed, onRecord) {
  const mine = nameWords(typed), theirs = nameWords(onRecord);
  return !!mine.length && !!theirs.length && mine.includes(theirs.at(-1)) && mine.some((word) => word === theirs[0] || (Math.min(word.length, theirs[0].length) > 2 && (word.startsWith(theirs[0]) || theirs[0].startsWith(word))));
}

// Text cut to fit a card: at the end of a sentence or clause if one fits, else between words, never inside one.
export function shorten(text, most) {
  const words = String(text ?? "").trim();
  if (words.length <= most) return words;
  // A date ("May 28, 2019") is one unit: no cut at the comma between its day and year, or inside it.
  const room = words.slice(0, most + 1), ends = [...room.matchAll(/[.;,] /g)].map(({ index }) => index)
    .filter((at) => !(room[at] === "," && /\d$/.test(room.slice(0, at)) && /^, \d{4}/.test(words.slice(at))) && !(room[at] === "." && /\b(?:Dr|Mr|Mrs|Ms|vs|e\.g|i\.e)$/.test(room.slice(0, at))));
  const clause = ends.at(-1) ?? -1;
  if (clause >= most / 3) return words.slice(0, clause + (words[clause] === "." ? 1 : 0)) + (words[clause] === "." ? "" : "…");
  return room.slice(0, room.lastIndexOf(" ")).replace(/\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?( \d{1,2})?$/, "").replace(/[\s,;:(–-]+(?:(?:Dr|Mr|Mrs|Ms|vs|e\.g|i\.e)\.)?$/, "").replace(/[\s,;:(–-]+$/, "") + "…";
}

// ---------------------------------------------------------------------------------------------
// A paper record's words, laid out as the document they came from: headings, label and value rows, lists and paragraphs.
// The page itself (its web address, "1 of 4", the patient's own name and record number on every page) is not information.
const identityLabel = /^(patient|patient name|name|legal name|preferred name|dob|d\.o\.b\.?|date of birth|birth ?date|mrn|mr ?#|medical record( number| #| no\.?)?|account( number| #| no\.?)?|acct ?#?|csn|fin|ssn|pcp|primary care provider)$/i;
const shortForms = [[/\bHX\b/g, "History"], [/\bHPI\b/g, "History of Present Illness"], [/^ROS$/, "Review of Systems"], [/\bPMH\b/g, "Past Medical History"],
  [/\bPSH\b/g, "Past Surgical History"], [/\bA\/P\b/g, "Assessment and Plan"], [/\bDX\b/g, "Diagnosis"], [/\bRX\b/g, "Prescriptions"], [/\bF\/U\b/g, "Follow-Up"]];
const docLabel = (label) => {
  let text = label.replace(/[\s:]+$/, "").replace(/^[•▪·*-]\s*/, "").trim();
  if (!/[a-z]/.test(text)) text = titleCase(recordTitle(text).replace(/^[a-z]/, (c) => c.toUpperCase()));
  for (const [from, to] of shortForms) text = text.replace(from, to);
  return text;
};
const cellsOf = (line) => line.trim().split(/\t+|\s{3,}|\s*\|\s*/).map((cell) => cell.trim()).filter(Boolean);
const pairOf = (cell) => { const at = cell.indexOf(": "); return at > 0 && at <= 60 ? [cell.slice(0, at), cell.slice(at + 2).trim()] : cell.endsWith(":") ? [cell.slice(0, -1), ""] : null; };
const capsLabel = (label) => /[A-Z]{2}/.test(label) && !/[a-z]/.test(label);
const bullet = /^[•▪·*]\s+|^-\s*(?=[A-Z])/;
const pageCounter = /^(page\s+)?\d+\s+of\s+\d+\b|^page \d+(\s*(of|\/)\s*\d+)?$/i;
const furniture = /©|\(c\)\s*\d{4}|all rights reserved|licensed from/i;
// What a form prints where nothing was filled in is not information.
const blank = /^(no data( to display)?|not on file|none recorded|n\/a)$/i;
const dateOnly = /^(\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2}|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2},? \d{4})$/;
const joiner = /(\b(or|and|of|the|to|in|for|with|from)|[,/&-])$/i;
const answers = /^(.{3,60}?)[\s,]+(Yes|No|Never|None|[A-Z][a-z]+)$/;
const titleLike = (line) => { const words = line.split(/\s+/);
  return words.length <= 7 && line.length <= 60 && !/[.,;:!?]$/.test(line) && /^[A-Z0-9]/.test(line) && !/\s{3,}|\t/.test(line) &&
    words.filter((word) => /^[a-z]/.test(word)).every((word) => smallWords.has(word)); };
const openValue = (value) => (value.match(/\(/g) || []).length > (value.match(/\)/g) || []).length || (value.split(/\s+/).length > 3 && !/[.!?)]$/.test(value));
const labelShown = (label) => { const text = label.replace(/[\s:]+$/, "").replace(/^[•▪·*-]\s*/, "").trim();
  return /^[A-Z0-9/&#-]{1,4}$|\//.test(text) && !/\s/.test(text) ? text : docLabel(text); };

// What the popup already says (the record's date, who wrote it) is not said again in its words.
export function paperDocument(text, said = {}) {
  const raw = String(text ?? "").replace(/\r/g, "").split("\n").map((line) => line.trim());
  const seen = new Map();
  for (const line of raw) seen.set(line, (seen.get(line) || 0) + 1);
  // A line runs on into the next only when it reaches across the page; a short line ends where it ends.
  const lengths = raw.filter(Boolean).map((line) => line.length).sort((a, b) => a - b);
  const width = lengths[Math.floor(lengths.length * 0.9)] || 80, full = (line) => line.length >= width * 0.72;
  const url = /https?:\/\/|www\./i;
  const blocks = [], last = () => blocks.at(-1), add = (block) => blocks.push(block);
  // A bulleted row right under a plain one ("Musculoskeletal: RLE", then "• Inspection: …") is part of it, and sits under it.
  const addRow = (label, value, bulleted = false) => {
    const name = label.replace(/[\s:]+$/, "").trim(), said = value.replace(bullet, "").replace(/\|+$/, "").trim();
    if (identityLabel.test(name) || blank.test(said)) return;
    const above = last()?.type === "rows" && last().rows.at(-1);
    const row = [labelShown(name), said, bulleted && !!above && (above[2] || !above[3])];
    row[3] = bulleted;
    if (last()?.type === "rows") last().rows.push(row); else add({ type: "rows", rows: [row] });
  };
  let banner = false, prev = "";
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i];
    if (line) prev = line;
    if (!line) { if (last()?.open) last().open = false; banner = false; continue; }
    // The page around the words.
    // A section that says only that nothing was filled in goes, its heading with it.
    if (blank.test(line.replace(bullet, ""))) { if (last()?.type === "sub") blocks.pop(); continue; }
    if (pageCounter.test(line) || furniture.test(line) ||
      (url.test(line) && (seen.get(line) > 1 || line.replace(/\S*(https?:\/\/|www\.)\S*/g, "").split(/\s+/).filter(Boolean).length <= 8))) continue;
    // The patient's own name and numbers (and the rest of that line, where it wrapped) are theirs already.
    const cells = cellsOf(line.replace(bullet, "")), pairs = cells.map(pairOf);
    if (pairs.filter((pair) => pair && identityLabel.test(pair[0].trim())).length >= (cells.length > 1 ? 1 : 2)) { banner = full(line) || /\|/.test(line); continue; }
    if (banner && line.split(/\s+/).length <= 4 && !line.includes(":")) { banner = false; continue; }
    banner = false;
    const isBullet = bullet.test(line), body = line.replace(bullet, "");
    if (cells.length > 1 && pairs.every(Boolean)) { for (const pair of pairs) addRow(...pair, isBullet); continue; }
    if (cells.length === 2 && cells[0].length <= 60 && !/[.!?]$/.test(cells[0])) { addRow(cells[0], cells[1], isBullet); continue; }
    const pair = pairOf(body), row = last()?.type === "rows" && last().rows.at(-1);
    // A line that carries on the row above: the rest of its value ("(range 10-70)") or of its label ("Anxious or" / "Depressed").
    if (row && !isBullet && body.length <= 48 && (!pair || (!pair[1] && /^[a-z]/.test(body)))) {
      if (/^\(/.test(body) || (/^[a-z]/.test(body) && openValue(row[1]))) { row[1] += " " + body; continue; }
      if (/^[a-z]/.test(body) || joiner.test(row[0])) { row[0] = labelShown(row[0] + " " + body.replace(/:$/, "")); continue; }
    }
    // A row whose two columns ran together ("Returned to previous work Yes").
    // An answer other than yes or no is only split off a line that reads as a question ("Working status before surgery Retired"), never off a title.
    const ran = !pair && !isBullet && row && body.match(answers);
    if (ran && ran[1].split(/\s+/).length >= 2 && (/^(Yes|No|Never|None)$/.test(ran[2]) || (!ran[1].includes(",") && !titleLike(body)))) { addRow(ran[1], ran[2]); continue; }
    // A date the page repeats at its top, carrying on the same part, is said once.
    // A date on its own line starts a new part, dated that day (a form filled in the day before, say). Repeated at the top of a page, it is said once.
    if (dateOnly.test(body)) { if (!blocks.some((block) => block.dated === body)) add({ type: "heading", text: body, dated: body }); continue; }
    if (pair && capsLabel(pair[0])) {
      // "PAST MEDICAL HX:" heads what follows. "CHIEF COMPLAINT: Right knee pain" is a row. A sentence after its label is a paragraph.
      if (!pair[1]) { add({ type: "heading", text: docLabel(pair[0]) }); continue; }
      if (pair[0].trim().length > 4 && (pair[1].split(/\s+/).length >= 5 || full(line))) { add({ type: "heading", text: docLabel(pair[0]) }); add({ type: "para", text: pair[1], open: full(line) }); continue; }
      addRow(pair[0], pair[1], isBullet); continue;
    }
    if (pair && pair[1] && pair[0].split(/\s+/).length <= 5) { addRow(pair[0], pair[1], isBullet); continue; }
    if (isBullet && pairOf(body)?.[1]) { addRow(...pairOf(body), true); continue; }
    if (isBullet) { if (last()?.type === "list") last().items.push(body); else add({ type: "list", items: [body] }); last().open = full(line); continue; }
    if (last()?.type === "list" && last().open) { last().items[last().items.length - 1] += " " + body; last().open = full(line); continue; }
    if (last()?.type === "para" && last().open) { last().text += (/-$/.test(last().text) ? "" : " ") + body; last().open = full(line); continue; }
    if (titleLike(body) && !full(line)) {
      // A heading the one before it already said ("SOCIAL HX:", then "Social History") is said once.
      if (!(last()?.type === "heading" && last().text.toLowerCase() === body.toLowerCase())) add({ type: "sub", text: body });
      continue;
    }
    add({ type: "para", text: body, open: full(line) });
  }
  // Short lines in a row with nothing under each (a signature, an address) are kept as lines. A heading with nothing under it says nothing.
  const out = [];
  for (const block of blocks) {
    const prior = out.at(-1);
    if (block.type === "rows" && prior?.type === "rows") { prior.rows.push(...block.rows); continue; }
    if (block.type === "sub" && prior && (prior.type === "sub" || prior.type === "lines") && !dateOnly.test(block.text) && !dateOnly.test(prior.text || "")) {
      if (prior.type === "sub") out[out.length - 1] = { type: "lines", lines: [prior.text, block.text] }; else prior.lines.push(block.text);
    } else out.push(block);
  }
  const sameDay = (value) => { const us = String(value).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return !!said.date && !!us && said.date.slice(0, 10) === us[3] + "-" + us[1].padStart(2, "0") + "-" + us[2].padStart(2, "0"); };
  const author = String(said.author || "").replace(/,.*$/, "").trim().toLowerCase();
  const byAuthor = (line) => !!author && line.toLowerCase().replace(/^(electronically )?signed by /, "").startsWith(author);
  for (const block of out) {
    if (block.type === "rows") block.rows = block.rows.filter(([label, value]) => !(/^date( of (visit|service|encounter))?$/i.test(label) && sameDay(value)));
    if (block.type === "lines") block.lines = block.lines.filter((line) => !byAuthor(line));
  }
  for (let i = out.length - 1; i >= 0; i--) if ((out[i].type === "rows" && !out[i].rows.length) || (out[i].type === "lines" && !out[i].lines.length) ||
    (out[i].type === "para" && /^(electronically )?signed by /i.test(out[i].text) && byAuthor(out[i].text))) out.splice(i, 1);
  // The lines before the record's own first heading or answer that only name the page (the visit, the portal's section, who and when) repeat the popup's header.
  while (out.length && !["heading", "rows"].includes(out[0].type) && (out[0].type !== "para" || (out[0].text.length < 90 && !/[.!?]$/.test(out[0].text)))) out.shift();
  // A dated part takes its name from the line under it ("General Health, Habits, About You"), with the date beneath; else it is named by its date.
  for (let i = 0; i < out.length; i++) if (out[i].dated) {
    const shown = readableDate(out[i].dated), named = out[i + 1];
    // A long name reads better as the line under the date than as a heading in capitals.
    if (named && (named.type === "para" || named.type === "sub") && named.text.length <= 120 && !/[.!?]$/.test(named.text))
      out.splice(i, 2, ...(named.text.length <= 40 ? [{ type: "heading", text: named.text }, { type: "sub", text: shown }] : [{ type: "heading", text: shown }, { type: "sub", text: named.text }]));
    else out[i] = { type: "heading", text: shown };
  }
  return out.filter((block, i) => !(["heading", "sub"].includes(block.type) && (!out[i + 1] || ["heading"].includes(out[i + 1].type) || (block.type === "sub" && out[i + 1].type === "sub"))))
    .map(({ open, dated, ...block }) => tidy(block));
}
// A space the page left before a full stop or comma ("after MRI .") is not the writer's.
// A dash pressed against its words ("0 -No Pain") is a dash between them.
const tidyText = (text) => String(text).replace(/\s+([.,;:])(?=\s|$)/g, "$1").replace(/(\S) -(?=[A-Z])/g, "$1 – ");
const tidy = (block) => ({ ...block, ...(block.text ? { text: tidyText(block.text) } : {}), ...(block.items ? { items: block.items.map(tidyText) } : {}),
  ...(block.rows ? { rows: block.rows.map(([label, value, nested]) => [label, tidyText(value).replace(/^[a-z]/, (letter) => letter.toUpperCase()), ...(nested ? [true] : [])]) } : {}) });
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const readableDate = (text) => { const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/), iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return us ? months[us[1] - 1] + " " + Number(us[2]) + ", " + us[3] : iso ? months[iso[2] - 1] + " " + Number(iso[3]) + ", " + iso[1] : text; };
// What a file kept as it is, is called: by its ending, which says which program opens it.
export const keptFileKind = (ending) => ending ? String(ending).toUpperCase() + " file" : "File";
