// Reads the date, clinician and place from a paper record: a PDF from a portal, a scan or a photo. Fixed rules choose them.
// A detail counts only when the page labels it. Two different answers are both returned, so the patient can choose.

// Each group is tried in order. A later one is used only when the ones before it found nothing.
const labels = {
  date: [
    ["date of service", "service date", "date(s) of service", "dos", "visit date", "date of visit", "encounter date", "date of encounter", "appointment date", "exam date", "date of exam", "examination date", "study date", "date of study",
      "procedure date", "date of procedure", "surgery date", "date of surgery", "admission date", "date of admission", "admit date", "collection date", "date collected", "collected", "collected on", "specimen collected",
      // A prescription is dated by the exam or fitting it came from. Eye clinics shorten eyeglasses to EG and contact lenses to CL.
      "date of eg exam", "date of cl exam", "date of fitting", "date of cl fitting", "fitting date", "prescription date", "date of prescription", "rx date", "date prescribed", "date written"],
    ["report date", "date of report", "reported", "letter date", "note date", "date of note"],
    ["date"],
  ],
  who: [
    ["provider", "provider name", "clinician", "rendering provider", "treating provider", "treating physician", "visit provider", "attending provider", "attending physician", "attending", "performing provider", "performing physician", "performed by",
      "physician", "physician name", "doctor", "surgeon", "therapist", "seen by", "author"],
    ["interpreting physician", "interpreting provider", "interpreted by", "reading physician", "read by", "radiologist", "pathologist", "dictated by", "electronically signed by", "signed by"],
    ["ordering provider", "ordering physician", "ordered by", "authorizing provider", "requesting provider", "requesting physician"],
  ],
  where: [
    ["facility", "facility name", "hospital", "hospital name", "clinic", "clinic name", "practice", "practice name", "performing facility", "service facility", "treating facility"],
    ["location", "service location", "visit location", "place of service", "performing lab", "performing laboratory", "laboratory"],
  ],
  born: [["date of birth", "dob", "birth date", "birthdate", "birthday", "patient dob"]],
  specialty: [["specialty", "speciality", "department", "dept", "service line", "division"]],
};
// Labels that end a value or start something else. Nothing is read from them.
const others = ["patient", "patient name", "name", "mrn", "medical record number", "account", "account number", "age", "sex", "gender", "phone", "telephone", "tel", "fax", "address", "npi", "status", "time", "page", "room", "insurance",
  "referring provider", "referring physician", "referred by", "primary care provider", "primary care physician", "pcp", "billing provider", "reason for visit", "reason", "diagnosis", "exam", "examination", "procedure", "study", "visit type", "type",
  "print date", "printed", "printed on", "date printed", "received", "date received", "discharge date", "date of discharge", "accession", "accession number", "order number", "specimen", "email", "visit", "result", "test"];
