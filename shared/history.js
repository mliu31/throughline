import { incomplete, resultOf, searched, settled } from "./coverage.js";
import { refusal } from "./words.js";

export function resolvedAt(n, year) {
  return n.resolvedOn ? (!year || Number(n.resolvedOn.slice(0, 4)) <= year) : Boolean(n.resolved && !year);
}

// Walk out from a visit through its evidence. Stop at shared systems and conditions.
export function visitBranch(db, visit) {
  const ids = new Set([visit]);
  const medications = new Set();
  for (const e of db.edges) {
    if (e.from !== visit && e.to !== visit) continue;
    const other = db.nodes.find(n => n.id === (e.from === visit ? e.to : e.from));
    if (!other || other.kind === "problem" || other.kind === "visit") continue;
    ids.add(other.id);
    ids.add(e.evidence);
    if (other.kind === "treatment") medications.add(other.id);
  }
  for (const e of db.edges) {
    if (medications.has(e.from) && e.label === "prescribed for") {
      ids.add(e.to);
      ids.add(e.evidence);
    }
    if (medications.has(e.to) && e.label === "I noticed this after") {
      ids.add(e.from);
      ids.add(e.evidence);
    }
  }
  return ids;
}
export function neighborhood(db, id) {
  const selected = db.nodes.find(n => n.id === id);
  const ids = new Set([id]);
  function include(e) {
    [e.from, e.to, e.evidence].forEach(k => ids.add(k));
  }
  for (const e of db.edges) if (e.from === id || e.to === id) include(e);
  if (selected?.kind === "visit") for (const k of visitBranch(db, id)) ids.add(k);
  if (selected?.kind === "problem") {
    for (const note of db.nodes.filter(n => ids.has(n.id) && n.kind === "note")) {
      for (const e of db.edges) {
        if (e.from !== note.id && e.to !== note.id) continue;
        const other = db.nodes.find(n => n.id === (e.from === note.id ? e.to : e.from));
        if (other && ["visit", "test", "scan", "imaging", "document", "treatment"].includes(other.kind)) include(e);
      }
    }
    const visits = db.nodes.filter(n => ids.has(n.id) && n.kind === "visit");
    for (const v of visits) for (const k of visitBranch(db, v.id)) ids.add(k);
    // A patient can link further records to any of these entries. Follow
    // those explicit paths, but stop at other problems and shared body areas.
    const byId = new Map(db.nodes.map(n => [n.id, n]));
    for (const k of ids) {
      if (k !== id && ["problem", "system"].includes(byId.get(k)?.kind)) continue;
      for (const e of db.edges) {
        if (e.from === k && e.enteredBy && byId.get(e.to)?.kind !== "problem") include(e);
      }
    }
  }
  return ids;
}
export function related(db, id) {
  const ids = neighborhood(db, id);
  return db.nodes.filter(n => ids.has(n.id) && n.source).sort((a, b) =>
    (b.date || "").localeCompare(a.date || "")
  );
}

function visitTime(visit) {
  const time = Date.parse(visit.encounterStart || visit.date);
  return Number.isFinite(time) ? time : -Infinity;
}

