// Keeps a readable copy of the records as a folder of Markdown files that opens as an Obsidian vault.
// The app's own store stays the original. This copy is rewritten as records change, and it never overwrites what the
// patient wrote: words under "My Notes" are kept, and a file changed above that heading is left alone.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { doctorKey } from "../records/links.mjs";
import { onlyVisitKind, paperDocument, personName, personShown, placeName, recordTitle, scanSet } from "../../shared/words.js";
import { sourceVisits } from "../../shared/history.js";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shownDay = (iso) => { const [y, m, d] = String(iso || "").slice(0, 10).split("-"); return d ? months[m - 1] + " " + Number(d) + ", " + y : ""; };
const notesHeading = "## My Notes";

// ---- Names ----------------------------------------------------------------------------------------------------------
// Lowercase, dated and short, with nothing Windows or an Obsidian link cannot hold.
const clean = (text, most = 70) => {
  const words = String(text ?? "").toLowerCase().replace(/[\\/:|]+/g, " ").replace(/[*?"<>#^[\]\u0000-\u001f\ue000]/g, "").replace(/\s+/g, " ").trim();
  const short = words.length <= most ? words : words.slice(0, most + 1).replace(/\s+\S*$/, "") || words.slice(0, most);
  const name = short.replace(/[. ]+$/, "").replace(/^\.+/, "").trim();
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/.test(name) ? name + " record" : name || "record";
};
const dotted = (date) => date ? date.slice(0, 10).replace(/-/g, ".") : "undated";
// Hospitals spell one specialty many ways ("Orthopaedic Surgery", "ORTHOPEDICS"). Each gets one folder.
const areas = [["physical therapy", /physical therap|physiotherap|\bpt\b|rehab/i], ["orthopedics", /orthop|sports med/i], ["neurology", /neuro|concussion/i],
  ["eye", /ophthal|optom|\beye\b|vision/i], ["dental", /dent|orthodon|endodon|oral surg/i], ["dermatology", /dermat|\bskin\b/i], ["cardiology", /cardi|heart/i],
  ["gastroenterology", /gastro|digest|hepat/i], ["endocrinology", /endocrin|diabet|thyroid/i], ["rheumatology", /rheum/i], ["allergy", /allerg|immunolog/i],
  ["lungs", /pulm|respirat|\blung/i], ["kidney and urology", /nephro|urolog|renal/i], ["ear nose throat", /otolaryng|\bent\b|audiolog|ear,? nose/i],
  ["women's health", /obstet|gyn|women|midwi/i], ["mental health", /psych|mental|behavio/i], ["cancer care", /oncolog|cancer/i], ["blood", /hematolog/i],
  ["emergency", /emergen|urgent care/i], ["surgery", /surg|operating/i], ["imaging", /radiolog|imaging/i],
  ["primary care", /primary|family (med|pract)|internal med|pediatr|general pract/i]];
const areaOf = (...hints) => {
  for (const hint of hints) if (hint) { const found = areas.find(([, pattern]) => pattern.test(hint)); if (found) return found[0]; }
  return "";
};

// ---- Markdown -------------------------------------------------------------------------------------------------------
// A hospital's words are shown, never run: no links, pictures, tags or formatting of their own.
const md = (text) => String(text ?? "").replace(/\r/g, "").replace(/[\\`*_[\]<|~$]|%%|==/g, (mark) => [...mark].map((c) => "\\" + c).join(""))
  .split("\n").map((line) => line.trim().replace(/^([#>+-])/, "\\$1").replace(/^(\d+)([.)])(?=\s)/, "$1\\$2")).join("\n");
const cell = (text) => md(text).replace(/ · /g, "  ").replace(/\n+/g, "<br>");
const table = (head, rows) => {
  // A column nothing fills is left out.
  const used = head.map((_, i) => rows.some((row) => row[i]));
  const line = (cells) => "| " + cells.filter((_, i) => used[i]).map((value) => value || " ").join(" | ") + " |";
  return rows.length ? [line(head), line(head.map(() => "---")), ...rows.map(line)].join("\n") : "";
};
// Portals often send one order or prescription several times. Rows that say exactly the same are shown once.
const once = (rows) => [...new Map(rows.map((row) => [row.join("\n"), row])).values()];
const section = (title, body) => body ? "## " + title + "\n\n" + body : "";
const entities = { lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", amp: "&", ndash: "–", mdash: "—", bull: "•", deg: "°", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
const decode = (text) => text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (whole, n, hex, name) => {
  const code = n ? Number(n) : hex ? parseInt(hex, 16) : 0;
  return name ? entities[name.toLowerCase()] ?? whole : code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
});
// A note the hospital sent as a web page, as plain Markdown. Only its words, lists, headings and tables survive.
export function fromHtml(html) {
  const out = [""], tables = [];
  const here = () => tables.at(-1)?.cell ?? null;
  const put = (text) => { const t = tables.at(-1); if (t && t.cell !== null) t.cell += text; else if (!t) out[out.length - 1] += text; };
  const newline = () => { if (here() !== null) put("\n"); else if (!tables.length && out.at(-1).trim()) out.push(""); };
  const tokens = String(html ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, "").match(/<[^>]*>|[^<]+|</g) || [];
  let prefix = "";
  for (const token of tokens) {
    const [, close, tag] = token.match(/^<\s*(\/?)\s*([a-z][a-z0-9]*)/i) || [];
    if (!tag) {
      const text = decode(token).replace(/\s+/g, " ");
      if (!text.trim()) { put(" "); continue; }
      put((prefix && here() === null ? prefix : "") + text);
      if (here() === null) prefix = "";
      continue;
    }
    const name = tag.toLowerCase();
    if (name === "table") {
      if (!close) { newline(); tables.push({ rows: [], row: null, cell: null }); continue; }
      const done = tables.pop();
      if (!done) continue;
      const rows = done.rows.map((row) => row.map((value) => value.replace(/\s*\n\s*/g, "\n").trim())).filter((row) => row.some(Boolean));
      // A table inside another, or one column wide, is only layout.
      if (tables.length) put(rows.map((row) => row.filter(Boolean).join("  ")).join("\n"));
      else if (rows.every((row) => row.filter(Boolean).length < 2)) for (const row of rows) out.push(row.filter(Boolean).join(" "), "");
      else {
        const wide = Math.max(...rows.map((row) => row.length)), full = rows.map((row) => [...row, ...Array(wide - row.length).fill("")]);
        out.push({ table: table(full[0].map(cell), full.slice(1).map((row) => row.map(cell))) || full[0].map(cell).join("  ") }, "");
      }
    } else if (name === "tr") { const t = tables.at(-1); if (t) { if (close) { if (t.row) t.rows.push(t.row); t.row = null; } else { if (t.row) t.rows.push(t.row); t.row = []; } } }
    else if (name === "td" || name === "th") { const t = tables.at(-1); if (t) { if (close) { (t.row ||= []).push(t.cell ?? ""); t.cell = null; } else t.cell = ""; } }
    else if (name === "li") { newline(); prefix = close ? "" : "\u0002"; }
    else if (/^h[1-6]$/.test(name)) { newline(); prefix = close ? "" : "\u0003"; }
    else if (/^(br|p|div|ul|ol|section|article|hr|blockquote|pre)$/.test(name)) newline();
  }
  return out.map((line) => typeof line === "object" ? "\n" + line.table + "\n" : line[0] === "\u0002" ? "- " + md(line.slice(1)) : line[0] === "\u0003" ? "\n### " + md(line.slice(1)) + "\n" : md(line))
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
const fromPaper = (text, said) => paperDocument(text, said).map((block) => block.type === "heading" ? "### " + md(block.text) : block.type === "sub" ? "#### " + md(block.text)
  : block.type === "rows" ? block.rows.map(([label, value, nested]) => (nested ? "    " : "") + "- **" + md(label) + "**  " + md(value).replace(/\n/g, " ")).join("\n")
  : block.type === "list" ? block.items.map((item) => "- " + md(item)).join("\n") : block.type === "lines" ? block.lines.map(md).join("  \n") : md(block.text)).join("\n\n");

// ---- Links and headers ----------------------------------------------------------------------------------------------
// A link is written with the file's planned place between two marks, and gets its real place when the file is saved.
const link = (to, words) => "[[\ue000" + to + "\ue000|" + String(words).replace(/[[\]|\n]+/g, " ").trim() + "]]";
const inTable = (text) => text.replace(/\|/g, "\\|");
const header = (fields) => "---\n" + Object.entries(fields).map(([name, value]) => Array.isArray(value)
  ? name + ":" + (value.length ? "\n" + value.map((item) => "  - " + JSON.stringify(item)).join("\n") : " []")
  : name + ":" + (value ? " " + (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : JSON.stringify(value)) : "")).join("\n") + "\n---";

const listNames = { AllergyIntolerance: "allergies", Immunization: "vaccines", Procedure: "procedures", MedicationDispense: "pharmacy fills", CarePlan: "care plans", Goal: "goals", CareTeam: "care teams",
  Device: "devices", FamilyMemberHistory: "family history", QuestionnaireResponse: "questionnaires", Appointment: "appointments", ServiceRequest: "orders and referrals", Observation: "about me" };
const kindNames = { visit: "Visit", document: "Note", imaging: "Scan", scan: "Paper record", note: "My note", problem: "My problem" };
const fact = (n, pattern) => (n.facts || []).find(([name]) => pattern.test(name))?.[1].filter(Boolean).join(", ") || "";

// Every file the vault should hold. `view` is what the app's pages show; `db` keeps the files themselves.
// Returns the files and where each record is, so nothing can be left out unnoticed.
export function plan(view, db, { files: saves, include = (source) => !source?.sandbox }) {
  const saved = new Map(db.nodes.map((n) => [n.id, n]));
  let nodes = view.nodes.filter((n) => n.kind !== "system" && n.source && include(view.sources[n.source], n));
  const files = new Map(), home = new Map(), stands = new Map();

  // The same paper added twice, for the same day and place, is one record. The newest copy is the one shown.
  const paperFile = (n) => "paper/" + n.id, papers = new Map();
  const visitOf = new Map(nodes.filter((n) => n.kind === "visit" && n.paper).map((v) => [v.paper, v]));
  for (const n of nodes.filter((n) => n.kind === "scan").sort((a, b) => (b.importedAt || "").localeCompare(a.importedAt || ""))) {
    const key = n.fileKey || (saves.has(paperFile(n)) ? digest(saves.read(paperFile(n))) : n.id), visit = visitOf.get(n.id);
    const same = [key, n.source, (visit || n).date, visit?.title].join("|"), kept = papers.get(same);
    if (!kept) { papers.set(same, n); continue; }
    stands.set(n.id, kept.id);
    if (visit && visitOf.get(kept.id)) stands.set(visit.id, visitOf.get(kept.id).id);
  }
  nodes = nodes.filter((n) => !stands.has(n.id));
  const byId = new Map(nodes.map((n) => [n.id, n])), real = (id) => byId.get(stands.get(id) || id);
  const system = (n) => placeName(n.kind === "visit" && n.source === "journal" ? n.title : (n.parent && include(view.sources[n.parent], n) && view.sources[n.parent]?.name) || view.sources[n.source]?.name || "");

  // One name for one person, however each hospital writes it.
  const people = new Map();
  const peopleOf = (n) => {
    const names = n.kind === "visit" ? n.clinicians || [] : n.kind === "imaging" ? [n.orderedBy] : ["note", "problem"].includes(n.kind) ? [] : [n.author];
    return [...new Map(names.map(personName).filter((name) => name && personShown(name, view.patient) !== "You").map((name) => {
      const key = doctorKey(name) || name.toLowerCase();
      if (!people.has(key)) people.set(key, { name: personShown(name), path: "", systems: new Set(), specialties: new Set(), records: [] });
      return [key, people.get(key)];
    })).values()];
  };

  const taken = new Set();
  const place = (wanted) => {
    for (let i = 1; ; i++) { const at = wanted + (i > 1 ? " (" + i + ")" : ""); if (!taken.has(at.toLowerCase())) { taken.add(at.toLowerCase()); return at; } }
  };
  const add = (id, at, body) => { files.set(id, { path: at + ".md", body: body.filter(Boolean).join("\n\n") + "\n" }); };
  const placeFile = (id, folder, name, ext, content) => { const at = place(folder + "/" + clean(name)); files.set(id, { path: at + "." + ext, ...content }); return at + "." + ext; };

  // Which visit each record belongs to. A record named by several visits lives with the first and is linked from the rest.
  const shown = { ...view, nodes }, visits = new Map(), withVisits = new Map();
  for (const source of new Set(nodes.map((n) => n.source))) for (const { visit, records } of sourceVisits(shown, source).visits) {
    visits.set(visit.id, records.map((n) => byId.get(n.id)));
    for (const { id } of records) withVisits.set(id, [...withVisits.get(id) || [], visit.id]);
  }
  const visitFor = (n) => real((withVisits.get(n.id) || [])[0]);
  const paperOf = new Map([...visits.keys()].flatMap((id) => { const paper = real(byId.get(id).paper); return paper ? [[paper.id, id]] : []; }));
  // A result belongs to the report that lists it.
  const reportFor = new Map(nodes.filter((n) => n.reportType).flatMap((n) => (n.resultReferences || []).map(({ id }) => [id, n.id])));
  const measured = (n) => n.kind === "test" && !n.reportType;

  // ---- Where everything goes. This comes first, because files link to each other.
  const spot = new Map(), titles = new Map(), folderOf = new Map();
  const settle = (n, at, title) => { spot.set(n.id, at); titles.set(n.id, title); home.set(n.id, at + ".md"); };
  for (const id of visits.keys()) {
    const visit = byId.get(id), [who] = peopleOf(visit), where = system(visit), paper = real(visit.paper);
    const area = areaOf(visit.specialty, visit.department, visit.title, paper?.fullText?.text?.slice(0, 600)) || (visit.specialty ? clean(visit.specialty) : "general");
    const named = who ? who.name.replace(/^Dr\. /, "") : visit.source === "journal" ? "visit" : visit.title;
    const name = clean(dotted(visit.date) + " " + named + (where ? " @ " + where : "")), folder = place("records/" + area + "/" + name);
    folderOf.set(id, folder);
    const reason = onlyVisitKind(visit.title) && visit.reasons?.[0];
    settle(visit, folder + "/" + path.posix.basename(folder), [visit.source === "journal" ? "Visit to " + visit.title : reason || visit.title, shownDay(visit.date)].filter(Boolean).join(", "));
  }
  for (const [paper, visit] of paperOf) { home.set(paper, spot.get(visit) + ".md"); spot.set(paper, spot.get(visit)); titles.set(paper, titles.get(visit)); }
  const shared = new Map();
  for (const n of nodes) {
    if (spot.has(n.id) || n.kind === "visit") continue;
    const title = n.kind === "imaging" ? recordTitle(n.title) : n.title;
    if (n.kind === "condition" || (n.kind === "treatment" && n.resourceType === "MedicationRequest")) {
      // One problem or medicine is one file, whichever hospitals wrote it down. This is where hospitals meet.
      const folder = n.kind === "condition" ? "conditions" : "medications", key = folder + "/" + title.trim().toLowerCase();
      if (!shared.has(key)) shared.set(key, { title, kind: n.kind, at: place(folder + "/" + clean(title)), records: [] });
      shared.get(key).records.push(n);
      settle(n, shared.get(key).at, title);
    } else if (["document", "imaging", "scan", "note", "problem"].includes(n.kind) || n.reportType) {
      const visit = visitFor(n), folder = visit ? folderOf.get(visit.id) : n.kind === "problem" ? "my problems" : n.kind === "note" ? "my notes"
        : n.kind === "imaging" || n.reportType === "imaging" ? "records/imaging" : n.reportType ? "records/test results" : "records/notes";
      const where = !visit && system(n) && !["note", "problem"].includes(n.kind) ? " @ " + system(n) : "";
      settle(n, place(folder + "/" + (n.kind === "problem" ? clean(title) : clean(dotted(n.date) + " " + title + where, 90))), title + (n.date ? ", " + shownDay(n.date) : ""));
    }
  }
  const lists = new Map();
  for (const n of nodes) {
    if (spot.has(n.id)) continue;
    const report = reportFor.get(n.id), visit = measured(n) && visitFor(n);
    if (report && spot.has(report) && measured(n)) { home.set(n.id, home.get(report)); continue; }
    if (visit) { home.set(n.id, home.get(visit.id)); continue; }
    const name = measured(n) ? "measurements" : listNames[n.resourceType] || "other records", at = "lists/" + name;
    if (!lists.has(at)) lists.set(at, []);
    lists.get(at).push(n);
    home.set(n.id, at + ".md");
  }
  for (const n of nodes) for (const who of peopleOf(n)) {
    if (system(n)) who.systems.add(system(n));
    if (n.specialty) who.specialties.add(n.specialty);
    if (spot.has(n.id)) who.records.push(n);
  }
  for (const who of people.values()) who.path = place("clinicians/" + clean(who.name.replace(/^Dr\. /, "")));
  const systems = new Map();
  for (const n of nodes) {
    const name = system(n);
    if (!name) continue;
    if (!systems.has(name.toLowerCase())) systems.set(name.toLowerCase(), { name, path: place("health systems/" + clean(name)), records: [] });
    if (spot.has(n.id)) systems.get(name.toLowerCase()).records.push(n);
  }

  // ---- What each file says.
  const to = (n) => link(spot.get(n.id), titles.get(n.id)), toPerson = (who) => link(who.path, who.name);
  const toSystem = (n) => { const found = systems.get(system(n).toLowerCase()); return found ? link(found.path, found.name) : ""; };
  const byDate = (a, b) => (b.date || "").localeCompare(a.date || "");
  // Links are found from what the records themselves say and what the patient linked. None are guessed.
  const links = new Map(), join = (a, b) => {
    if (!a || !b || !spot.has(a.id) || !spot.has(b.id) || spot.get(a.id) === spot.get(b.id)) return;
    for (const [from, other] of [[a, b], [b, a]]) { if (!links.has(from.id)) links.set(from.id, new Map()); links.get(from.id).set(spot.get(other.id), other); }
  };
  for (const e of db.edges) join(real(e.from), real(e.to));
  for (const [id, ids] of withVisits) for (const visit of ids) join(byId.get(id), byId.get(visit));
  for (const n of nodes) {
    for (const { id } of [...n.resultReferences || [], ...n.encounterReferences || []]) join(n, real(id));
    for (const id of n.requestReferences || []) join(n, real(id));
  }
  const diagnosed = new Map([...shared.values()].filter(({ kind }) => kind === "condition").map((entry) => [entry.title.trim().toLowerCase(), entry.records[0]]));
  for (const id of visits.keys()) for (const name of [...byId.get(id).reasons || [], ...byId.get(id).diagnoses || []]) join(byId.get(id), diagnosed.get(name.trim().toLowerCase()));
  const linkedTo = (records) => {
    const found = new Map(records.flatMap((n) => [...links.get(n.id) || []])), own = new Set(records.map((n) => spot.get(n.id)));
    return [...found].filter(([at]) => !own.has(at)).map(([, n]) => n).sort(byDate).map(to);
  };
  const typeName = (n) => n.kind === "test" ? n.reportType === "imaging" ? "Imaging report" : "Test result" : kindNames[n.kind] || "Record";
  // The same header on every record, in the same order. A field with nothing in it stays, so a gap is easy to see and to fill.
  const head = (n, records = [n]) => {
    const visit = n.kind === "visit" ? n : visitFor(n);
    return header({ date: n.date || "", type: typeName(n), "health system": toSystem(n), clinician: [...new Set(records.flatMap(peopleOf))].map(toPerson),
      specialty: n.specialty || n.practiceSetting || visit?.specialty || "", "linked records": linkedTo(records),
      source: n.source === "journal" && !n.paper ? "Entered by me" : ["scan", "imaging"].includes(n.kind) || n.paper ? "Added by hand" : "Patient portal", aliases: [titles.get(n.id)] });
  };
  // What the record's own words already say is not said again.
  const detailsOf = (n, skip = /^$/) => (n.facts || []).filter(([name, values]) => values.some(Boolean) && name !== "Who" && !skip.test(name) && !String(n.text || "").includes(values.join(", ")))
    .map(([name, values]) => [name, values.filter(Boolean).map((value) => /^\d{4}-\d{2}-\d{2}/.test(value) ? shownDay(value) : value).join(", ")]);
  const details = (n, skip) => detailsOf(n, skip).map(([name, value]) => "- **" + md(name) + "**  " + md(value).replace(/\n/g, " ")).join("\n");
  const words = (n) => md(String(n.text || "").replace(/ · /g, "\n"));
  const readings = (items) => table(["Date", "Test", "Result", "Usual range", "Flag"], [...items].sort((a, b) => byDate(a, b) || a.title.localeCompare(b.title))
    .map((n) => [shownDay(n.date), cell(n.title), cell(fact(n, /^result$/i) || n.text), cell(fact(n, /^usual range$/i)), cell(fact(n, /flag$/i))]));
  const resultsOf = (n) => nodes.filter((item) => measured(item) && reportFor.get(item.id) === n.id);
  const bytesOf = (a) => Buffer.from(a.data, "base64");
  const extensions = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "text/rtf": "rtf", "application/xml": "xml", "text/xml": "xml", "image/tiff": "tif" };
  // The files that came with a record. A note sent as a web page or text becomes the words of this file; anything else is kept beside it.
  const came = (n) => {
    const all = (saved.get(n.id)?.attachments || []).filter((a) => a.available && a.data), kind = (a) => String(a.contentType).split(";")[0];
    const page = all.filter((a) => kind(a) === "text/html"), plain = all.filter((a) => kind(a) === "text/plain");
    const read = (page.length ? page.map((a) => fromHtml(bytesOf(a).toString())) : plain.map((a) => md(bytesOf(a).toString()))).filter(Boolean);
    const others = all.filter((a) => !/^text\/(html|plain)$/.test(kind(a)) && !(kind(a) === "text/rtf" && read.length));
    const kept = others.map((a, i) => placeFile(n.id + "#" + i, path.posix.dirname(spot.get(n.id)), path.posix.basename(spot.get(n.id)) + (others.length > 1 ? " " + (i + 1) : "") + " original", extensions[kind(a)] || "bin", { data: bytesOf(a) }));
    return [[...new Set(read)].join("\n\n"), ...kept.map((at) => "![[\ue000" + at + "\ue000]]")].filter(Boolean).join("\n\n");
  };
  const missing = (n) => (n.attachments || []).filter((a) => !a.available && !a.absent && a.reason).map((a) => "> " + md((a.title || "A file") + " did not arrive. " + a.reason).replace(/\n/g, " ")).join("\n");

  for (const [id, records] of visits) {
    const visit = byId.get(id), paper = real(visit.paper), story = view.visitStories?.[id] || {};
    const measurements = nodes.filter((n) => home.get(n.id) === spot.get(id) + ".md" && measured(n));
    let original = "", said = "";
    if (paper) {
      const ext = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" }[paper.mime] || paper.ending || "bin";
      if (saves.has(paperFile(paper))) original = "![[\ue000" + placeFile(paper.id + "#paper", folderOf.get(id), paper.title, ext, { copy: () => saves.read(paperFile(paper)) }) + "\ue000]]";
      said = fromPaper(paper.fullText?.text, { date: visit.date, author: visit.clinicians?.[0] });
    }
    const orders = records.filter((n) => n.kind === "request");
    add(id, spot.get(id), [head(visit, paper ? [visit, paper] : [visit]),
      section("Why I Went", md(story.complaint || (visit.reasons || []).join("\n"))), section("What They Thought", md(story.diagnosis || (visit.diagnoses || []).join("\n"))),
      section("What They Did", md(story.treatment || "").replace(/^• ?/gm, "- ")), section("Details", details(visit, /^(why|diagnosis)$/i)),
      visit.source === "journal" && visit.text ? md(visit.text) : "", section("Measurements", readings(measurements)),
      section("Orders", table(["Date", "Order", "For"], once(orders.sort(byDate).map((n) => [shownDay(n.date), cell(n.title), cell(fact(n, /^why$/i))])))),
      section("The Record", said), section("Original", original), notesHeading]);
  }
  for (const n of nodes) {
    if (files.has(n.id) || !spot.has(n.id) || paperOf.has(n.id) || n.kind === "condition" || (n.kind === "treatment" && n.resourceType === "MedicationRequest")) continue;
    if (n.kind === "imaging") {
      const { series = [] } = n.imaging;
      add(n.id, spot.get(n.id), [head(n), section("Details", ["- **Pictures**  " + n.imaging.images, n.orderedBy && "- **Ordered by**  " + toPerson(peopleOf(n)[0] || { path: "", name: n.orderedBy }), n.author && "- **Taken at**  " + md(placeName(n.author))].filter(Boolean).join("\n")),
        section("Sets", table(["Set", "Pictures"], series.map((s) => [cell(scanSet(s.name)), String(s.images)]))),
        notesHeading]);
    } else if (n.kind === "scan") {
      const ext = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" }[n.mime] || n.ending || "bin";
      const at = saves.has(paperFile(n)) && placeFile(n.id + "#paper", path.posix.dirname(spot.get(n.id)), path.posix.basename(spot.get(n.id)) + " original", ext, { copy: () => saves.read(paperFile(n)) });
      add(n.id, spot.get(n.id), [head(n), section("The Record", fromPaper(n.fullText?.text, n)), section("Original", at ? "![[\ue000" + at + "\ue000]]" : ""), notesHeading]);
    } else add(n.id, spot.get(n.id), [head(n), words(n), details(n, /^(result|usual range)$/i), section("Results", readings(resultsOf(n))), came(n), missing(n), notesHeading]);
  }
  for (const [key, { title, kind, at, records }] of shared) {
    records.sort(byDate);
    const status = (n) => n.resolved ? "Resolved" + (n.resolvedOn ? " " + shownDay(n.resolvedOn) : "") : fact(n, /^status$/i);
    const rows = records.map((n) => [shownDay(n.date), inTable(toSystem(n)), peopleOf(n).map(toPerson).map(inTable).join(", "), cell(kind === "condition" ? "" : fact(n, /^directions$/i) || n.text), cell(status(n)), cell(fact(n, /^why( it stopped)?$/i))]);
    add("shared/" + key, at, [header({ date: records.map((n) => n.date).filter(Boolean).sort()[0] || "", type: kind === "condition" ? "Condition" : "Medication",
      "health system": [...new Set(records.map(toSystem))].filter(Boolean), clinician: [...new Set(records.flatMap(peopleOf))].map(toPerson), specialty: "", "linked records": linkedTo(records), source: "Patient portal", aliases: [title] }),
      section(kind === "condition" ? "When It Was Written Down" : "Prescriptions", table(["Date", "Health system", "Clinician", "Directions", "Status", "Why"], once(rows))), notesHeading]);
  }
  for (const [at, records] of lists) {
    const name = path.posix.basename(at), each = [...records].sort(byDate);
    add(at, at, [header({ type: "List", "health system": [...new Set(each.map(toSystem))].filter(Boolean) }), name === "measurements" ? readings(each)
      : table(["Date", "Name", "Details", "Health system", "Clinician", "Visit"], each.map((n) => [shownDay(n.date), cell(n.title), cell([n.text, ...detailsOf(n).map(([field, value]) => field + ": " + value)].filter(Boolean).join("\n")), inTable(toSystem(n)), peopleOf(n).map(toPerson).map(inTable).join(", "), visitFor(n) ? inTable(to(visitFor(n))) : ""])), notesHeading]);
  }
  const listed = (records) => [...new Map(records.sort(byDate).map((n) => [spot.get(n.id), n])).values()].map((n) => "- " + to(n)).join("\n");
  for (const [key, who] of people) add("clinician/" + key, who.path, [header({ type: "Clinician", "health system": [...who.systems].map((name) => systems.get(name.toLowerCase())).map(({ path: at, name }) => link(at, name)), specialty: [...who.specialties], aliases: [who.name] }),
    section("Records", listed(who.records)), notesHeading]);
  for (const [key, { name, path: at, records }] of systems) add("system/" + key, at, [header({ type: "Health system", aliases: [name] }), section("Records", listed(records)), notesHeading]);

  const count = (n, one, many) => n ? "- " + n + " " + (n === 1 ? one : many) : "";
  if (files.size) {
    add("home", "home", ["![[\ue000all records.base\ue000]]", section("What Is Here", [count(visits.size, "visit", "visits"), count([...files.values()].filter((f) => f.path.startsWith("conditions/")).length, "condition", "conditions"),
      count([...files.values()].filter((f) => f.path.startsWith("medications/")).length, "medication", "medications"), count(people.size, "clinician", "clinicians"), count(systems.size, "health system", "health systems")].filter(Boolean).join("\n")),
      section("Lists", [...lists.keys()].sort().map((at) => "- " + link(at, path.posix.basename(at))).join("\n")), notesHeading]);
    files.set("base", { path: "all records.base", body: 'filters:\n  and:\n    - file.inFolder("records")\n    - file.ext == "md"\nviews:\n  - type: table\n    name: All Records\n    order:\n      - date\n      - file.name\n      - type\n      - health system\n      - clinician\n      - specialty\n      - linked records\n    sort:\n      - property: date\n        direction: DESC\n' });
  }
  for (const [id, kept] of stands) if (home.has(kept)) home.set(id, home.get(kept));
  return { files, home, repeats: [...stands.keys()].filter((id) => saved.get(id)?.kind === "scan").length };
}

// ---- Saving ---------------------------------------------------------------------------------------------------------
const bookkeeping = ".throughline";
const split = (text) => { const at = ("\n" + text).lastIndexOf("\n" + notesHeading); return at < 0 ? [text, null] : [text.slice(0, at), text.slice(at)]; };
// Obsidian rewrites a link when the file it points to moves, and that is not the patient editing this file.
const unlinked = (text) => text.replace(/\r\n/g, "\n").replace(/\[\[[^\]|\\]*(\\?\|)?/g, "[[").trim();
const keyOf = (text) => digest(unlinked(split(text)[0]));
const isText = (relative) => /\.(md|base)$/.test(relative);
const spare = ".part";
function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content.copy?.() ?? content.data ?? content.body, { mode: 0o600 });
}
// Brings the folder up to date and says what it did. A file the patient moved is followed, one they deleted stays deleted,
// and a file that was already there before this app is never touched.
export function sync(folder, { files }) {
  const book = path.join(folder, bookkeeping, "files.json"), done = { written: 0, same: 0, yours: 0, removed: 0 };
  const before = fs.existsSync(book) ? JSON.parse(fs.readFileSync(book, "utf8")) : {}, after = {};
  const at = (relative) => path.join(folder, ...relative.split("/")), exists = (relative) => fs.existsSync(at(relative)), low = (relative) => relative.toLowerCase();
  const walk = (inside) => fs.existsSync(path.join(folder, inside)) ? fs.readdirSync(path.join(folder, inside), { withFileTypes: true }).flatMap((entry) => entry.name.startsWith(".") ? []
    : entry.isDirectory() ? walk(path.posix.join(inside, entry.name)) : [path.posix.join(inside, entry.name)]) : [];
  const whole = (relative) => isText(relative) ? keyOf(fs.readFileSync(at(relative), "utf8")) : digest(fs.readFileSync(at(relative)));
  const known = new Set(Object.values(before).map((entry) => low(entry.path)));

  // What became of each file since the last time: still here, moved, changed by the patient, or deleted. All of it is read
  // before anything is written, because a new record can pass one file's old name to another.
  const found = new Map();
  let everywhere;
  for (const [id, last] of Object.entries(before)) {
    if (last.deleted) { found.set(id, { deleted: true }); continue; }
    let here = exists(last.path) ? last.path : "";
    if (!here) {
      const same = (everywhere ||= walk("")).filter((other) => path.posix.basename(other) === path.posix.basename(last.path) && !known.has(low(other)) && whole(other) === last.key);
      if (same.length !== 1) { found.set(id, { deleted: true }); continue; }
      here = same[0];
    }
    const text = isText(here) ? fs.readFileSync(at(here), "utf8") : "";
    found.set(id, { here, text, changed: (text ? keyOf(text) : whole(here)) !== last.key, moved: here !== last.path || !!last.moved });
  }
  // Where each file goes. Files the patient changed or moved keep their place, so the rest fit around them.
  const places = new Map(), real = new Map(), used = new Set(), ours = new Set([...found.values()].filter((f) => f.here && !f.changed && !f.moved).map((f) => low(f.here)));
  const held = (id) => { const f = found.get(id); return f && !f.deleted && (f.changed || f.moved); };
  for (const id of files.keys()) if (held(id)) { places.set(id, found.get(id).here); used.add(low(found.get(id).here)); }
  for (const [id, file] of files) {
    if (found.get(id)?.deleted) continue;
    if (!places.has(id)) {
      let to = file.path;
      for (let i = 2; used.has(low(to)) || (exists(to) && !ours.has(low(to))); i++) to = file.path.replace(/(\.[^.]+)$/, " (" + i + ")$1");
      places.set(id, to);
      used.add(low(to));
    }
    real.set(file.path, places.get(id));
  }
  const pointed = (text) => text.replace(/\ue000([^\ue000]+)\ue000/g, (_, planned) => (real.get(planned) || real.get(planned + ".md") || planned).replace(/\.md$/, ""));

  // New copies are written beside the old ones first, so a stop halfway loses nothing the patient wrote.
  const fresh = [];
  for (const [id, file] of files) {
    const last = before[id], was = found.get(id), to = places.get(id);
    if (!to) { after[id] = { ...last, deleted: true }; continue; }
    if (was?.changed) { after[id] = { ...last, path: was.here, ...(was.moved ? { moved: true } : {}) }; done.yours++; continue; }
    const body = file.body && pointed(file.body), mine = was?.text ? split(was.text)[1] : null, text = body && (mine ? split(body)[0] + mine : body);
    const key = text ? keyOf(text) : file.copy ? digest(file.copy()) : digest(file.data);
    after[id] = { path: to, key, ...(was?.moved ? { moved: true } : {}) };
    if (was?.here === to && (text ? was.text === text : last.key === key)) { done.same++; continue; }
    write(at(to) + spare, text ? { body: text } : file);
    fresh.push(to);
  }
  // A record that left the app takes its file along, unless the patient wrote in it.
  const kept = new Set(Object.values(after).filter((entry) => !entry.deleted).map((entry) => low(entry.path))), leaving = new Set();
  for (const [id, was] of found) {
    if (!was.here) continue;
    if (!files.has(id) && (was.changed || (split(was.text)[1] || "").replace(notesHeading, "").trim())) { done.yours++; continue; }
    if (!kept.has(low(was.here))) { leaving.add(was.here); if (!files.has(id)) done.removed++; }
  }
  for (const gone of leaving) fs.rmSync(at(gone));
  for (const to of fresh) { fs.renameSync(at(to) + spare, at(to)); done.written++; }
  // Folders left empty by a move go too.
  for (const gone of leaving) for (let up = path.posix.dirname(gone); up !== "." && exists(up) && !fs.readdirSync(at(up)).length; up = path.posix.dirname(up)) fs.rmdirSync(at(up));
  if (fresh.length || leaving.size || JSON.stringify(after) !== JSON.stringify(before)) { write(book + spare, { body: JSON.stringify(after) }); fs.renameSync(book + spare, book); }
  return done;
}