const known = new Map(others.map((name) => [name, null]));
for (const [field, groups] of Object.entries(labels)) groups.forEach((names, group) => names.forEach((name) => known.set(name, { field, group, name })));
const pattern = [...known.keys()].sort((a, b) => b.length - a.length).map((name) => name.replace(/[()]/g, "\\$&").replace(/ /g, "\\s+")).join("|");
const inline = new RegExp("(?<![\\p{L}\\d])(" + pattern + ")\\s*[:：]\\s*", "giu"), alone = new RegExp("^(" + pattern + ")\\s*[:：]?$", "iu");
// These read as a label without a colon, because the value after them is checked closely.
const bare = new RegExp("^(" + [...labels.date[0].filter((name) => name.includes(" ")), "electronically signed by", "interpreted by", "ordered by", "performed by", "dictated by"].join("|").replace(/[()]/g, "\\$&").replace(/ /g, "\\s+") + ")\\s+(?=\\S)", "iu");
// "Referring Provider:" is not "Provider:". Words like these before a label change what it means.
const changes = /(?:^|[\s(])(?:referring|referred|primary|care|billing|insurance|ordering|previous|prior|next|old|mailing|home|birth|print|printed|discharge|other|secondary|consulting|supervising|emergency|patient|patient's|receiving|sending|last|first|due|follow-up|followup|expiration|expiry|expires|effective|start|end|signature|of|your|the|no|non)\s*$/i;
export const clean = (value) => String(value || "").replace(/\p{C}/gu, " ").replace(/\s+/g, " ").trim();
const meaning = (word) => known.get(clean(word).toLowerCase());
// "Name LEE, ANN" beside an empty label is the next label with its own value. A scan often loses the colon that would say so.
const nextLabel = /^(?:patient\s+name|name|mrn|dob)\s+\S/i;
// The area of the page a value came from: its lines on the first page they are on.
function spot(...lines) {
  const on = lines.filter((line) => line?.box && line.page === lines[0]?.page);
  return on.length ? { box: [Math.min(...on.map(({ box }) => box[0])), Math.min(...on.map(({ box }) => box[1])), Math.max(...on.map(({ box }) => box[2])), Math.max(...on.map(({ box }) => box[3]))] } : {};
}

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const monthWord = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const shapes = [
  [/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/, ([, y, m, d]) => [y, m, d]],
  [/^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/, ([, m, , d, y]) => [y, m, d]],
  [new RegExp("^" + monthWord + "\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)", "i"), ([, m, d, y]) => [y, months.indexOf(m.slice(0, 3).toLowerCase()) + 1, d]],
  [new RegExp("^(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+" + monthWord + "\\.?,?[\\s-]+(\\d{4})(?!\\d)", "i"), ([, d, m, y]) => [y, months.indexOf(m.slice(0, 3).toLowerCase()) + 1, d]],
];
// US dates put the month first. One that cannot be a real past day is refused.
export function readDate(value, today) {
  const words = clean(value).replace(/^(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\.?,?\s+/i, "");
  for (const [shape, order] of shapes) {
    const match = shape.exec(words);
    if (!match) continue;
    let [y, m, d] = order(match).map(Number);
    if (y < 100) y += y <= Number(today.slice(2, 4)) ? 2000 : 1900;
    const day = [String(y), String(m).padStart(2, "0"), String(d).padStart(2, "0")].join("-"), real = new Date(day + "T00:00:00Z");
    return !Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === day && day >= "1900-01-01" && day <= today ? day : "";
  }
  return "";
}
const degrees = /^(?:md|do|np|pa|pa-?c|rn|aprn|arnp|fnp|fnp-?c|fnp-?bc|cnp|crnp|crna|cnm|dpt|pt|ot|otr|phd|psyd|dds|dmd|dpm|od|dc|lcsw|lpc|pharmd|mbbs|facs|facc|faap|facog|mph|ms|bsn|msn|jr|sr|ii|iii|iv)$/i;
// A person's name, with their title and degrees. It stops at the first word that is neither.
export function readName(value) {
  const words = clean(value).replace(/\(.*$/, "").split(" "), name = [];
  let plain = 0;
  for (const word of words) {
    const bareWord = word.replace(/[.,;]/g, "");
    if (/^dr$/i.test(bareWord) && !name.length || degrees.test(bareWord)) name.push(word);
    else if (plain < 5 && /^\p{Lu}[\p{L}'’-]*[.,]?$/u.test(word) && !name.some((each) => degrees.test(each.replace(/[.,;]/g, "")))) {
      name.push(word);
      plain++;
    } else if (plain && /^(?:de|la|del|van|von|der|den|di|da|bin|al|el)$/.test(word)) name.push(word);
    else break;
  }
  const found = name.join(" ").replace(/[,;]+$/, "");
  return plain >= 2 || (plain === 1 && /^dr/i.test(found)) ? found : "";
}
function readPlace(value) {
  const place = clean(value).replace(/[,;]+$/, "").slice(0, 100);
  return /\p{L}{3}/u.test(place) && !place.includes("[unclear]") && !/^\d/.test(place) && !/^(?:n\/?a|none|unknown|see below|same)$/i.test(place) ? place : "";
}

// A scanned value counts as hard to read when any of its first words was a guess.
const hardToRead = (value, words) => value.split(" ").slice(0, 4).some((part) => words.some(({ text, sure }) => text === part && sure < 75 && /[\p{L}\d]/u.test(text)));
// The label and value pairs on the page. A value sits beside its label, or under it as in a table.
function pairs(lines) {
  // Where it was read: the label's column and the value's, or the whole line when the columns are not known.
  const found = [], add = (title, value, line, from = line, cells = []) => {
    const label = meaning(title), area = cells.every((cell) => cell?.box) && cells.length ? spot(...cells.map((cell) => ({ page: line.page, box: cell.box }))) : spot(line, from);
    if (label && clean(value) && !nextLabel.test(clean(value))) found.push({ ...label, title: clean(title), value: clean(value), page: line.page, ...area, ...(from.scanned && { scanned: true, unsure: hardToRead(clean(value), from.words) }) });
  };
  lines.forEach((line, at) => {
    const titles = line.cells.map((cell) => alone.exec(cell.text)), header = titles.filter((title) => title && !/[:：]$/.test(title[0])).length > 1;
    line.cells.forEach((cell, i) => {
      if (titles[i]) {
        const label = titles[i][1], beside = line.cells[i + 1], colon = /[:：]$/.test(cell.text);
        if (!meaning(label)) return;
        if (beside && !titles[i + 1] && !header && !new RegExp(inline.source, "iu").test(beside.text)) return add(label, beside.text, line, line, [cell, beside]);
        const next = lines[at + 1], under = next?.page === line.page && line.y - next.y < line.size * 3.5 &&
          next.cells.find((each) => Math.abs(each.x - cell.x) < line.size * 1.5);
        // A label with a colon and something else beside it was simply left empty.
        if (under && !(colon && beside && !header && !titles[i + 1]) && !alone.test(under.text) && !new RegExp(inline.source, "iu").test(under.text)) add(label, under.text, line, next, [cell, under]);
        return;
      }
      const marks = [...cell.text.matchAll(inline)];
      marks.forEach((mark, k) => {
        if (changes.test(cell.text.slice(0, mark.index))) return;
        const rest = cell.text.slice(mark.index + mark[0].length, marks[k + 1]?.index);
        const after = !rest && k === marks.length - 1 && !titles[i + 1] ? line.cells[i + 1] : null;
        add(mark[1], rest || after?.text || "", line, line, after ? [cell, after] : [cell]);
      });
      const plain = !marks.some((mark) => !mark.index) && bare.exec(cell.text);
      if (plain) add(plain[1], cell.text.slice(plain[0].length, marks[0]?.index), line, line, [cell]);
    });
  });
  return found;
}
const sameText = (value) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const plainName = (value) => sameText(value).split(" ").filter((word) => word !== "dr" && word.length > 1 && !degrees.test(word)).sort().join(" ");
export function findDetails(lines, today) {
  const all = pairs(lines), days = (items) => [...new Set(items.map(({ value }) => readDate(value, today)).filter(Boolean))];
  const births = all.filter(({ field }) => field === "born"), born = days(births), clear = days(births.filter(({ unsure }) => !unsure));
  const read = { date: (value) => { const day = readDate(value, today); return born.includes(day) ? "" : day; }, who: readName, where: readPlace, specialty: (value) => readPlace(value).slice(0, 60) };
  const same = { date: (value) => value, who: plainName, where: sameText, specialty: sameText };
  const pick = (field) => {
    for (let group = 0; group < labels[field].length; group++) {
      const choices = new Map();
      for (const item of all) {
        if (item.field !== field || item.group !== group) continue;
        const value = read[field](item.value), key = value && same[field](value);
        if (key && (!choices.has(key) || (choices.get(key).unsure && !item.unsure))) choices.set(key, { value, page: item.page, ...(item.box && { box: item.box }), line: (item.title + ": " + item.value).slice(0, 140), ...(item.scanned && { scanned: true }), ...(item.unsure && { unsure: true }) });
      }
      if (choices.size) return [...choices.values()].slice(0, 5);
    }
    return [];
  };
  // Labels on the page come first. A printed visit's own header comes next, and the name across the top last.
  const header = visitHeader(lines, today), story = findStory(lines), first = (...lists) => lists.find((list) => list?.length) || [];
  // Every place the page names is a choice, the earliest first: a visit's place is near its start. The form matches them to places the patient already has.
  // The top of the page is only a guess, for when nothing else names a place.
  const seen = new Set(), named = [...pick("where"), ...(header.where || [])].map((choice, at) => ({ choice, at }))
    .sort((a, b) => (a.choice.page || 0) - (b.choice.page || 0) || a.at - b.at).map(({ choice }) => choice)
    .filter(({ value }) => !seen.has(value.toLowerCase()) && seen.add(value.toLowerCase()));
  const where = named.length ? named : letterhead(lines);
  return { date: first(pick("date"), header.date), who: first(pick("who"), noteAuthors(lines), header.who), where, specialty: first(pick("specialty"), specialtyIn(where[0])),
    ...story, mode: first(story.mode, header.mode), complaint: first(story.complaint, presentsFor(lines)), born: clear.length === 1 ? clear[0] : "" };
}
// Words printed on every page, such as a header or "2 of 3", belong to the paper, not the note.
function furniture(lines) {
  const key = (line) => lineText(line).replace(/\d+/g, "#").toLowerCase(), pages = new Map();
  for (const line of lines) (pages.get(key(line)) || pages.set(key(line), new Set()).get(key(line))).add(line.page);
  return (line) => pages.get(key(line)).size > 1;
}
// A printed visit starts "Office Visit - May 13, 2026", then "with Physician Ann Lee, MD at North Clinic". Epic's MyChart prints them this way.
const visitKinds = /\b(?:visit|encounter|appointment|consult(?:ation)?|tele-?health|tele-?medicine|video|surgery|procedure|admission|hospitali[sz]ation|follow[- ]?up|check[- ]?up|physical|exam|therapy|telephone)\b/i;
const roles = /^(?:(?:physician assistant|physician|nurse practitioner|registered nurse|nurse|physical therapist|occupational therapist|speech therapist|therapist|resident|fellow|attending|provider|doctor|surgeon|psychologist|counselor|dietitian|pharmacist|midwife|optometrist|audiologist|chiropractor|podiatrist|dentist)\s+)+/i;
const readPerson = (value) => readName(clean(value).replace(roles, ""));
function visitHeader(lines, today) {
  for (const [at, line] of lines.slice(0, 40).entries()) {
    const text = clean(lineText(line)), head = /^(.{3,60}?)\s+[-–—]\s+(.+)$/.exec(text), date = head && visitKinds.test(head[1]) && readDate(head[2], today);
    if (!date) continue;
    const here = { page: line.page, ...spot(line) }, below = { page: line.page, ...spot(lines[at + 1]) };
    const found = { date: [{ value: date, ...here, line: text }] }, next = lines[at + 1] && clean(lineText(lines[at + 1])), seen = next && /^with\s+(.+?)\s+at\s+(.+)$/i.exec(next);
    if (virtual.test(head[1]) || /\b(?:video|telehealth|telemedicine|telephone)\b/i.test(head[1])) found.mode = [{ value: "Virtual", ...here, line: text }];
    else if (/\b(?:office|clinic|in[- ]person|hospital|surgery|procedure|admission)\b/i.test(head[1])) found.mode = [{ value: "In person", ...here, line: text }];
    if (seen) {
      const who = readPerson(seen[1]), place = readPlace(seen[2]);
      if (who) found.who = [{ value: who, ...below, line: next }];
      if (place) found.where = [{ value: place, ...below, line: next }];
    }
    return found;
  }
  return {};
}
// "Progress Note by Physician Ann Lee, MD at 05/13/26 0810" names who wrote the note.
function noteAuthors(lines) {
  const found = new Map();
  for (const line of lines) {
    const text = clean(lineText(line)), by = /^[\p{L}&/ ]{0,40}?\b(?:note|consult|h&p|summary|report|letter)\s+by\s+(.+?)\s+(?:at|on)\s+\d/iu.exec(text), who = by && readPerson(by[1]);
    if (who && !found.has(plainName(who))) found.set(plainName(who), { value: who, page: line.page, ...spot(line), line: text.slice(0, 140), ...(line.scanned && { scanned: true }) });
  }
  return [...found.values()].slice(0, 5);
}
const specialtyNames = [[/orthop/i, "Orthopedics"], [/sports medicine/i, "Sports medicine"], [/cardio/i, "Cardiology"], [/dermat/i, "Dermatology"], [/neuro/i, "Neurology"], [/gastro|digestive/i, "Gastroenterology"],
  [/pediatric/i, "Pediatrics"], [/obstet|gyn|women/i, "Women's health"], [/family medicine|primary care|internal medicine/i, "Primary care"], [/urgent care/i, "Urgent care"], [/emergency/i, "Emergency"],
  [/physical therapy|rehab/i, "Physical therapy"], [/psychiat|behavioral health|mental health/i, "Mental health"], [/ophthalm|optom|\beye\b/i, "Eye care"], [/radiology|imaging/i, "Radiology"], [/oncolog|cancer/i, "Oncology"],
  [/endocrin/i, "Endocrinology"], [/rheumat/i, "Rheumatology"], [/pulmon/i, "Pulmonology"], [/urolog/i, "Urology"], [/otolaryng|\bent\b/i, "Ear, nose and throat"], [/allerg/i, "Allergy"]];
// A department named after its specialty, such as "Medical Center Orthopedics".
function specialtyIn(place) {
  const name = place && specialtyNames.find(([words]) => words.test(place.value))?.[1];
  return name ? [{ value: name, page: place.page, ...(place.box && { box: place.box }), line: place.line, ...(place.scanned && { scanned: true }) }] : [];
}
// With no heading for it, "presents for evaluation of ..." says why the patient went. It is a guess, so the form asks.
function presentsFor(lines) {
  const page = furniture(lines), prose = lines.filter((line) => !page(line)).map((line) => clean(lineText(line))).join(" ");
  const said = /\bpresents?\s+(?:today\s+)?(?:for|with)\s+([^.]{8,300})/i.exec(prose);
  const from = said && lines.find((line) => !page(line) && clean(lineText(line)).includes(said[0].split(" ").slice(0, 3).join(" ")));
  return said ? [{ value: said[1][0].toUpperCase() + said[1].slice(1), page: from?.page || 1, ...spot(from),
    line: said[0].slice(0, 140), guess: true, unsure: true }] : [];
}
// With no labelled place, the name printed across the top of the first page is a guess, so the form always asks about it.
const placeWords = /\b(?:hospital|clinic|medical|health|healthcare|center|centre|practice|associates|physicians|institute|imaging|radiology|laborator(?:y|ies)|orthop\w*|pediatrics|cardiology|dermatology|urgent care|family medicine|surgery|surgical|therapy|rehab\w*|specialists)\b/i;
function letterhead(lines) {
  for (const line of lines.filter(({ page }) => page === 1).slice(0, 5)) for (const { text } of line.cells) {
    const place = readPlace(text);
    if (place && placeWords.test(place) && !/[:：]/.test(text) && place.split(" ").length <= 8) return [{ value: place, page: 1, ...spot(line), line: place, guess: true, unsure: true, ...(line.scanned && { scanned: true }) }];
  }
  return [];
}

// The parts of a visit note in the patient's form: why they went, what was found and what was done. Each is a heading and the words under it.
const headings = {
  complaint: [["chief complaint", "cc", "presenting complaint", "reason for visit", "reason for today's visit", "reason for appointment", "reason for referral", "reason for consultation", "reason for exam", "visit reason", "indication", "indications"], ["reason"]],
  diagnosis: [["diagnosis", "diagnoses", "final diagnosis", "visit diagnosis", "visit diagnoses", "encounter diagnosis", "encounter diagnoses", "assessment", "clinical impression", "impression"], ["assessment and plan", "assessment & plan", "a/p"]],
  treatment: [["plan", "treatment", "treatment plan", "plan of care", "recommendation", "recommendations", "patient instructions", "instructions", "orders", "disposition"]],
};
const headingOf = new Map(Object.entries(headings).flatMap(([field, groups]) => groups.flatMap((names, group) => names.map((name) => [name, { field, group }]))));
const headingWords = [...headingOf.keys()].sort((a, b) => b.length - a.length).map((name) => name.replace(/[()/]/g, "\\$&").replace(/ /g, "\\s+")).join("|");
// A heading ends with a colon, or stands alone on its line as a heading does.
const headingStart = new RegExp("^(?:\\d+[.)]\\s*)?(" + headingWords + ")\\s*(?:[:：]\\s*|-\\s+|$)", "iu");
const lineText = (line) => line.cells.map(({ text }) => text).join(" ");
// A few words that end in a colon with nothing after them, such as "Comment:", are a label of their own even when it is not one the app reads.
const startsSomething = (text) => headingStart.test(text) || alone.test(text) || new RegExp("^(?:" + pattern + ")\\s*[:：]", "iu").test(text) || /^\p{L}[\p{L} /&'-]{0,30}[:：]$/u.test(clean(text));
const virtual = /\b(?:tele-?health|tele-?medicine|tele-?visit|video (?:visit|call|appointment)|virtual (?:visit|appointment|care)|telephone (?:visit|encounter)|phone visit|e-?visit)\b/i;
// The steps of a plan are its bullet points, which can run over pages. A problem's own title between them is left out.
const planEnds = /^(?:attestation|electronically signed|signed by|patient instructions|after visit summary|orders placed|medication changes|medications|follow-?up|return precautions|disclaimer)\b/i;
function planSteps(lines, at) {
  const page = furniture(lines), block = [];
  for (let next = at + 1; next < lines.length && block.length < 80; next++) {
    const text = clean(lineText(lines[next]));
    if (page(lines[next]) || !text) continue;
    if (planEnds.test(text)) break;
    block.push({ text, line: lines[next] });
  }
  const steps = [], from = [];
  let open = false;
  block.forEach(({ text, line }, i) => {
    // "- step", "• step", and "-step" written without a space are all bullets.
    const bullet = /^(?:[•·*]\s*|-\s*(?=\p{L}))(.+)$/u.exec(text);
    if (bullet) { steps.push(bullet[1]); from.push(line); open = true; return; }
    if (!open) return;
    // A line that ends no sentence, after one that did, and with no lowercase run-on after it, is the next problem's title.
    const title = /[.!?)]$/.test(block[i - 1].text) && !/[.!?:]$/.test(text) && !/^\p{Ll}/u.test(block[i + 1]?.text || "");
    if (title) open = false; else { steps[steps.length - 1] += " " + text; from.push(line); }
  });
  if (!steps.length) return null;
  return { value: steps.slice(0, 8).map((step) => "• " + step.replace(/\s+([.,;:])/g, "$1")).join("\n").slice(0, 2000), page: from[0].page, ...spot(...from), unsure: block.some(({ text, line }) => text.includes("[unclear]") || line.words?.some(({ sure }) => sure < 75)) };
}
export function findStory(lines) {
  const found = { complaint: [], diagnosis: [], treatment: [] };
  lines.forEach((line, at) => {
    const head = headingStart.exec(lineText(line));
    if (!head) return;
    const { field, group } = headingOf.get(clean(head[1]).toLowerCase().replace(/\s+/g, " ")), taken = [line];
    let words = lineText(line).slice(head[0].length);
    // The words run on until a blank space, a new page or the next heading or label.
    for (let next = at + 1, last = line; next < lines.length && taken.length < 8; next++) {
      const below = lines[next], text = lineText(below), gap = last.y - below.y, size = Math.max(last.size, below.size);
      if (below.page !== line.page || startsSomething(text) || gap > size * (clean(words) ? 2.2 : 3.6)) break;
      words += " " + text;
      taken.push(below);
      last = below;
    }
    let value = clean(words).replace(/^[-•·*]\s*/, "").slice(0, 2000);
    // A numbered list of diagnoses reads as one line, without "(primary)".
    if (field === "diagnosis") value = value.replace(/\s*\(primary\)/gi, "").split(/(?:^|\s)\d{1,2}[.)]\s+/).map((part) => part.trim()).filter(Boolean).join("; ");
    if (/^(?:assessment (?:and|&) plan|a\/p|plan|treatment plan|plan of care)$/i.test(clean(head[1]).replace(/\s+/g, " "))) {
      const steps = planSteps(lines, at);
      if (steps) found.treatment.push({ value: steps.value, group: 0, page: steps.page, ...(steps.box && { box: steps.box }), line: clean(head[1] + ": " + steps.value).slice(0, 140), ...(line.scanned && { scanned: true }), ...(line.scanned && steps.unsure && { unsure: true }) });
      // A plan read as its steps is the whole plan. Its first paragraph is not a second plan.
      if (steps && field === "treatment") return;
    }
    if (!/\p{L}{3}/u.test(value) || /^(?:n\/?a|none|see above|see below)$/i.test(value)) return;
    const unsure = line.scanned && (value.includes("[unclear]") || taken.some((each) => each.words?.some(({ text, sure }) => sure < 75 && /[\p{L}\d]/u.test(text))));
    found[field].push({ value, group, page: line.page, ...spot(...taken), line: clean(head[1] + ": " + value).slice(0, 140), ...(line.scanned && { scanned: true }), ...(unsure && { unsure: true }) });
  });
  const story = Object.fromEntries(Object.entries(found).map(([field, items]) => {
    const best = Math.min(...items.map(({ group }) => group)), kept = new Map();
    for (const { group, ...item } of items) if (group === best && !kept.has(item.value.toLowerCase())) kept.set(item.value.toLowerCase(), item);
    return [field, [...kept.values()].slice(0, 3)];
  }));
  const said = lines.find((line) => virtual.test(lineText(line)));
  return { ...story, mode: said ? [{ value: "Virtual", page: said.page, ...spot(said), line: clean(lineText(said)).slice(0, 140), ...(said.scanned && { scanned: true }) }] : [] };
}