const unseen = new Set(["planned", "cancelled", "entered-in-error"]);
// Health systems in the order the person was last at them, the latest first: by the last visit that happened or, where a place sent
// no visits, the last date on anything from it. That is the order people remember the places they have been in.
// What is still to come, and a visit that never happened, do not count.
// `also` gives what else came from a place: where nothing above has a date, the last of those does.
/** @param {any[]} histories @param {string} [today] @param {(history: any) => any[]} [also] */
export function recordSourceOrder(histories, today = "9999", also = () => []) {
  return histories.map(history => ({ history, latest: lastSeen(history, today, also).at }))
    .sort((a, b) => b.latest - a.latest || a.history.source.name.localeCompare(b.history.source.name))
    .map(({ history }) => history);
}
// The record that says when the person was last at a place, and its time.
function lastSeen(history, today, also) {
  // A date known only to its year comes after a day in that year.
  const time = record => unseen.has(record.encounterStatus) || (record.encounterStart || record.date || "").slice(0, 10) > today ? -Infinity : visitTime(record) - (knownDate(record).length < 10 ? 1 : 0);
  const last = records => records.reduce((top, record) => { const at = time(record); return at > top.at ? { at, record } : top; }, { at: -Infinity, record: null });
  const own = last([...history.visits.flatMap(({ visit, records = [] }) => [visit, ...records]), ...(history.referenced || []).flatMap(({ records }) => records), ...(history.unlinked || [])]);
  return own.record ? own : last(also(history));
}
// The year the person was last at a place, by the same record the order goes by. Nothing where no record has a date.
/** @param {any} history @param {string} [today] @param {(history: any) => any[]} [also] */
export function lastSeenYear(history, today = "9999", also = () => []) {
  const { record } = lastSeen(history, today, also);
  return record ? (record.encounterStart || record.date || "").slice(0, 4) : "";
}

// As much of a record's date as is known: a paper that says only "2018" is from that year, not from its January.
// `when` holds the words of a date that is not a day ("2018", "March 2022", "Spring 2019").
const monthSaid = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
export const knownDate = record => !record.date ? "" : record.date.slice(0, !record.when ? 10 : monthSaid.test(record.when) ? 7 : 4);
// The dates of the first and last record, each as exact as it is known. Anything still to come, or a visit that never happened, does not count.
// When one end is only a year and the other is inside it, the year is all there is to say.
export function recordSpan(records, today) {
  const dates = records.filter(record => !unseen.has(record.encounterStatus) && record.date && record.date.slice(0, 10) <= today).map(knownDate).sort();
  if (!dates.length) return null;
  const first = dates[0], last = dates.at(-1), year = first.slice(0, 4);
  return year === last.slice(0, 4) && (first.length === 4 || last.length === 4) ? [year, year] : [first, last];
}

