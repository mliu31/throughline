// One schema for every problem and every record. Records and the patient's answers are saved. Events and links are always
// worked out again from them by the fixed rules below, so the same records and answers give the same result every time.
//
// record   { id, nodes, source, place, arrived, type, title, date, test? }  what arrived, never changed
// event    { id, kind, title, start, end, precision, shown, dated, people, places, evidence, records, from?, helped?, back?, specialty? }
// evidence { id, record, rule, quote, wrote }                               one thing one record says
// problem  { id, title, date, resolvedOn?, found?, by?, visits?, records? }   found: not added by the patient. by: "record" (a hospital) or "Jeff" (a guess until the patient says yes)
// link     { event, problem, status, by, why }                              confirmed, suggested or refused
// answer   { kind, evidence, with?, when?, problem?, value? }                       a decision the patient made, kept with their records
// ask      { kind, evidence, with?, wrote?, like? }                         what the rules could not settle
// left     { record, why }                                                  every record that is on no event
import { createHash } from "node:crypto";
import { everyVisit, roles } from "../../shared/history.js";
import { specialtyByLetters, specialtyNamed } from "../../shared/specialty.js";
import { isVaccine, medicineName, onlyVisitKind, visitTitle } from "../../shared/words.js";
import { wordsIn } from "./suggest.mjs";
import { doctorKey } from "../records/links.mjs";
import { readDate, readName } from "../records/paper-details.mjs";
import { mistaken, namedProblems, slug, visitProblems } from "./problems.mjs";

export const kinds = ["injury", "visit", "explanation", "scan", "treatment", "note"];
export const answers = { same: null, different: null, date: null, about: ["yes", "no"], helped: ["yes", "little", "no"], back: ["yes", "no"], specialty: null };
// An answer with a value, which an empty one takes back. A specialty is in the patient's own words.
const valued = (kind) => !!answers[kind] || kind === "specialty";
const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const seasons = { winter: [1, 3], spring: [3, 5], summer: [6, 8], fall: [9, 11], autumn: [9, 11] };
const MONTH = "January|February|March|April|May|June|July|August|September|October|November|December";
const DAY = "\\d{1,2}/\\d{1,2}/\\d{2,4}", WHEN = `(?:${DAY}|(?:${MONTH}) (?:\\d{1,2}, )?\\d{4}|(?:Winter|Spring|Summer|Fall|Autumn) \\d{4}|\\d{4})`;
const INJURY = "concussion|sprain|strain|fracture|dislocation|laceration|contusion|whiplash|injury";
const therapist = /, ?(PT|DPT|OTR?|SLP|ATC?|DC|LMT)\b/, therapy = /\b(?:physical|occupational|speech|vestibular|massage) therapy\b|\brehab|chiropract|acupunct|athletic training/i;
const therapies = { PT: "Physical Therapy", DPT: "Physical Therapy", OT: "Occupational Therapy", OTR: "Occupational Therapy", SLP: "Speech Therapy", AT: "Athletic Training", ATC: "Athletic Training", DC: "Chiropractic", LMT: "Massage Therapy" };
const hurtBy = /\b(?:hit|struck|striking|fell|fall|falling|kicked|slipped|tripped|collided|twisted|rolled|jammed)\b/i;
const little = /^(?:a|an|the|of|on|in|at|and|or|to|for)$/i;

const flat = (text) => String(text || "").replace(/[\s•]+/g, " ").trim(), two = (n) => String(n).padStart(2, "0");
const digest = (...parts) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
const unique = (list) => [...new Set(list)], order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const capital = (text) => text.split(" ").map((word, i) => i && little.test(word) ? word : word.slice(0, 1).toUpperCase() + word.slice(1)).join(" ");
const words = (text) => flat(text).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word && !little.test(word));

// A date only as exact as it was written: a day, a month, a season or a year. One that has not come yet is not a date.
export function when(value, today) {
  const text = flat(value), day = readDate(text, today);
  if (day) return { start: day, end: day, precision: "day", shown: `${capital(months[+day.slice(5, 7) - 1])} ${+day.slice(8)}, ${day.slice(0, 4)}` };
  const part = /^(\d{4})-(\d{2})$/.exec(text), [, name, year] = part ? [, months[part[2] - 1], part[1]] : /^(?:([A-Za-z]+) )?(\d{4})$/.exec(text) || [];
  if (!year || year < "1900" || part && !name) return null;
  const season = seasons[name?.toLowerCase()], month = name && !season ? months.indexOf(name.slice(0, 3).toLowerCase()) + 1 : 0;
  if (name && !season && !month) return null;
  const [from, to] = season || (month ? [month, month] : [1, 12]), start = `${year}-${two(from)}-01`;
  if (start > today) return null;
  return { start, end: `${year}-${two(to)}-${two(lastDay(year, to))}`, precision: season ? "season" : month ? "month" : "year", shown: part ? `${capital(name)} ${year}` : capital(text) };
}
// "Spring 2025-Winter 2026" is one stretch of time. One still going on is as exact as its start.
function stretch(value, today) {
  const [first, last] = flat(value).split(/ ?[-–] ?(?=[A-Z\d])/), from = when(first, today), to = last && !/^pres/i.test(last) && when(last, today);
  return from && to && to.end > from.end ? { ...from, end: to.end, shown: `${from.shown} to ${to.shown}`, from: from.shown, to: to.shown } : from;
}
const undated = { start: "", end: "", precision: "none", shown: "" };