export const roles = /^(physician|doctor|provider|practitioner|nurse|np|pa|nurse practitioner|physician assistant|attending|historical|clinical record|unknown)$/i;
const named = people => [...new Set(people || [])].filter(name => name && !roles.test(name.trim()));
// A visit the source only mentions has no date of its own. Its records say when it was used, which is not always one day.
function datedByRecords(visit, records) {
  if (!visit.referenceOnly) return visit;
  const dates = records.filter(n => n.date && !n.placedByPatient && !n.viaRequest && !n.viaNote).map(n => n.date).sort();
  return dates.length ? { ...visit, date: dates.at(-1), recordsFrom: dates[0] } : visit;
}
// The dates a Timeline filter stands for: a year, the last 12 months, or the two days the patient chose. Either day can be
// left open, and they can come in either order. A year still being typed ("0020") is no date yet.
export function dateRange({ dates, from, to }, today) {
  if (/^\d{4}$/.test(dates)) return [dates + "-01-01", dates + "-12-31"];
  if (dates === "recent") return [Number(today.slice(0, 4)) - 1 + today.slice(4), today];
  if (dates !== "choose") return null;
  const [first, last] = [from, to].map(day => /^(19|2\d)\d\d-\d\d-\d\d$/.test(day) ? day : "");
  return !first && !last ? null : first && last && first > last ? [last, first] : [first, last];
}
// A date the source gave only as a year or a month counts for all of it. Something with no date is in no range.
export function inDates(range, start, end = start) {
  if (!range) return true;
  if (!start && !end) return false;
  const [from, to] = range;
  return (!to || (start || end).slice(0, 10) <= to) && (!from || (end || start).slice(0, 10) + "0000-12-31".slice((end || start).slice(0, 10).length) >= from);
}
export function visitEntries(entries) {
  return entries.map(item => {
    const entry = { ...item, visit: datedByRecords(item.visit, item.records) };
    const { visit, records, source } = entry;
    const settings = [...new Set(records.map(record => record.practiceSetting).filter(Boolean))];
    const specialty = visit.specialty || (settings.length === 1 ? settings[0] : "");
    return { ...entry, system: visit.organization || source.name, specialty, clinicians: named(visit.clinicians) };
  }).sort((a, b) => visitTime(b.visit) - visitTime(a.visit));
}
const sameName = (a, b) => (a || "").trim().toLowerCase() === (b || "").trim().toLowerCase();
// A patient's problem brings everything linked to it. A hospital diagnosis brings the records that name it.
export function problemRecords(db, { id, title }) {
  return new Set([
    ...(id ? related(db, id).map(n => n.id) : []),
    // A visit the source only mentions has no record of its own, but can be tagged.
    ...(id ? db.edges.filter(e => e.from === id && e.label === "discussed at").map(e => e.to) : []),
    ...db.nodes.filter(n => n.kind === "condition" && sameName(n.title, title) ||
      n.kind === "visit" && [...n.reasons || [], ...n.diagnoses || []].some(name => sameName(name, title))).map(n => n.id),
  ]);
}
export function visitGroups(visits, by) {
  const groups = new Map();
  for (const entry of visits) {
    const label = (by === "specialty" ? entry.specialty || entry.visit.department : entry.clinicians[0]) || "";
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(entry);
  }
  return [...groups].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b));
}
const fileTypes = { visit: "Encounter", document: "DocumentReference", condition: "Condition", treatment: "MedicationRequest", request: "ServiceRequest", scan: "Scan", imaging: "ImagingStudy" };
// What a patient looks for, in that order. The source's own record types mix unlike things: a blood pressure, a gene and a
// smoking history are all an Observation. A bare type is the place for any search not named here.
const fileGroups = [
  ["Visits and notes", ["Encounter", "Referenced visits", "Appointment", "Condition · reason-for-visit", "Condition · encounter-diagnosis",
    "DocumentReference · clinical-note", "DocumentReference", "DocumentReference · correspondence", "DocumentReference · document-information"]],
  ["Test results", ["DiagnosticReport · LAB", "Observation · laboratory", "DocumentReference · type=11502-2", "DiagnosticReport · LP7839-6",
    "DiagnosticReport", "Observation", "Referenced results", "Observation · genomics", "Observation · vital-signs"]],
  ["Scans and heart tests", ["DiagnosticReport · RAD", "DocumentReference · imaging-result", "Observation · imaging", "DiagnosticReport · LP29708-2"]],
  ["Health problems", ["Condition · problem-list-item", "Condition", "Condition · health-concern", "Condition · infection", "Condition · genomics", "Condition · medical-history"]],
  ["Medicines, allergies and vaccines", ["MedicationRequest", "MedicationDispense", "AllergyIntolerance", "Immunization"]],
  ["Treatment and care", ["Procedure", "Device", "ServiceRequest", "Referenced orders and referrals", "CarePlan", "CarePlan · 38717003", "CarePlan · 736271009",
    "CarePlan · 734163000", "Goal", "CareTeam"]],
  ["About you", ["FamilyMemberHistory", "Observation · social-history", "Observation · functional-mental-status", "Observation · obstetrics-gynecology",
    "Observation · survey", "QuestionnaireResponse"]],
  ["From other hospitals", ["DocumentReference · external-clinical-note", "DiagnosticReport · external-diagnosticreport", "Observation · external-results",
    "Condition · external-problem-list-item", "Condition · external-encounter-diagnosis", "Observation · external-vital-signs"]],
];
const filePlaces = new Map(fileGroups.flatMap(([group, names], i) => names.map((name, j) => [name, { group, rank: i * 100 + j }])));
const filePlace = ({ name, type }) => filePlaces.get(name) || filePlaces.get(type) || { group: "Other", rank: 9999 };
const lookupTypes = { "Referenced visits": "Encounter", "Referenced results": "Observation", "Referenced orders and referrals": "ServiceRequest" };
// The source refused this login by name. The app's own registration is not the cause.
export const keptFromPatient = reason => /\(code (4118|59205|59220)\)|authenticated user is not authorized/i.test(reason || "");
const typeOf = file => file.resourceType || (file.kind === "test" ? file.reportType ? "DiagnosticReport" : "Observation" : fileTypes[file.kind]) || "Other";
// A file added by hand sits in the same row as the portal's own. Its tag says how it got here, so the row does not have to.
function rowFor(file, calls) {
  if (file.kind === "imaging" || file.reportType === "imaging") return ["DiagnosticReport · RAD", "DiagnosticReport"];
  if (file.kind === "scan") return [calls.has("DocumentReference") ? "DocumentReference" : "DocumentReference · clinical-note", "DocumentReference"];
  return [typeOf(file), typeOf(file)];
}
// What each call to a source returned, and what its own records say is missing.
export function receivedFiles(db, source) {
  // A record shows in one place: the hospital it was moved to, or its own source.
  const files = db.nodes.filter(n => n.source === source && !n.parent).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const { coverage = {}, refusals = {} } = db.sources?.[source] || {};
  const ids = new Set(db.nodes.map(n => n.id)), partial = new Map(), missing = new Map(), calls = new Map();
  const call = (name, type, result = null) => {
    if (!calls.has(name)) calls.set(name, { name, type, result, reason: refusals[name] || "", files: [], missing: [] });
    return calls.get(name);
  };
  for (const [name, result] of Object.entries(coverage)) call(name, lookupTypes[name] || name.split(" · ")[0], resultOf(result));
  const resultSearch = resultOf(coverage["Referenced results"]);
  const unlinked = incomplete(resultSearch) ? resultSearch : "The report links to it, but it was not in the import";
  const measured = new Set(files.filter(n => n.kind === "test" && !n.reportType && n.text !== n.title).map(n => (n.title || "").trim().toLowerCase()));
  const lack = (lookup, id, display) => {
    if (ids.has(id)) return;
    const item = missing.get(id) || { lookup, id, display: "", mentions: 0, reason: refusals[id] || "" };
    missing.set(id, { ...item, display: item.display || display || "", mentions: item.mentions + 1 });
  };
  // One document can come as several files under the same number. A failed copy is no gap when another one opened.
  const openedDocuments = new Set(files.filter(n => n.attachments?.some(a => a.available)).flatMap(n => n.documentNumbers || []));
  for (const file of files) {
    const type = typeOf(file), byHand = ["scan", "imaging"].includes(file.kind);
    const returnedBy = (file.searches || []).filter(name => calls.has(name));
    if (byHand) call(...rowFor(file, calls)).files.push(file);
    else for (const name of returnedBy.length ? returnedBy : [type]) call(name, type).files.push(file);
    // A refused file is no gap when the report's linked result brought the same words.
    const arrived = new Set((file.resultReferences || []).filter(({ id }) => ids.has(id)).map(({ display }) => display));
    const unread = (file.attachments || []).filter(a => !a.available && !(a.title && arrived.has(a.title)) &&
      !file.documentNumbers?.some(number => openedDocuments.has(number)));
    // A file the source says it does not have is marked absent: nothing was lost in the import.
    const gaps = unread.map(a => ({ title: a.title || "Attachment", reason: a.reason || "Not received", ...(a.absent ? { absent: true } : {}) }));
    // The reverse holds too: a missing result is no gap when its words came as a file.
    const opened = new Set((file.attachments || []).filter(a => a.available).map(a => a.title));
    for (const { id, display } of file.resultReferences || []) {
      if (!ids.has(id) && !opened.has(display) && !gaps.some(gap => gap.title === display)) gaps.push({ title: display || "A result", reason: refusals[id] || unlinked });
    }
    const answered = file.resultReferences ? file.resultReferences.length : measured.has((file.title || "").trim().toLowerCase());
    if (gaps.length) partial.set(file.id, gaps);
    else if (type === "DiagnosticReport" && file.text === file.title && !file.attachments?.length && !answered) partial.set(file.id, []);
    for (const { id, display } of file.encounterReferences || []) lack("Referenced visits", id, display);
    for (const id of file.requestReferences || []) lack("Referenced orders and referrals", id, file.requestNames?.[id]);
  }
  // A record moved here from another source sits with the rest of its kind.
  const moved = db.nodes.filter(n => n.parent === source);
  for (const file of moved) {
    const row = call(...rowFor(file, calls));
    row.files.push(file);
    row.files.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }
  const unshared = [];
  for (const { lookup, ...item } of [...missing.values()].sort((a, b) => b.mentions - a.mentions)) {
    if (keptFromPatient(item.reason)) unshared.push({ ...item, type: lookupTypes[lookup] });
    else call(lookup, lookupTypes[lookup]).missing.push(item);
  }
  for (const item of calls.values()) {
    if (!incomplete(item.result)) continue;
    if (!(item.name in lookupTypes)) {
      if (!keptFromPatient(item.reason)) continue;
      unshared.push({ type: item.type, search: item.name, mentions: 0, reason: item.reason });
    } else {
      const refused = Object.entries(refusals).filter(([id, reason]) => id.includes("/" + item.type + "/") && keptFromPatient(reason));
      const { got, of = got } = item.result;
      if (!refused.length || of - got > refused.length) continue;
      if (item.type === "Observation") unshared.push({ type: item.type, count: refused.length, mentions: 0, reason: refused[0][1] });
    }
    // Nothing else went wrong with this call.
    item.result = settled(item.result);
  }
  const all = [...calls.values()].map(item => ({ ...item, group: filePlace(item).group })).sort((a, b) => filePlace(a).rank - filePlace(b).rank);
  return {
    total: files.length + moved.length,
    partial,
    unshared,
    calls: all.filter(({ files, missing, result }) => files.length || missing.length || incomplete(result)),
  };
}

// What an import could not bring: how many the source keeps from patients, and how many are missing for any other reason.
// A search that failed gives no number of records: `uncounted` is how many searches that is, and `why` each reason they
// stopped for, in the patient's words, once. A search that read every page but left out records that named no patient
// finished.
export function importGaps(db, source) {
  const { unshared, calls } = receivedFiles(db, source), failed = calls.filter(({ result }) => incomplete(result));
  const stopped = (call) => call.result.reasons.filter((reason) => reason.code !== "no-patient");
  const unfinished = failed.filter((call) => !call.missing.length && stopped(call).length);
  return { refused: unshared.reduce((sum, { count = 1 }) => sum + count, 0), missing: failed.reduce((sum, call) => sum + call.missing.length, 0), uncounted: unfinished.length,
    why: unfinished.length ? refusal(searched(0, unfinished.flatMap(stopped))) : "" };
}

export function canPlaceRecord(record) {
  return Boolean(record?.source && !["visit", "problem", "system"].includes(record.kind));
}

const vitalSigns = [
  ["Blood pressure", /^(bp|blood pressure( panel.*| systolic.*)?)$/i],
  ["Pulse", /^(pulse( rate)?|heart rate)$/i],
  ["Oxygen", /^(spo2|oxygen saturation.*)$/i],
  ["Breathing", /^(respirations?|respiratory rate)$/i],
  ["Temperature", /^(body )?temp(erature)?$/i],
  ["Weight", /^(body )?weight$/i],
  ["Height", /^(body )?height$/i],
  ["BMI", /^(bmi|body mass index.*)$/i],
];
// The value comes first. Anything after it is a note, such as who took the reading.
function splitReading(text) {
  const pressure = text.match(/systolic[^·]*?(\d+(?:\.\d+)?)[^·]*·[^·]*diastolic[^·]*?(\d+(?:\.\d+)?)/i);
  const parts = text.split(" · ");
  if (pressure) return { value: pressure[1] + "/" + pressure[2], noted: parts.length > 2 };
  const value = parts[0].replace(/ ?mm\[Hg\]/g, " mmHg").replace(/ Cel$/, " °C").replace(/ \[degF\]$/, " °F")
    .replace(/ \[lb_av\]$/, " lb").replace(/ \[in_i\]$/, " in").replace(/ (%|\/min)$/, "$1");
  return { value, noted: parts.length > 1 };
}
// Sort one visit's records by what a patient looks for first. Nothing is dropped from the full list.
export function visitHighlights(records) {
  const name = record => (record.title || "").trim().toLowerCase();
  const vital = record => record.kind === "test" && !record.reportType && record.text !== record.title &&
    vitalSigns.find(([, pattern]) => pattern.test((record.title || "").trim()))?.[0];
  const readings = new Map(vitalSigns.map(([label]) => [label, { label, values: new Set(), dates: new Set(), noted: false }]));
  for (const record of records) {
    const reading = readings.get(vital(record));
    if (!reading) continue;
    const { value, noted } = splitReading(record.text);
    reading.values.add(value);
    reading.noted ||= noted;
    if (record.date) reading.dates.add(record.date);
  }
  const measured = new Set(records.filter(record => record.kind === "test" && !record.reportType && record.text !== record.title).map(name));
  // A lab report with nothing written in it adds nothing beside the value it reports.
  const empty = record => record.reportType && record.text === record.title && !record.attachments?.length && measured.has(name(record));
  // A report shows its own linked results, so they are not listed again beside it.
  const shown = new Set(records.filter(record => record.reportType && !empty(record) &&
    (record.reportType === "imaging" || !record.attachments?.some(a => a.available))).flatMap(record => (record.resultReferences || []).map(({ id }) => id)));
  const results = records.filter(record => ["test", "scan", "imaging"].includes(record.kind) && !vital(record) && !empty(record) && !shown.has(record.id))
    .sort((a, b) => Number(!a.reportType) - Number(!b.reportType));
  const answered = new Set(records.filter(record => !["document", "request"].includes(record.kind))
    .flatMap(record => record.requestReferences || []));
  const seen = new Set(results.map(name));
  // Portals often send an order twice. Once its result is here, the result stands in for it.
  const orders = records.filter(record => record.kind === "request").filter(record => {
    const repeat = answered.has(record.id) || seen.has(name(record));
    seen.add(name(record));
    return !repeat;
  });
  const named = new Set();
  const conditions = records.filter(record => record.kind === "condition" && record.title !== "Condition" &&
    !named.has(name(record)) && named.add(name(record)));
  return {
    notes: records.filter(record => ["document", "note"].includes(record.kind)),
    results,
    plans: [...records.filter(record => record.kind === "treatment"), ...orders],
    readings: [...readings.values()].filter(({ values }) => values.size)
      .map(({ label, values, dates, noted }) => ({ label, values: [...values], dates: [...dates], noted })),
    complaints: conditions.filter(record => record.visitReason),
    diagnoses: conditions.filter(record => !record.visitReason),
  };
}
const noteHeadings = [
  ["both", /^(assessment *(\/|&|and) *plan|a *[\/&] *p)$/i],
  ["complaint", /^((chief|primary|presenting|main) complaint|reason for (visit|consultation|referral))$/i],
  ["diagnosis", /^((clinical )?(assessment|impression)|((final|visit|primary) )?diagnos[ie]s)$/i],
  ["treatment", /^(plan|(treatment|care) plan|plan of care|treatment|recommendations?)$/i],
  // These only end the section before them. Anything unfamiliar stays in, so a plan is never cut short.
  ["", /^(subjective|objective|hpi|history of present illness|review of systems|ros|physical exam(ination)?|vitals?( signs)?|allergies|(\w+ ){0,2}history)$/i],
];
// Quote the parts of a note its author labelled. Never guess at a diagnosis or plan from the rest.
export function noteSections(text) {
  const sections = {};
  let current = "";
  for (const line of text.split(/\r?\n/).map(value => value.replace(/\s+/g, " ").trim()).filter(Boolean)) {
    const [, label, rest] = line.match(/^([^:]{1,40}):(?:\s+(.*))?$/) || [null, line, ""];
    const heading = noteHeadings.find(([, pattern]) => pattern.test(label.trim()));
    if (heading) current = heading[0];
    const words = heading ? rest : line;
    if (current && words) sections[current] = [sections[current], words].filter(Boolean).join("\n");
  }
  const blank = /^(none|n\/?a|not (on file|recorded|documented)|no [\w ]+ on file|there are no diagnoses linked to this encounter)\.?$/i;
  return Object.fromEntries(Object.entries(sections).filter(([, words]) => !blank.test(words)));
}