// Short forms and common misspellings of how something happened read as the plain words.
const spelled = [[/^mva$/i, "car accident"], [/\b(?:firsby|frisby|frisbe)\b/gi, "frisbee"], [/\b(?:her|his|their|my) /gi, ""], [/^(?:an?|the) /i, ""]];
const cause = (text) => capital(spelled.reduce((said, [wrong, right]) => said.replace(wrong, right), flat(text)));
// "ANN SMITH, PT" is spelled the way a person would.
const spellName = (name) => flat(name).split(/(, ?)/).map((part, i) => i || part !== part.toUpperCase() ? part : part.replace(/([A-Z])([A-Z'’-]+)/g, (_, a, b) => a + b.toLowerCase())).join("");
const bodyParts = ["head", "neck", "shoulder", "elbow", "wrist", "hand", "finger", "thumb", "back", "rib", "hip", "groin", "hamstring", "knee", "shin", "calf", "ankle", "foot", "toe"];
const partsIn = (text) => bodyParts.filter((part) => new RegExp(`\\b${part}s?\\b`, "i").test(text || ""));
// Other words for the same part of the body, so a scan of the pelvis can be offered to a hip problem.
const regions = { hip: "hips?|pelvi[sc]|sacroiliac|SI joint|groin", back: "back|lumbar|thoracic|spine|sacrum|sacral", neck: "neck|cervical spine", head: "head|brain|concussion|headaches?|migraines?|skull", shoulder: "shoulders?|clavicle|rotator cuff", hand: "hands?|fingers?|thumbs?", wrist: "wrists?", elbow: "elbows?", knee: "knees?|patella|meniscus", ankle: "ankles?", foot: "foot|feet|toes?|heel", chest: "chest|ribs?", eye: "eyes?|vision" };
const regionsIn = (text) => Object.keys(regions).filter((name) => new RegExp(`\\b(?:${regions[name]})\\b`, "i").test(text || ""));
const sideOf = (text) => [/\bleft\b/i, /\bright\b/i].map((side) => side.test(text || "")).join() === "true,false" ? "left" : /\bright\b/i.test(text || "") && !/\bleft\b/i.test(text || "") ? "right" : "";
// What a scan looked at and how, so a written report finds its own pictures.
const scanned = (title) => ({ how: /\bx-?ray|\bxr\b/i.test(title) ? "x-ray" : /\b(MRI|MRA|CT|PET|ultrasound|dexa)\b/i.exec(title)?.[1].toLowerCase() || "", of: bodyParts.concat("pelvis", "lumbar", "cervical", "thoracic", "chest", "abdomen", "brain", "sacrum").filter((part) => new RegExp(`\\b${part}\\b`, "i").test(title)) });
const sentences = (text) => (flat(text).replace(/\b(Dr|Mr|Ms|Mrs)\. /g, "$1.\u00a0").match(/(?:[^.!?]|\.(?=\u00a0))+(?:[.!?]+(?=\s|$)|$)/g) || []).map((said) => said.replace(/\u00a0/g, " ").trim());
// What a person would want to read of a record: the conclusion it was written for, never its labels, codes or bare dates.
const sections = ["Impressions?|Conclusions?", "Assessment(?: (?:and|&|/) Plan)?", "Reason for (?:Referral|Visit|Consult(?:ation)?)"], clerical = /\b\d{1,3}[- ]year[s]?[- ,].{0,20}?\bold\b|\b\d{1,3} ?y[./]?o\b|\bcomplexity\b|\bfunctional status\b|\bobjective deficits\b|\bplan of care\b|\bgoals?\b|\bskilled\b|\bthank you for\b|\bpatient ?\/ ?family\b/i;
const few = (text, most = 260) => { const said = sentences(text), useful = said.filter((one) => !clerical.test(one) && !/^[a-z]+ /.test(one)), out = []; for (const one of useful) { if (out.length && (out.join(" ") + " " + one).length > most) break; out.push(one); } return out.slice(0, 3).join(" "); };
export function concluded(text, only = sections) {
  for (const name of only) {
    const [, after] = new RegExp(`^[ \\t]*(?:${name})[ \\t]*(?::|$)\\s*(?:(?:${name})[ \\t]*:\\s*)?([\\s\\S]{0,1200})`, "im").exec(text || "") || [];
    // The next heading ends it: a blank line, a line in capitals, or a line that starts with a label.
    const own = (after || "").split(/(?<!:[ \t]*)\n(?=\s*\n|[ \t]*[A-Z][A-Z &/]{5,}:?[ \t]*(?:\n|$)|[ \t]*[A-Z][\w /&]{2,40}:(?: |$)|[ \t]*(?:Narrative|Findings|Technique|Comparison|History|Results?|Recommendations?|Goals?|Plan|Orders)[ \t]*$)/m)[0], said = few(own.replace(/^\s*(?:\d{1,2}[.)]|[-•])\s+/gm, ""));
    if (said.length > 15) return said;
  }
  // No heading for it, but a sentence that says what the visit came to.
  const [, seen] = only === sections && /^[ \t]*(?:Pt|Patient) was (?:seen|evaluated)\b[^.]*\.\s*([\s\S]*?)(?:\n\s*\n|$(?![\s\S]))/im.exec(text || "") || [];
  return few(seen || "");
}
// A note's own words without its markup: no heading marks, bullets or web addresses, and only its first lines.
export function noteWords(text, most = 240) {
  const lines = String(text || "").split("\n").map((line) => [/^\s*#/.test(line), flat(line.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/^\s*(?:(?:#+|[-*+]|\d{1,2}[.)])\s+)+/, "").replace(/\*\*|__|`/g, ""))]).filter(([, line]) => /[a-z]{2}/i.test(line) && !/:$/.test(line) && !new RegExp(`^${DAY}$`).test(line));
  const body = lines.some(([head]) => !head) ? lines.filter(([head]) => !head) : lines, out = [];
  while (body.length > 1 && body[0][1].split(" ").length < 3) body.shift();
  for (const [, line] of body) { if (out.length && (out.join(" ") + " " + line).length > most || out.length === 4) break; out.push(line); }
  while (out.length > 1 && !/\s/.test(out.at(-1))) out.pop();
  return out.join("\n");
}
// What a clinician only advised, explained or planned at a visit is not something the patient has tried.
// A line is something tried only when it names a treatment: a list of what to leave out always misses the next sentence.
const treats = /\b(?:inject\w*|shot|splint\w*|cast(?:ed|ing)?|brac(?:e|ed|ing)|boot|sling|tap(?:e|ed|ing)|manipulat\w*|adjust\w*|mobili[sz]\w*|aspirat\w*|drain\w*|sutur\w*|stitch\w*|reduc(?:ed|tion)|needling|acupuncture|massage|therapy|surgery|repair\w*|block|infusion|vaccin\w*|medication|prescri\w*|started on|given|administered|applied|removed)\b/i;
// What was put off or turned down was not done.
const putOff = /\b(?:defer\w*|declin\w*|held off|hold off|unlikely|instead of|rather than)\b/i;
// So is what the patient is told to do: a line that opens with the order itself.
const ordered = /^(?:strengthen|stretch|ice|rest|elevate|wear|limit|monitor|call|schedule|use|apply|take|keep|perform)\b/i;
const planned = /\b(?:recommend|advis|counsel|discuss|suggest|consider|explain|refer(?:red|ral)?\b|return(?:s|ing)? (?:for|to|in)|follow.?up|come back|understands?|questions or concerns|further evaluation|if (?:the|this|it|symptoms|needed)|not (?:feel|think|necessary|needed|indicated|recommended|required)|no (?:need|indication)|\b(?:will|would|should|shall|may|might|can|cannot|could)\b|\bplans? (?:to|for|is)\b|\b(?:continue|initiate|start|begin|try|avoid)\b)/i;
export const doneIn = (text) => flat(text).split(/(?<=[.;])\s+|\s*[•·]\s*/).map((one) => one.trim()).filter((one) => treats.test(one) && !planned.test(one) && !ordered.test(one) && !putOff.test(one)).join(" ");
export const notHeld = new Set(["planned", "cancelled", "entered-in-error"]); // a visit that did not happen
// Whether a problem the records name is the patient's own one, or a part of it: "Neck pain" belongs to "Right Shoulder and Neck".
export function covers(own, title, says = []) {
  const a = partsIn(own), b = partsIn(title), apart = (x, y) => x && y && x !== y, level = (text) => /\b(upper|low)(?:er)?\b/i.exec(text)?.[1].toLowerCase();
  return flat(own).toLowerCase() === title.toLowerCase() || b.length > 0 && b.every((part) => a.includes(part)) && !apart(level(own), level(title)) && !(says.length && says.every((said) => apart(sideOf(own), sideOf(said))));
}
const unsaid = new Set(["labeled-date", "past-list", "labeled-diagnosis", "order", "visit"]);

const gotHurt = /\b(?:hit|hurt|fell|rolled|twisted|jammed|injured|trauma|broke|tore)\b/i, SPAN = `${WHEN}(?: ?[-–] ?(?:${WHEN}|pres(?:ent)?))?`;
const handsOn = /\b(?:PT|OT|AT|physical therapist|occupational therapist|physio\w*|chiropractor|athletic trainer|personal trainer|massage therapist|acupuncturist|therapist)\b/i;
const handsOnName = { pt: "Physical Therapy", "physical therapist": "Physical Therapy", ot: "Occupational Therapy", "occupational therapist": "Occupational Therapy", at: "Athletic Training", "athletic trainer": "Athletic Training", "personal trainer": "Personal Training", chiropractor: "Chiropractic", "massage therapist": "Massage Therapy", acupuncturist: "Acupuncture" };
const SCAN = "MRI|MRA|CT|PET|X-?RAY|XR|ULTRASOUND|DEXA|MAMMOGRAM|BONE SCAN";
const scanTitle = (text) => capital(flat(text).replace(new RegExp(`\\b${DAY}\\b`, "g"), "").replace(/\b\d{5}\b/g, "").replace(/\. .*$/, "").replace(/[A-Z][A-Z-]+/g, (word) => /^(?:MRI|MRA|CT|PET|XR|DEXA|AP)$/.test(word) ? word : word.toLowerCase()).trim().replace(/[ .:]+$/, ""))
  .replace(/\bX-ray\b/gi, "X-Ray").replace(/\bW\/O\b/gi, "Without").replace(/\bWo\b/g, "Without");
const noun = (text) => new RegExp(`\\b(${INJURY})`, "i").exec(text || "")?.[1].toLowerCase() || "";

// What the words of one record say happened, and when. Each rule looks for a way records are written, never for one hospital or problem.
export function readWords(text, { mine = false, today }) {
  const found = [], one = flat(text), lines = String(text || "").split("\n").map((line) => line.trim()).filter(Boolean);
  const injury = (rule, wrote, how, about, quote, more = quote) => found.push({ kind: "injury", rule, wrote: flat(wrote), title: how ? cause(how) : "", about: about === "injury" ? "" : about, quote: flat(quote), more: flat(more) });
  if (mine) {
    // A history written as dated entries: "Fall 2018: Saw a doctor. Dx: ...", or a dated heading with the words under it.
    const entry = new RegExp(`^[\\W\\d]{0,12}?(${SPAN})\\W{0,4}:\\W{0,4}(\\S.*)`, "i"), hurtHead = new RegExp(`^[#*\\s]*[A-Za-z ]{0,20}\\b(?:${INJURY})s? \\((${WHEN})`, "i"), dayHead = new RegExp(`^#+ *(${SPAN})\\b`, "i");
    for (const [i, line] of lines.entries()) {
      if (new RegExp(`^[-*\\s]*${DAY}`).test(line)) continue;
      const head = hurtHead.exec(line) || dayHead.exec(line), [, wrote, said] = head || entry.exec(line) || [];
      if (!wrote) continue;
      let text = said || "";
      if (head) for (let j = i + 1; j < lines.length && !/^#/.test(lines[j]) && !entry.test(lines[j]) && (head.input.startsWith("#") || j === i + 1); j++) text += " " + lines[j];
      const says = sentences(text.replace(/\*\*/g, "")), hurt = says.find((s) => gotHurt.test(s) && partsIn(s).length) || hurtHead.test(line) && says.find((s) => hurtBy.test(s));
      if (hurt) injury("my-history", wrote, "", noun(hurt) === "injury" ? "" : noun(hurt), hurt, says.slice(0, says.indexOf(hurt) + 1).join(" "));
      for (const quote of says) {
        const [, whom] = /\b(?:saw|seeing|seen by) ((?:[^.,]|\bDr\.)+?)(?= for | who|, | but | to | at | on |(?<!\bDr)\.|$)/i.exec(quote) || [], job = whom && handsOn.exec(quote)?.[0].toLowerCase();
        const named = whom && /\b(?:Dr\.\s?)?[A-Z][a-z]+ [A-Z][a-z]+/.exec(whom), doctor = whom && /\b(?:doctor|dr|specialist|surgeon|physician|\w+ologist|nurse practitioner)\b/i.test(whom);
        if (job || doctor) found.push({ kind: job ? "treatment" : "visit", rule: "my-history", wrote, quote, person: named?.[0] || "", tell: job ? handsOnName[job] || (/physio/.test(job) ? "Physical Therapy" : "Therapy") : capital(whom.replace(/^(?:(?:an?|another|my|new) )+/i, "")) });
        const [, dx] = /\bDx: ([^.(]+)/i.exec(text.slice(text.indexOf(quote))) || [];
        if (dx && /Dx:/i.test(quote)) found.push({ kind: "explanation", rule: "my-history", wrote, title: capital(dx.trim()), quote });
      }
    }
    // The one doctor the note names is who it was with.
    const doctors = unique([...one.matchAll(/\b(?:Doctor|Dr\.?) ([A-Z][a-z]+(?: [A-Z]\.?)? [A-Z][a-z]+)/g)].map((m) => m[1])), doctor = doctors.length === 1 ? "Dr. " + doctors[0] : "";
    for (const [i, line] of lines.entries()) {
      const [, hurtOn, how] = new RegExp(`^[-*\\s]*(${DAY}):? (.*\\b(?:hit|hurt|fell|rolled|jammed|twisted|injured)\\b.*)`, "i").exec(line) || [];
      if (hurtOn) injury("my-words", hurtOn, "", noun(how), how);
      const [, seenOn] = new RegExp(`^(?:Appt:? )?(${DAY})$`, "i").exec(line) || [];
      if (seenOn && i < lines.length - 1) found.push({ kind: "visit", rule: "my-appointment", wrote: seenOn, quote: line, said: noteWords(lines.slice(i + 1, i + 1 + (lines.slice(i + 1).findIndex((next) => new RegExp(`^(?:Appt:? )?${DAY}$`, "i").test(next)) + 1 || 13) - 1).join("\n")), person: doctor });
    }
    return found;
  }
  for (const [quote, on] of one.matchAll(new RegExp(`Date of (?:Injury|Accident)(?: ?/ ?(?:Onset|Illness))?: ?(${DAY})`, "gi"))) injury("labeled-date", on, "", "", quote);
  for (const [quote, what, on, how] of one.matchAll(new RegExp(`\\b(${INJURY}) (?:sustained |suffered )?on (${DAY}) (?:secondary|due) to ([^.]{3,60})\\.`, "gi"))) injury("stated-cause", on, how, what.toLowerCase(), quote);
  for (const [quote, what, day, about, how, end] of one.matchAll(new RegExp(`\\b(${INJURY}) (?:Yes \\1 )?(?:(${DAY}) |(${WHEN}); )?([A-Za-z ]{3,30}); (?:unknown|~\\d+ day)(?: (${DAY}))? recovery`, "gi")))
    if (day || about || end) injury("past-list", day || about || end, how, what.toLowerCase(), quote);
  // Dates used as headings, under a heading about injuries. The sentence that says how it happened is the one quoted.
  const dated = new RegExp(`^${WHEN}:$`, "i"), over = /^[A-Z &]{8,}$/;
  const at = lines.findIndex((line, i) => /injur/i.test(line) && line.length < 80 && !/[.:;]$/.test(line) && dated.test(lines[i + 1] || ""));
  if (at >= 0) for (let i = at + 1; i < lines.length && !over.test(lines[i]); i++) if (dated.test(lines[i])) {
    let stop = i + 1; while (stop < lines.length && !dated.test(lines[stop]) && !over.test(lines[stop])) stop++;
    const says = (flat(lines.slice(i + 1, stop).join(" ")).match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) || []).map((said) => said.trim());
    if (says.length) injury("dated-heading", lines[i].slice(0, -1), "", noun(lines[at]), says.find((said) => hurtBy.test(said)) || says[0], says.slice(0, 4).join(" "));
  }
  // The visit a record was written at: its own heading ("Name at 4/10/2024 9:00 AM"), "You saw Name on ...", or a signed plan.
  const headed = [...String(text || "").matchAll(/^(.{4,50}?) at (\d{1,2}\/\d{1,2}\/\d{4})\s+\d{1,2}:\d\d [AP]M/gm)].filter((m) => !/signed|printed/i.test(m[1]));
  const saw = new RegExp(`You saw (.+?) on (?:\\w+day,? )((?:${MONTH}) \\d{1,2}, \\d{4})`).exec(one);
  const signed = /^(.{4,40}, (?:PT|OT|DPT|MD|DO|NP|PA|PhD))\s+Date: (\d{1,2}\/\d{1,2}\/\d{4})/m.exec(text || "");
  const [rule, who, on, quote] = headed.length ? ["note-heading", headed.at(-1)[1], headed[0][2], headed[0][0]] : saw ? ["you-saw", saw[1], saw[2], saw[0]] : signed ? ["signed-plan", signed[1], signed[2], signed[0]] : [];
  const signer = (after) => { const [, name] = new RegExp("^([A-Z][\\w.'’-]+(?: [A-Z][\\w.'’-]*){1,3}, (?:PT|DPT|OTR?|SLP|ATC?|DC|LMT|MD|DO|NP|PA(?:-C)?|PhD))\\b", "m").exec(after) || []; return name ? spellName(name) : ""; };
  if (!on || !readDate(on, today)) {
    // A report of pictures: what was looked at, then what was found. The day it was printed is not the day of the scan.
    const head = /^(?:impression|findings)\b/im.test(text) && lines.find((line) => (new RegExp(`^(?:${SCAN}) +[A-Z][A-Z/-]+\\b`).test(line) || new RegExp(`^(?:Exam(?:ination)?|Study|Procedure): *(?:${SCAN})\\b`, "i").test(line)) && !/TECHNIQUE/i.test(line));
    if (head) {
      const [, taken] = new RegExp(`\\b(?:Exam Start|Exam Date|Study Date|Date of (?:Exam|Study|Service)|Performed|Collected)(?: on)?:? +(${DAY})`, "i").exec(one) || new RegExp(`(${DAY})`).exec(head) || [];
      const [, printed] = taken ? [] : new RegExp(`(?:Printed (?:from .{2,30} )?on (${DAY}))`, "i").exec(one) || new RegExp(`\\b(${DAY}), \\d{1,2}:\\d\\d`).exec(one) || [];
      const [, by] = /(?:signed|read|interpreted|dictated) by:? +([^,\n]{4,60})/i.exec(text) || [];
      found.push({ kind: "scan", rule: "scan-report", wrote: taken || printed || "", dated: taken ? "happened" : "written", title: scanTitle(head.replace(/^(?:Exam(?:ination)?|Study|Procedure): */i, "")), person: readName(by || ""), quote: flat(head), said: concluded(text, sections.slice(0, 1)) });
      return found;
    }
    // Pages labeled with the day the patient was seen. One paper can hold several.
    const seen = [...String(text || "").matchAll(new RegExp(`\\b(?:Date Seen|Visit Date|Date of (?:Visit|Service|Encounter)|Encounter Date|Service Date|(?:Treatment|Therapy|Exercise|Session|Visit) (?:Diary|Log|Notes?|Record) for):? *(${DAY})`, "gi"))];
    const signers = seen.map((m, at) => signer(text.slice(m.index, seen[at + 1]?.index))), only = unique(signers.filter(Boolean)).length === 1 ? signers.find(Boolean) : "";
    for (const [at, m] of seen.entries()) {
      const name = signers[at];
      if (readDate(m[1], today)) found.push({ kind: /^(?:Treatment|Therapy|Exercise)/i.test(m[0]) || therapist.test(name || only) || therapy.test(one.slice(0, 400)) ? "treatment" : "visit", rule: "labeled-visit", wrote: m[1], person: name || only, quote: flat(m[0]), said: concluded(text.slice(m.index, seen[at + 1]?.index)) });
    }
    const [quote, name] = /^Diagnosis: *(?:[A-Z]\d\d[\w.]* +)?([A-Z][A-Za-z ,'-]{4,60}?)(?= {2,}|\n|$)/m.exec(text || "") || [], [, ordered] = new RegExp(`^Date: *(${DAY}|(?:${MONTH}) \\d{1,2}, \\d{4})`, "im").exec(text || "") || [], day = seen[0]?.[1] || ordered;
    if (name && day) found.push({ kind: "explanation", rule: "labeled-diagnosis", wrote: day, title: capital(flat(name)), quote: flat(quote) });
    return found;
  }
  found.push({ kind: therapist.test(who) ? "treatment" : "visit", rule, wrote: on, person: spellName(who), quote: flat(quote), said: concluded(text) || capital(/\bissues? (?:was|were) addressed: ([^.]{4,120})\./i.exec(one)?.[1].replace(/, (?:initial|subsequent) encounter$/i, "") || "") });
  // A medicine ordered at that visit, with the reason written beside it.
  const placed = /Orders Placed This Encounter (.+?) (?:No follow|Return|@)/i.exec(one), reason = placed && /1\. (.+?) (?:\d\. |Plan|Orders)/.exec(one.slice(Math.max(0, placed.index - 400)))?.[1];
  if (placed) found.push({ kind: "treatment", rule: "order", wrote: on, title: medicineName(placed[1].replace(/ \(.*?\)/, "").replace(/ oral tablet$/i, "")), reason: reason || "", person: spellName(who), quote: flat(placed[0].replace(/ (?:No follow|Return|@)$/, "")) });
  return found;
}

const injuryCode = /^(?:S\d|T0[0-7]|T1[0-4])/;
const codesOf = (raw) => (raw?.code?.coding || []).map(({ code }) => String(code || ""));
const startOf = (raw) => raw?.onsetDateTime || raw?.onsetPeriod?.start || "";
// "Sertraline 50 mg" and "Sertraline 100 mg" are one medicine.
const medicine = (title) => flat(title).toLowerCase().replace(/ \d[\d.,]* ?(?:mg|mcg|g|ml|units?|%)\b.*$/, "");
const left = {
  background: "Part of your chart, not something that happened on a day", test: "A result that is not tied to a visit", document: "A document that is not tied to a visit",
  request: "An order with no visit or result", condition: "A reason for a visit that was not shared", treatment: "No date on it", note: "No date on it",
};

// view: the workspace as the app shows it. db: the same workspace as saved. fileKey: the fingerprint of a saved file.
export function build(view, db, { today, fileKey = (n) => n.fileKey, suggestions = {}, problemId = slug }) {
  const nodes = view.nodes.filter((n) => n.kind !== "system" && n.kind !== "problem").sort((a, b) => order(a.id, b.id));
  const saved = new Map(db.nodes.map((n) => [n.id, n])), problems = view.nodes.filter((n) => n.kind === "problem").sort((a, b) => order(a.id, b.id));
  const placeOf = (id) => db.sources[id]?.name || "", isMine = (n) => n.source === "journal" || n.author === db.patient;

  // ---------- Records. The same file saved twice is one record, and so is a paper and the visit filled in from it.
  const records = new Map(), recordOf = new Map();
  const idOf = (n) => { const paper = n.paper && saved.get(n.paper), key = fileKey(paper || n); return key ? "file/" + key.slice(0, 24) : paper?.id || n.id; };
  for (const n of [...nodes].sort((a, b) => Number(!!a.paper) - Number(!!b.paper))) {
    const id = idOf(n), known = records.get(id);
    recordOf.set(n.id, id);
    if (known) known.nodes.push(n.id);
    else records.set(id, { id, nodes: [n.id], source: n.source, place: placeOf(n.source), arrived: n.raw || saved.get(n.id)?.raw ? "portal" : n.kind === "imaging" ? "scan" : n.source === "journal" ? "me" : "paper",
      type: n.resourceType || n.kind, title: n.title, date: n.date || "", ...(db.sources[n.source]?.sandbox ? { test: true } : {}) });
  }

  // What each record or visit was tied to by the patient.
  const tagged = new Map();
  for (const p of problems) for (const e of db.edges) if (e.label !== "images for" && (e.from === p.id || e.to === p.id)) { const other = e.from === p.id ? e.to : e.from; tagged.set(other, unique([...tagged.get(other) || [], p.id])); }
  const tiesOf = (n, at) => unique([...records.get(recordOf.get(n.id)).nodes, ...at].flatMap((id) => tagged.get(id) || []));

  // ---------- Claims: one thing one record says.
  const claims = new Map();
  const claim = (n, kind, rule, date, more) => {
    const record = recordOf.get(n.id), quote = more.quote || "";
    const id = digest(record, kind, rule, more.wrote ?? date?.start ?? "", more.title || more.person || "", quote);
    const same = claims.get(id);
    // Two copies of one line can tell different amounts. The fuller telling is the one to keep.
    if (same && (more.said || "").length > same.said.length) same.said = more.said;
    if (same) { same.visits = unique([...same.visits, ...more.visits || []]); same.nodes = unique([...same.nodes, n.id, ...more.nodes || []]); return same; }
    const item = { id, record, kind, rule, quote, said: more.said ?? (unsaid.has(rule) ? "" : quote), wrote: more.wrote ?? date?.start ?? "", date: date || undated, dated: more.dated || "happened", title: more.title || "", about: more.about || "", names: more.names || [],
      people: (more.people || (more.person ? [more.person] : [])).filter((name) => name && !roles.test(name.trim()) && name.trim().toLowerCase() !== placeOf(n.source).toLowerCase()), sourceId: n.source === "journal" ? more.sourceId || "" : n.source, place: more.place ?? placeOf(n.source),
      mine: isMine(n), nodes: unique([n.id, ...more.nodes || []]), key: more.key || "", reason: more.reason || "", called: more.called || "", vaccine: !!more.vaccine, more: more.more || quote, visits: more.visits || [], tell: more.tell || "", ties: tiesOf(n, more.visits || []) };
    claims.set(id, item);
    return item;
  };
  const day = (n) => when(n.when || n.date, today), visitOf = new Map(), happened = new Set();
  const visits = unique([...Object.keys(db.sources).sort(), "journal", ...view.nodes.filter((n) => n.kind === "visit").map((n) => n.source)]).flatMap((source) => everyVisit(view, source)).sort((a, b) => order(a.visit.id, b.visit.id));
  for (const { visit, records: own } of visits) for (const n of own) visitOf.set(n.id, unique([...visitOf.get(n.id) || [], visit.id]));
  for (const { visit, records: own, system, specialty, clinicians } of visits) {
    if (notHeld.has(visit.encounterStatus)) continue;
    const node = saved.get(visit.id) ? view.nodes.find((n) => n.id === visit.id) : own[0], paper = visit.paper && saved.get(visit.paper);
    if (!node) continue;
    const sourceId = paper?.source || (node.source === "journal" ? "" : node.source), place = system || placeOf(sourceId) || (node.source === "journal" ? visit.title : "");
    const isTherapy = clinicians.some((name) => therapist.test(name)) || therapy.test(specialty || "");
    const attached = own.filter((n) => !(["condition", "treatment", "imaging"].includes(n.kind) || n.reportType === "imaging")).map((n) => n.id);
    const shared = { place, sourceId, people: clinicians, visits: [visit.id], nodes: [...attached, ...own.filter((n) => n.visitReason).map((n) => n.id)], names: [...visit.reasons || [], ...visit.diagnoses || []], wrote: visit.date || "" };
    happened.add(visit.id);
    // What the patient saved about this visit: what was found, what was recommended, and what was done.
    const story = db.visitStories?.[visit.id] || {}, brief = (text) => flat(text).split(/(?<=[.;]) /)[0].replace(/[.;]$/, "").replace(/^(.{20,80}) .{10,}$/, "$1…");
    const told = [story.diagnosis, ...sentences(story.treatment).filter((one) => /\brecommend/i.test(one))].map((one) => flat(one).replace(/([^.!?])$/, "$1.")).filter(Boolean).join(" ");
    // A clinic's own name for a visit is often only a slot on its schedule. The name people see says what the visit was for.
    const called = node.source === "journal" || isTherapy ? "" : visitTitle({ title: visit.title, types: visit.visitTypes, reasons: [...visit.reasons || [], ...own.filter((n) => n.visitReason).map((n) => n.title)], found: visitProblems({ visit, records: own }, saved, story) });
    // A department is not a treatment. Therapy filed under another kind of care is named by the letters after the therapist's name, or by nothing.
    const letters = clinicians.map(specialtyByLetters).find(Boolean) || "", elsewhere = isTherapy && specialtyNamed(visit.title || "") && specialtyNamed(visit.title || "") !== letters;
    claim(node, isTherapy ? "treatment" : "visit", "visit", when(visit.date, today), { called, ...shared, ...(told && { said: told }), title: node.source === "journal" ? "" : elsewhere ? letters : visit.title, tell: specialty || "", key: node.source === "journal" ? "" : visit.id });
    if (story.diagnosis) claim(node, "explanation", "found-at-visit", when(visit.date, today), { ...shared, nodes: [], title: brief(story.diagnosis), quote: flat(story.diagnosis) });
    const done = doneIn(story.treatment);
    if (done) claim(node, "treatment", "done-at-visit", when(visit.date, today), { ...shared, nodes: [], title: brief(done), quote: done });
  }
  const picturesOf = new Map(), reportOf = new Map();
  for (const e of db.edges) if (e.label === "images for") { picturesOf.set(e.to, [...picturesOf.get(e.to) || [], e.from].sort()); reportOf.set(e.from, e.to); }
  for (const n of nodes) {
    const raw = saved.get(n.id)?.raw, at = visitOf.get(n.id) || [];
    if (n.kind === "condition" && !n.visitReason && !mistaken(saved.get(n.id)?.raw)) {
      const start = when(startOf(raw).slice(0, 10), today), hurt = codesOf(raw).some((code) => injuryCode.test(code)) || noun(n.title);
      claim(n, hurt ? "injury" : "explanation", "diagnosis", start || day(n), { title: n.title, about: hurt ? noun(n.title) : "", names: [n.title], dated: start ? "happened" : "written", visits: at });
    } else if (n.reportType === "imaging" || n.kind === "imaging" && !saved.has(reportOf.get(n.id)))
      claim(n, "scan", "scan", day(n), { title: n.title, person: n.kind === "imaging" ? "" : n.author, visits: at, nodes: picturesOf.get(n.id) || [], key: recordOf.get(n.id) });
    else if (n.kind === "treatment" && day(n)) claim(n, "treatment", n.resourceType === "MedicationRequest" ? "prescription" : "given", day(n),
      { title: n.title, called: medicineName(n.title, n.resourceType === "Immunization"), vaccine: n.resourceType === "Immunization" || isVaccine(n.title), person: n.author, visits: at, reason: (raw?.reasonCode || []).map((c) => c.text || c.coding?.[0]?.display).filter(Boolean).join("; ") });
    // The words of a paper, or of the patient's own note.
    const own = isMine(n), text = n.kind === "scan" ? saved.get(n.id).fullText?.text : n.kind === "note" ? n.text : n.kind === "document" ? wordsIn(saved.get(n.id)) : "", said = text ? readWords(text, { mine: own, today }) : [];
    const hasVisit = at.length || nodes.some((v) => v.paper === n.id);
    for (const { kind, wrote, ...more } of said) if (!(hasVisit && (kind === "visit" || more.rule !== "order" && kind === "treatment")))
      claim(n, kind, more.rule, more.rule === "my-history" ? stretch(wrote, today) : when(wrote, today), { ...more, wrote, visits: at, sourceId: n.source === "journal" ? "" : n.source });
    if (n.kind === "note" && n.title !== "Linked records" && !said.length && day(n))
      claim(n, "note", "my-note", day(n), { title: n.title, quote: flat(n.text), said: noteWords(n.text), visits: at });
  }

  // ---------- Events: the claims that are about the same thing.
  const given = [...db.answers || []].sort((a, b) => order(JSON.stringify(a), JSON.stringify(b))), answered = (kind, id) => given.find((a) => a.kind === kind && a.evidence === id);
  const sorted = [...claims.values()].sort((a, b) => order(a.date.start, b.date.start) || order(a.date.end, b.date.end) || order(a.id, b.id));
  // A record the patient linked to a visit that only a paper tells of. The visit is known by the line that names it.
  for (const [recordId, { visitId }] of Object.entries(db.visitPlacements || {})) if (visitId.startsWith("event:") && recordOf.has(recordId)) {
    const c = claims.get(visitId.slice(6));
    if (c) c.nodes = unique([...c.nodes, recordId]);
  }
  // Hospitals copy one line into many notes. An answer about it covers every copy.
  const line = (c) => JSON.stringify([c.place, c.wrote, c.title, c.about]), told = new Map(sorted.flatMap((c) => { const a = c.kind === "injury" && answered("date", c.id); return a ? [[line(c), a]] : []; }));
  for (const c of sorted) if (c.kind === "injury" && told.get(line(c))?.when) c.date = when(told.get(line(c)).when, today) || c.date;
  for (const c of sorted) if (c.kind === "scan") { const a = answered("date", c.id); if (a?.when) { c.date = when(a.when, today) || c.date; c.dated = "happened"; } }
  sorted.sort((a, b) => order(a.date.start, b.date.start) || order(a.date.end, b.date.end) || order(a.id, b.id));
  const groups = [], together = (kind, key, c) => { const known = groups.find((g) => g.kind === kind && g.key === key); if (known) known.claims.push(c); else groups.push({ kind, key, claims: [c] }); };
  // Two injuries can be one only when both records name the same kind, or the records are tied to the same problem. Two that name different
  // parts of the body never are.
  const alike = (a, b) => { const [x, y] = [a, b].map((list) => list.find((c) => c.about)?.about || ""), [p, q] = [a, b].map((list) => list.flatMap((c) => c.ties)), [s, u] = [a, b].map((list) => list.flatMap((c) => partsIn(c.quote)));
    if (s.length && u.length && !s.some((part) => u.includes(part))) return false;
    return x && y ? x === y : p.some((id) => q.includes(id)) || !p.length && !q.length && spot(a[0]) === spot(b[0]); };
  const aboutOf = (g) => g.claims.find((c) => c.about)?.about || "", spot = (c) => c.sourceId || c.place.toLowerCase();
  const sameDay = (a, b) => a.date.start === b.date.start && a.date.end === b.date.end;
  // A visit a health system sent stands on its own. A paper about the same day and place joins it, by its clinician when there are
  // several. Papers alone about one day at one place are one visit, whoever signed them.
  const loose = (c) => c.date.start !== c.date.end;
  for (const c of sorted.filter((c) => c.kind === "visit" && loose(c))) together("visit", (doctorKey(c.people[0]) || c.tell.toLowerCase() || c.id) + "|" + c.date.start + "|" + c.date.end, c);
  for (const c of sorted.filter((c) => c.kind === "visit" && !loose(c)).sort((a, b) => Number(!a.key) - Number(!b.key) || Number(!a.place) - Number(!b.place))) {
    if (c.key) { together("visit", c.key, c); continue; }
    const here = c.date.start ? groups.filter((g) => g.kind === "visit" && sameDay(g.claims[0], c) && (!c.place || spot(g.claims[0]) === spot(c))) : [], who = doctorKey(c.people[0]), sent = here.filter((g) => g.claims[0].key), places = new Set(here.map((g) => spot(g.claims[0])));
    const match = sent.find((g) => who && g.claims.some((x) => x.people.some((name) => doctorKey(name) === who))) || here.find((g) => !g.claims[0].key && places.size === 1) || (sent.length === 1 && (!who || !sent[0].claims.some((x) => x.people.length)) ? sent[0] : null);
    if (match) match.claims.push(c); else groups.push({ kind: "visit", key: digest("visit", c.date.start, spot(c), c.date.start ? "" : c.id), claims: [c] });
  }
  for (const c of sorted.filter((c) => c.kind === "scan")) together("scan", c.key || c.record, c);
  // A written report joins the pictures it is about: the same kind of scan, of the same part, on the same day.
  for (const g of groups.filter((g) => g.kind === "scan" && g.claims.every((c) => c.rule === "scan-report"))) {
    const [c] = g.claims, about = scanned(c.title), own = groups.filter((x) => x !== g && x.kind === "scan" && x.claims.some((p) => { const it = scanned(p.title); return p.rule === "scan" && p.date.start && sameDay(p, c) && it.how === about.how && it.of.some((part) => about.of.includes(part)); }));
    if (own.length === 1) { own[0].claims.push(...g.claims); groups.splice(groups.indexOf(g), 1); }
  }
  for (const c of sorted.filter((c) => c.kind === "note")) together("note", c.id, c);
  for (const c of sorted.filter((c) => c.kind === "explanation")) together("explanation", c.title.toLowerCase() + "|" + spot(c), c);
  // One medicine is one treatment, and so is one therapist in one year.
  const dayOf = (c) => c.date.start && c.rule === "labeled-visit" && !c.people.length && groups.filter((g) => g.kind === "treatment" && g.claims.some((x) => x.people.length && !["prescription", "given"].includes(x.rule) && sameDay(x, c) && spot(x) === spot(c)));
  for (const c of sorted.filter((c) => c.kind === "treatment").sort((a, b) => Number(!a.people.length) - Number(!b.people.length))) if (dayOf(c)?.length === 1) dayOf(c)[0].claims.push(c); else together("treatment", c.title && !["visit", "note-heading", "you-saw", "signed-plan", "labeled-visit", "my-history"].includes(c.rule)
    ? (c.rule === "given" || c.rule === "done-at-visit" ? (c.rule === "given" ? c.title.toLowerCase() : c.record) + "|" + c.date.start : medicine(c.title)) + "|" + spot(c) : (doctorKey(c.people[0]) || c.tell.toLowerCase()) + "|" + (loose(c) && !c.people.length ? c.date.start + c.date.end : c.date.start.slice(0, 4)) + "|" + spot(c), c);
  // The same injury in two records: the same date, or a vaguer date that holds only one exact one. Two kinds of injury never join.
  const hurts = [];
  for (const c of sorted.filter((c) => c.kind === "injury")) {
    const same = !c.date.start ? hurts.find((g) => !g.claims[0].date.start && line(g.claims[0]) === line(c)) : c.dated === "happened" && hurts.find((g) => sameDay(g.claims[0], c) && g.claims[0].dated === "happened" && alike(g.claims, [c]));
    if (same) same.claims.push(c); else hurts.push({ kind: "injury", claims: [c] });
  }
  const parted = (a, b) => given.some((x) => x.kind === "different" && (a.claims.some((c) => c.id === x.evidence) && b.claims.some((c) => c.id === x.with) || b.claims.some((c) => c.id === x.evidence) && a.claims.some((c) => c.id === x.with)));
  for (const g of [...hurts]) {
    const { start, end } = g.claims[0].date, inside = start && start !== end ? hurts.filter((x) => x !== g && x.claims[0].date.start && x.claims[0].date.start >= start && x.claims[0].date.end <= end && alike(x.claims, g.claims)) : [];
    if (inside.length === 1 && !parted(g, inside[0])) { inside[0].claims.push(...g.claims); hurts.splice(hurts.indexOf(g), 1); }
  }
  groups.push(...hurts);
  // The patient said these are one. The more exact date is the one shown.
  const length = (g) => g.claims[0].date.start ? Date.parse(g.claims[0].date.end) - Date.parse(g.claims[0].date.start) : Infinity;
  for (const { evidence, with: other } of given.filter((a) => a.kind === "same")) {
    const [a, b] = [evidence, other].map((id) => groups.find((g) => g.claims.some((c) => c.id === id)));
    if (!a || !b || a === b || a.kind !== b.kind) continue;
    const [exact, vague] = length(a) < length(b) || length(a) === length(b) && a.claims[0].id < b.claims[0].id ? [a, b] : [b, a];
    exact.claims.push(...vague.claims); groups.splice(groups.indexOf(vague), 1);
  }
  const injuries = groups.filter((g) => g.kind === "injury");
  // An injury with no short name takes one that another record uses, when its own words have it.
  const causes = unique(injuries.flatMap((g) => g.claims.filter((c) => c.rule !== "diagnosis").map((c) => c.title)).filter(Boolean)).sort();
  const named = (g) => g.claims.find((c) => c.title && c.rule !== "diagnosis")?.title || causes.find((name) => g.claims.map((c) => c.more).join(" ").toLowerCase().includes(name.toLowerCase())) ||
    g.claims.find((c) => c.title)?.title || capital(aboutOf(g) || `${unique(g.claims.flatMap((c) => partsIn(c.quote)))[0] || ""} injury`.trim());
  // One person is spelled one way everywhere: with the letters after their name when a record has them, and without a middle initial.
  const keyOf = (name) => doctorKey(name) || name.toLowerCase(), spelling = new Map([...Map.groupBy(unique(sorted.flatMap((c) => c.people)), keyOf)]
    .map(([key, names]) => [key, names.sort((a, b) => Number(!/,/.test(a)) - Number(!/,/.test(b)) || a.length - b.length || order(a, b))[0]]));
  const people = (list) => unique(list.flatMap((c) => c.people).map((name) => spelling.get(keyOf(name)))).sort(order);
  const events = groups.map((g) => {
    const list = g.kind === "injury" ? g.claims : g.claims.sort((a, b) => order(a.date.start, b.date.start) || Number(a.dated !== "happened") - Number(b.dated !== "happened") || order(a.id, b.id)), [first] = list, course = g.kind === "treatment" && list.length > 1;
    const own = unique(list.flatMap((c) => c.nodes)), last = list.reduce((end, c) => c.date.end > end.end ? c.date : end, first.date), from = list.find((c) => c.date.start)?.date || first.date, date = g.kind === "injury" ? first.date : from;
    const span = course && last.end !== date.end, tell = (kind) => list.map((c) => answered(kind, c.id)?.value).find(Boolean);
    const event = {
      kind: g.kind, title: g.kind === "injury" ? named(g) : (["visit", "treatment"].includes(g.kind) ? list.findLast((c) => c.called)?.called : "") || list.findLast((c) => c.title && (g.kind !== "treatment" || !onlyVisitKind(c.title)))?.title || (g.kind === "visit" ? first.tell && loose(first) ? first.tell : "" : g.kind === "treatment" ? capital((specialtyNamed(first.tell) && !therapy.test(first.tell) ? "" : first.tell) || therapies[list.flatMap((c) => c.people).map((name) => therapist.exec(name)?.[1]).find(Boolean)] || "therapy") : ""), // a department is never the name of a treatment
      start: date.start, end: span ? last.end : date.end, precision: date.precision, shown: span ? `${date.from || date.shown} to ${last.to || last.shown}` : date.shown, dated: first.dated,
      ...(g.kind === "injury" ? { about: aboutOf(g) } : {}), people: g.kind === "injury" || g.kind === "note" ? [] : people(list), places: unique(list.map((c) => c.mine && !c.place ? "My Notes" : c.place).filter(Boolean)).sort(order),
      evidence: list.map(({ id, record, rule, quote, said, wrote }) => ({ id, record, rule, quote, said, wrote })).sort((a, b) => order(a.record, b.record) || order(a.id, b.id)),
      records: unique(own.map((id) => recordOf.get(id)).filter(Boolean)).sort(order), ...(tell("helped") ? { helped: tell("helped") } : {}), ...(tell("back") ? { back: tell("back") } : {}), ...(tell("specialty") ? { specialty: tell("specialty") } : {}),
      ...(records.get(first.record)?.test ? { test: true } : {}),
      ...(g.kind === "treatment" && list.every((c) => c.vaccine) ? { vaccine: true } : {}),
      // The saved visits this stands for. None, when only a paper tells of it.
      visits: unique(list.flatMap((c) => c.rule === "visit" ? c.visits : [])).sort(order),
    };
    event.id = digest(g.kind, event.evidence.map(({ id }) => id).sort()[0]);
    return Object.assign(event, { own, claims: list });
  }).sort((a, b) => order(a.start || "9999", b.start || "9999") || kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || order(a.id, b.id));

  // What a visit led to: an explanation, a scan or a treatment from the same visit, or from the same entry of one record.
  for (const e of events) if (["explanation", "scan", "treatment"].includes(e.kind)) {
    const at = new Set(e.claims.flatMap((c) => c.visits)), from = events.filter((v) => v !== e && (v.kind === "visit" || v.kind === "treatment" && e.kind === "explanation") && v.claims.some((x) => ["visit", "my-history", "note-heading", "you-saw", "signed-plan", "labeled-visit", "my-appointment"].includes(x.rule) &&
      (x.visits.some((id) => at.has(id)) || x.wrote && e.claims.some((c) => c.record === x.record && c.wrote === x.wrote && !c.visits.length)))).map((v) => v.id);
    // A treatment explains something only when no visit did.
    const visits = from.filter((id) => events.find((v) => v.id === id).kind === "visit"), led = visits.length ? visits : from;
    if (led.length) e.from = led;
  }

  // ---------- Problems the records name. One the patient already has, or that is a part of theirs, adds to theirs instead.
  const inRecords = namedProblems({ visits: visits.filter(({ visit }) => !notHeld.has(visit.encounterStatus)), nodes, saved, stories: db.visitStories, suggestions, refused: db.notProblems }), theirs = new Map(), visitDate = new Map(visits.map(({ visit }) => [visit.id, visit.date || ""]));
  const found = inRecords.filter((item) => { const own = problems.filter((p) => covers(p.title, item.title, [...item.says])); for (const p of own) theirs.set(p.id, unique([...theirs.get(p.id) || [], ...item.hospital])); return !own.length; })
    .map((item) => ({ ...item, id: problemId(item.title), date: [...item.dates, ...[...item.visits].map((id) => visitDate.get(id))].filter(Boolean).sort()[0] || "" })).sort((a, b) => order(a.title, b.title));

  // ---------- Links: which problem an event is about, who says so, and whether the patient agreed.
  const links = [];
  for (const event of events) for (const p of problems) {
    const at = unique(event.claims.flatMap((c) => c.visits)), about = event.about || "", title = words(p.title), calls = (other) => words(other.title).some((word) => word.startsWith(about)), same = (name) => words(name).join(" ") === title.join(" ");
    const names = event.claims.flatMap((c) => c.names), reasons = event.claims.map((c) => c.reason).filter(Boolean), says = (text) => title.every((word) => words(text).includes(word));
    const direct = event.claims.some((c) => !["found-at-visit", "done-at-visit"].includes(c.rule) && [c.nodes[0], ...records.get(c.record)?.nodes || []].some((id) => tagged.get(id)?.includes(p.id)));
    const through = at.filter((id) => tagged.get(id)?.includes(p.id)), hurtParts = event.kind === "injury" ? unique(event.claims.flatMap((c) => partsIn(c.quote))) : [], ownParts = partsIn(p.title), elsewhere = !about && hurtParts.length && !hurtParts.some((part) => ownParts.includes(part) || !ownParts.length && part === "head"),
      unlike = about && !calls(p) && noun(p.title) || elsewhere || event.claims.every((c) => c.rule === "labeled-diagnosis"), other = about && !calls(p) && problems.some(calls) || reasons.length && !reasons.some(says);
    const refused = at.some((id) => db.notProblems?.[id]?.some((name) => name.toLowerCase() === p.title.toLowerCase()));
    const add = (status, by, why) => links.push({ event: event.id, problem: p.id, status, by, why });
    const told = event.claims.map((c) => given.find((a) => a.kind === "about" && a.evidence === c.id && a.problem === p.id)).find(Boolean);
    const free = !event.test && ["scan", "injury", "explanation"].includes(event.kind) && event.claims.every((c) => !c.ties.length), named = free ? regionsIn([event.title, ...event.claims.map((c) => c.quote)].join(" ")) : [];
    if (told) add(told.value === "yes" ? "confirmed" : "refused", "me", told.value === "yes" ? "I said yes" : "I said no");
    else if (direct && !other) add(unlike ? "suggested" : "confirmed", unlike ? "record" : "me", unlike ? "In a record about it" : "I linked it");
    else if (refused) add("refused", "me", "I said no");
    else if (names.some(same)) add("confirmed", "record", "The record names it");
    else if (about && calls(p)) add("confirmed", "record", "The record names it");
    else if (reasons.some(says)) add("confirmed", "record", "Ordered for it");
    else if (through.length && !other) {
      // A visit about one problem speaks for what was done there. One about several does not, and an explanation always waits for the patient.
      const only = through.some((id) => tagged.get(id).length === 1), own = event.claims.some((c) => c.rule === "found-at-visit" || c.rule === "done-at-visit" || c.rule === "visit");
      add(only && (own || event.kind !== "explanation") || own && event.claims.some((c) => c.rule === "visit") ? "confirmed" : "suggested", own ? "me" : "record", "From a visit about it");
    } else if (event.kind !== "explanation" && at.some((id) => theirs.get(p.id)?.includes(id))) add("suggested", "record", "The hospital named it there");
    else if (!event.test && at.some((id) => suggestions[id]?.some((s) => same(s.title)))) add("suggested", "Jeff", "Its words are about it");
    else if (named.some((part) => regionsIn(p.title).includes(part)) && !(sideOf(event.title) && sideOf(p.title) && sideOf(event.title) !== sideOf(p.title))) add("suggested", "record", "The same part of the body");
  }

  // What happened to do with a found problem. A diagnosis, medicine or scan that says what it was for belongs only there.
  const purpose = (e) => new Set(e.claims.flatMap((c) => c.nodes).flatMap((id) => inRecords.filter((p) => p.own.has(id)).map((p) => p.title)));
  for (const event of events) {
    const why = purpose(event), at = event.claims.flatMap((c) => c.visits);
    for (const p of found) {
      const here = at.some((id) => p.visits.has(id)), named = event.title.toLowerCase() === p.title.toLowerCase();
      if (event.kind === "visit" ? here : event.kind === "explanation" || event.kind === "injury" ? why.has(p.title) && !named : why.size ? why.has(p.title) : here)
        links.push({ event: event.id, problem: p.id, status: "suggested", ...(why.has(p.title) && event.kind !== "visit" ? { by: "record", why: "The record names it" } : at.some((id) => p.hospital.has(id)) ? { by: "record", why: "The hospital named it there" } : { by: "Jeff", why: "Its words are about it" }) });
    }
  }

  // ---------- What only the patient can settle. Each is asked once, and the answer is used from then on.
  const asks = [], listed = (g) => new Set(g.claims.map((c) => c.record));
  for (const g of injuries) if (!g.claims[0].date.start && g.claims[0].wrote && !told.has(line(g.claims[0]))) {
    const [c] = g.claims;
    const like = events.find((e) => e.kind === "injury" && e.start && c.title && (e.title + " " + e.claims.map((x) => x.more).join(" ")).toLowerCase().includes(c.title.toLowerCase()));
    asks.push({ kind: "date", evidence: c.id, place: c.place, wrote: c.wrote, title: c.title, ...(like ? { like: like.id, shown: like.shown } : {}) });
  }
  for (const e of events) if (e.kind === "scan" && e.claims.every((c) => c.rule === "scan-report" && c.dated === "written" && !answered("date", c.id)))
    asks.push({ kind: "date", evidence: e.claims[0].id, place: e.claims[0].place, wrote: e.claims[0].wrote, title: e.title });
  const claimsOf = (e) => e.claims, hurtEvents = events.filter((e) => e.kind === "injury" && e.start && e.dated === "happened");
  hurtEvents.forEach((a, i) => {
    const b = hurtEvents[i + 1]; if (!b || (Date.parse(b.start) - Date.parse(a.start)) / 864e5 >= 60 || !alike(claimsOf(a), claimsOf(b))) return;
    // One record that lists both dates has already said they are two.
    if ([...listed(a)].some((id) => listed(b).has(id)) || parted(a, b)) return;
    asks.push({ kind: "same", evidence: a.evidence[0].id, with: b.evidence[0].id, places: [a.places, b.places], shown: [a.shown, b.shown] });
  });

  // The patient's note of seeing someone, and the one record from about then that could be the same person.
  const near = (a, b) => Date.parse(a.start) - 31 * 864e5 <= Date.parse(b.end) && Date.parse(b.start) - 31 * 864e5 <= Date.parse(a.end);
  for (const a of events) if (["visit", "treatment"].includes(a.kind) && !a.people.length && a.start !== a.end && a.claims.every((c) => c.rule === "my-history")) {
    const could = events.filter((b) => b !== a && b.kind === a.kind && b.start && b.people.length && near(a, b) && (a.kind === "visit" || a.title === b.title) && a.claims.some((c) => c.ties.some((id) => b.claims.some((x) => x.ties.includes(id)))));
    if (could.length === 1 && !parted(a, could[0])) asks.push({ kind: "same", evidence: a.evidence[0].id, with: could[0].evidence[0].id, places: [a.places, could[0].places], shown: [a.shown, could[0].shown] });
  }

  // ---------- Every record is on an event, or on this list with the reason.
  const used = new Set(events.flatMap((e) => e.records)), off = [...records.values()].filter((r) => !used.has(r.id)).map((r) => {
    const n = view.nodes.find((x) => x.id === r.nodes[0]), paper = r.nodes.map((id) => saved.get(id)).find((x) => x?.kind === "scan");
    const why = paper ? !paper.fullText ? "Not read yet" : !paper.fullText.text ? "No words in it" : "No visit, injury or scan found" : n.resourceType === "Appointment" ? "An appointment, not a visit that happened"
      : n.kind === "visit" ? happened.has(n.id) ? "No date on it" : "A visit that did not happen" : left[n.kind] || "Nothing dated in it";
    return { record: r.id, why };
  });
  const clean = ({ own, claims, ...event }) => event;
  // Each problem's own chart, so every screen shows the same one.
  const charts = Object.fromEntries(problems.map((p) => {
    const status = new Map(links.filter((l) => l.problem === p.id).map((l) => [l.event, l.status])), ids = (want) => events.filter((e) => status.get(e.id) === want).map((e) => e.id);
    const said = new Set(events.filter((e) => status.get(e.id) === "confirmed").flatMap((e) => e.evidence.map(({ id }) => id)));
    return [p.id, { events: ids("confirmed"), suggested: ids("suggested"), asks: asks.filter((a) => said.has(a.evidence) || said.has(a.with)), left: off.filter((l) => records.get(l.record).nodes.some((id) => tagged.get(id)?.includes(p.id))) }];
  }));
  // A visit about several problems does not say which of them each medicine or scan was for.
  const about = new Map(); // visit: the problems it was about
  for (const p of found) for (const id of p.visits) about.set(id, [...about.get(id) || [], p.id]);
  for (const { visit } of visits) for (const id of tagged.get(visit.id) || []) about.set(visit.id, [...about.get(visit.id) || [], id]);
  const several = (e, p) => ["treatment", "scan"].includes(e.kind) && !purpose(e).has(p.title) && !e.claims.some((c) => c.visits.some((id) => about.get(id)?.join() === p.id));
  for (const p of found) {
    const own = events.filter((e) => links.some((l) => l.problem === p.id && l.event === e.id)), ids = (list) => list.map((e) => e.id);
    charts[p.id] = { events: ids(own.filter((e) => !several(e, p))), suggested: ids(own.filter((e) => several(e, p))), asks: [], left: [] };
  }
  return { charts, records: [...records.values()].sort((a, b) => order(a.id, b.id)), events: events.map(clean), problems: problems.map(({ id, title, date, resolvedOn }) => ({ id, title, date, ...(resolvedOn ? { resolvedOn } : {}) })).concat(found.map(({ id, title, date, visits: at, hospital, records: from }) => ({ id, title, date, found: true, by: hospital.size || from.length ? "record" : "Jeff", visits: [...at].sort(order), records: unique(from.map((x) => recordOf.get(x))).sort(order) }))), links, asks, left: off.sort((a, b) => order(a.record, b.record)) };
}

// One problem's chart, with its events in full.
export function chartOf(built, problem) {
  const { events, suggested, ...rest } = built.charts[problem], full = (ids) => built.events.filter(({ id }) => ids.includes(id));
  return { events: full(events), suggested: full(suggested), ...rest };
}

// An answer is kept by what the record says, not by which event it landed in, so new records never lose it.
export function answer(db, built, { kind, evidence, with: other, when: date, problem, value }, today) {
  if (!Object.hasOwn(answers, kind)) throw Error("Choose an answer.");
  const known = new Set(built.events.flatMap((e) => e.evidence.map(({ id }) => id)));
  const pair = kind === "same" || kind === "different";
  if (!known.has(evidence) || pair && (!known.has(other) || other === evidence)) throw Error("Record not found.");
  if (kind === "date" && date && !when(date, today)) throw Error("Choose a date that has passed.");
  if (answers[kind] && value && !answers[kind].includes(value)) throw Error("Choose an answer.");
  if (kind === "specialty" && value && (typeof value !== "string" || !value.trim() || value.trim().length > 60)) throw Error("Choose a specialty.");
  if (kind === "specialty" && value) value = value.trim().replace(/\s+/g, " ");
  if (kind === "about" && !built.problems.some(({ id }) => id === problem)) throw Error("Choose a problem.");
  const both = [evidence, other].sort().join(), touches = (a) => pair ? ["same", "different"].includes(a.kind) && [a.evidence, a.with].sort().join() === both : a.kind === kind && a.evidence === evidence && a.problem === (kind === "about" ? problem : undefined);
  // Two papers can be about one visit, so an earlier answer about it is replaced whichever paper it was kept by.
  const event = built.events.find((e) => e.evidence.some(({ id }) => id === evidence)), siblings = new Set(valued(kind) ? event.evidence.map(({ id }) => id) : []);
  db.answers = (db.answers || []).filter((a) => !touches(a) && !(a.kind === kind && siblings.has(a.evidence) && (kind !== "about" || a.problem === problem)));
  if (valued(kind) && !value) return null;
  const saved = { kind, evidence, ...(pair ? { with: other } : kind === "date" ? { when: flat(date) } : { ...(kind === "about" && { problem }), value }) };
  db.answers.push(saved);
  return saved;
}