export function sourceVisits(db, source) {
  const records = db.nodes.filter(n => n.source === source).sort((a, b) =>
    (b.date || "").localeCompare(a.date || "")
  );
  const byId = new Map(records.map(n => [n.id, n]));
  const visits = new Map(records.filter(n => n.kind === "visit").sort((a, b) => visitTime(b) - visitTime(a))
    .map(n => [n.id, new Map()]));
  const referenced = new Map();
  const linked = new Set();
  const encountersByRecord = new Map();
  const placements = new Map(Object.entries(db.visitPlacements || {}));
  function group(record, id, display = "", relationship) {
    if (!relationship) {
      if (!encountersByRecord.has(record.id)) encountersByRecord.set(record.id, new Set());
      encountersByRecord.get(record.id).add(id);
    }
    if (placements.has(record.id) && !relationship?.placedByPatient) return;
    const children = visits.get(id) || referenced.get(id)?.records || new Map();
    if (!visits.has(id)) {
      const encounter = referenced.get(id);
      referenced.set(id, { display: encounter?.display || display, records: children });
    }
    if (!relationship || !children.has(record.id)) children.set(record.id, relationship ? { ...record, ...relationship } : record);
    linked.add(record.id);
  }
  for (const { from, to, label } of db.edges) {
    if (label !== "recorded at" && label !== "measured at") continue;
    const visitId = visits.has(to) ? to : from;
    const children = visits.get(visitId);
    const record = byId.get(visitId === to ? from : to);
    if (!children || !record || record.kind === "visit") continue;
    group(record, visitId);
  }
  for (const record of records) {
    if (record.kind === "visit") continue;
    for (const { id, display } of record.encounterReferences || []) {
      group(record, id, display);
    }
  }
  for (const [id, placement] of placements) {
    if (placement.source !== source) continue;
    const record = byId.get(id) || db.nodes.find(n => n.id === id);
    if (canPlaceRecord(record)) group(record, placement.visitId, placement.display, { placedByPatient: true });
  }
  const mentionedRequests = new Map();
  for (const note of records.filter(record => record.kind === "document")) {
    for (const id of note.requestReferences || []) {
      const request = byId.get(id);
      if (request?.resourceType !== "ServiceRequest") continue;
      if (!mentionedRequests.has(id)) mentionedRequests.set(id, new Set());
      for (const visitId of encountersByRecord.get(note.id) || []) {
        group(request, visitId, "", { viaNote: note.title });
        mentionedRequests.get(id).add(visitId);
      }
    }
  }
  for (const record of records) {
    if (record.kind === "document" || record.kind === "request") continue;
    for (const id of record.requestReferences || []) {
      const request = byId.get(id);
      if (request?.resourceType !== "ServiceRequest") continue;
      for (const visitId of [...(encountersByRecord.get(id) || []), ...(mentionedRequests.get(id) || [])]) {
        if (visitId !== record.id) group(record, visitId, "", { viaRequest: request.title });
      }
    }
  }
  return {
    visits: [...visits].map(([id, children]) => ({
      visit: byId.get(id),
      records: [...children.values()].sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    })),
    referenced: [...referenced].map(([id, { display, records }]) => ({ id, display, records: [...records.values()] })),
    unlinked: records.filter(n => n.kind !== "visit" && !linked.has(n.id) && !placements.has(n.id)),
  };
}
// The visits a health system sent, then those it only mentions, which take their date from their records.
export function everyVisit(db, source) {
  const { visits, referenced } = sourceVisits(db, source);
  return visitEntries([...visits, ...referenced.map(({ id, display, records }) => ({ visit: { id, title: display || "Visit", kind: "visit", referenceOnly: true }, records }))]
    .map((entry) => ({ ...entry, source: { name: "" } })));
}
