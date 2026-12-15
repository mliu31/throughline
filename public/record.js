// One record as it arrived: did it come through, what does it say, and what did the hospital fill in.
// This is for checking the import. The map and the timeline are where records become a story.
import { esc, icon, kinds, recordTags } from "./icons.js";
import { receivedFiles, sourceVisits } from "./history.js";

const typeNames = {
  Immunization: "Vaccine", MedicationRequest: "Medicine", MedicationDispense: "Pharmacy fill", AllergyIntolerance: "Allergy",
  FamilyMemberHistory: "Family history", CarePlan: "Care plan", CareTeam: "Care team", Goal: "Goal", Device: "Implant or device",
  QuestionnaireResponse: "Questionnaire", Appointment: "Appointment", Condition: "Health problem",
};
function kindName(n) {
  if (n.resourceType === "Procedure") return n.kind === "treatment" ? "Surgery" : "Procedure";
  if (n.reportType) return n.reportType === "imaging" ? "Imaging report" : "Test report";
  if (n.resourceType === "Observation" && n.kind === "test") return "Test result";
  return typeNames[n.resourceType] || kinds[n.kind] || "Record";
}
// The popup takes the color of the card that opened it. Elsewhere, each kind has its own.
const hues = { test: 225, imaging: 255, visit: 300, treatment: 75, request: 50, condition: 25, document: 165, scan: 165, note: 130 };
const hueOf = (n) => document.querySelector('.filecard[data-val="' + CSS.escape(n.id) + '"]')?.closest(".apicall")?.style.getPropertyValue("--hue") || hues[n.kind] || 165;
// The same rows for what the patient added. A scan's come from its own files, and a paper's from what was typed in with it.
const placeholder = "Original scanned document.";
export function addedFacts(n, place = "") {
  const filled = (rows) => rows.map(([name, value]) => [name, value ? [String(value)] : []]);
  if (n.kind === "imaging") {
    const { images, series = [], accession, orderedBy } = n.imaging;
    return [...filled([["Type", n.text.split(" · ")[0]], ["Images", images ? images + " in " + series.length + (series.length === 1 ? " set" : " sets") : "None in these files"],
      ["Order number", accession]]).filter(([, values]) => values.length),
    ...filled([["When", n.date], ["Who", orderedBy && orderedBy + " (ordered it)"], ["Where", n.author !== "Imported scan" && n.author]])];
  }
  if (n.kind === "scan") return [...filled([["File", { "application/pdf": "PDF", "image/png": "PNG image", "image/jpeg": "JPEG image" }[n.mime]]]).filter(([, values]) => values.length),
    ...filled([["When", n.date], ["Who", n.author !== place && n.author], ["Where", n.source !== "paper" && place]])];
  return filled([["When", n.date], ["Who", n.author !== "Clinical record" && n.author]]).filter(([, values]) => values.length);
}
// Nothing is said twice. A row that only repeats the header is left out, whatever the type of record. A blank row stays, so the gap shows.
const plain = (value) => String(value ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export function addsToHeader(rows, n, header) {
  const said = new Set(header.map(plain).filter(Boolean));
  const repeats = (name, values) => name === "When" ? values.every((value) => value.slice(0, 10) === n.date) : values.length > 0 && values.every((value) => said.has(plain(value)));
  return rows.filter(([name, values]) => !repeats(name, values)).map(([name, values]) => [name, name === "When" ? values : values.filter((value) => !said.has(plain(value)))]);
}
// What is missing from one record, by the same rule as its card. Undefined means nothing. An empty list is a report with no result.
export function missingFrom(db, n) {
  // A record moved to another hospital is still judged by the source that sent it.
  const nodes = n.parent ? db.nodes.map((r) => r.id === n.id ? { ...r, parent: undefined } : r) : db.nodes;
  return receivedFiles({ ...db, nodes }, n.source).partial.get(n.id);
}

// What one record is linked to: the records it names or that name it, then the rest of its visit, grouped as the Timeline groups them.
// The visit itself is first. Measurements come last, as one visit can hold dozens.
export function linkedTo(db, n) {
  const byId = new Map(db.nodes.map((r) => [r.id, r]));
  const names = (r) => [...(r.resultReferences || []).map(({ id }) => id), ...(r.requestReferences || [])];
  const images = db.edges.filter((e) => e.label === "images for" && [e.from, e.to].includes(n.id)).map((e) => e.from === n.id ? e.to : e.from);
  const direct = [...names(n), ...images, ...db.nodes.filter((r) => names(r).includes(n.id)).map((r) => r.id)];
  const { visits, referenced } = sourceVisits(db, db.visitPlacements?.[n.id]?.source || n.source);
  const groups = [...visits.map(({ visit, records }) => ({ id: visit.id, records })), ...referenced]
    .filter(({ id, records }) => id === n.id || records.some((r) => r.id === n.id));
  const ids = new Set([...direct, ...groups.flatMap(({ id, records }) => [id, ...records.map((r) => r.id)])]);
  ids.delete(n.id);
  const visit = new Set(groups.map(({ id }) => id));
  const place = (r) => visit.has(r.id) ? 0 : r.resourceType === "Observation" && !direct.includes(r.id) ? 2 : 1;
  return { visits: groups.map(({ id }) => id), records: [...ids].map((id) => byId.get(id)).filter(Boolean).sort((a, b) => place(a) - place(b)) };
}

const shared = ["When", "Who", "Where", "Why", "Visit", "Status"];
// Types with no field for a visit.
const visitless = new Set(["Encounter", "Appointment", "Goal", "Device", "FamilyMemberHistory"]);
const linkLimit = 5;
export function recordScreen({ state, node, modal, dialog, action, fmt, writtenText, readFile, attachmentUrl, scansFor, viewScan, sourceName, refusal, filing, openRequest, readPaper }) {
  const part = (title, html) => html ? '<section class="rec-part"><h3>' + esc(title) + "</h3>" + html + "</section>" : "";
  const words = (text) => '<p class="rec-words">' + esc(text) + "</p>";
  const more = (label, html) => '<details class="rec-more"><summary class="disclosure">' +
    icon("next", 14) + "<span>" + esc(label) + "</span></summary>" + html + "</details>";
  const long = (text) => text.length > 700 ? words(text.slice(0, 420).replace(/\s+\S*$/, "") + "…") + more("Read all of it", words(text)) : words(text);
  const shown = (value) => /^\d{4}-\d{2}-\d{2}(T|$)/.test(value) ? fmt(value.slice(0, 10), true)
    : value.replace(/mm\[Hg\]/g, "mmHg").replace(/ Cel$/, " °C").replace(/\[degF\]/g, "°F").replace(/\[lb_av\]/g, "lb").replace(/\[in_i\]/g, "in");

  function arrival(n, gaps) {
    if (!n.hasRaw) return "";
    const db = state(), source = db.sources[n.source];
    if (!gaps) return "";
    const ask = !db.demo && source && !source.sandbox && !openRequest(source.name)
      ? action("Ask the hospital for it", "recordRequests", "brief", "btn", JSON.stringify([n.source])) : "";
    const vendor = source?.vendor || "The source";
    return '<div class="rec-arrival">' + (gaps.length && gaps.every((gap) => gap.absent) ? "<p>" + esc(vendor) + " sent this with nothing inside it, so there is nothing more to import. " + esc(refusal(gaps[0].reason).replace(/^The source sent no file\. /, "")) + "</p>"
      : gaps.length ? "<ul>" + gaps.map((gap) => "<li><strong>" + esc(gap.title) + "</strong> is missing. " + esc(refusal(gap.reason)) + "</li>").join("") + "</ul>"
      : "<p>The hospital sent this report with no result or file in it.</p>") + ask + "</div>";
  }
  function files(n) {
    const scans = n.kind === "imaging" ? [n] : scansFor(n.id), attached = n.attachments || [];
    const link = (href, label) => '<a class="btn" target="_blank" rel="noopener" href="' + esc(href) + '">' + icon("document", 16) + esc(label) + "</a>";
    const open = attached.map((a, i) => a.available ? link(attachmentUrl(n.id, i), a.title || "Open the document") : "").join("") +
      (n.kind === "scan" ? link("/api/scan?id=" + encodeURIComponent(n.id), "Open the page") : "") +
      scans.map((scan) => viewScan(scan, scans.length > 1 ? "View " + scan.title : "View images")).join("").replace(/class="btn"/g, n.kind === "imaging" ? 'class="btn primary"' : 'class="btn"');
    return part("Files", open && '<div class="formactions recordfiles">' + open + "</div>");
  }
  function sets(n) {
    const series = n.imaging?.series || [];
    return series.length ? more("The " + (series.length === 1 ? "set" : series.length + " sets") + " of images", '<dl class="rec-facts">' + series.map(({ name, images }) =>
      "<div><dt>" + esc(name || "Unnamed set") + "</dt><dd>" + images + (images === 1 ? " image" : " images") + "</dd></div>").join("") + "</dl>") : "";
  }
  // The questions every type shares come first, always in this order. What only this type of record has follows.
  function details(n) {
    const header = [n.title, kindName(n), sourceName(n)], facts = new Map(n.facts || (n.hasRaw ? [] : addedFacts(n, sourceName(n))));
    const results = n.resultReferences || [], received = results.filter(({ id }) => node(id)).length, placed = state().visitPlacements?.[n.id];
    if (received < results.length) facts.set("Results", [received + " of " + results.length + " received"]);
    // A visit that arrived is in the linked list. Here it is named only when it is missing, or was chosen by the patient.
    const visits = n.encounterReferences || [];
    if (placed) facts.set("Visit", [(node(placed.visitId)?.title || placed.display || "Visit") + " (placed by you)"]);
    else if (n.hasRaw && facts.size && !visitless.has(n.resourceType) && !visits.some(({ id }) => node(id))) facts.set("Visit", [...new Set(visits.map(({ display }) => (display || "A visit") + " (not received)"))]);
    const own = addsToHeader([...facts].filter(([name]) => !shared.includes(name)), n, header);
    const common = addsToHeader(shared.filter((name) => facts.has(name)).map((name) => [name, facts.get(name)]), n, header);
    // A start and an end read as one span, or as one day.
    const line = (name, values) => name === "When" ? [[...new Set(values.map(shown))].join(" to ")].filter(Boolean) : values.map(shown);
    const table = (rows) => rows.length ? '<dl class="rec-facts">' + rows.map(([name, values]) => [name, line(name, values)]).map(([name, values]) =>
      '<div class="' + (values.join("").length > 90 ? "wide" : values.length ? "" : "blank") + '"><dt>' + esc(name) + "</dt><dd>" +
      (values.length ? values : [n.hasRaw ? "Not sent" : n.kind === "imaging" ? "Not in the files" : "Not added"]).map((value) => "<span>" + esc(value) + "</span>").join("") + "</dd></div>").join("") + "</dl>" : "";
    return part("Details", table([...common, ...own]) + sets(n)) +
      (n.hasRaw ? '<p class="rec-original">' + action("See original data", "raw", "source", "textbtn", n.id) + "</p>" : "");
  }
  function links(n) {
    const { visits, records } = linkedTo(state(), n);
    const row = (r) => '<li><button type="button" data-act="record" data-val="' + esc(r.id) + '">' + icon(r.kind, 15) + "<span>" + esc(r.title) + "</span><small>" +
      esc([kindName(r), r.date && r.date !== n.date && fmt(r.date, true)].filter(Boolean).join(" · ")) + "</small></button></li>";
    const list = (items) => '<ul class="rec-links">' + items.map(row).join("") + "</ul>";
    const limit = records.length > linkLimit + 1 ? linkLimit : records.length;
    return part("Linked to" + (records.length ? " (" + records.length + ")" : ""), records.length && list(records.slice(0, limit)) +
      (records.length > limit ? more("Show " + (records.length - limit) + " more", list(records.slice(limit))) : "") +
      (visits.length ? '<p class="rec-original">' + action("See in Timeline", "timelineVisit", "timeline", "textbtn", visits[0]) + "</p>" : ""));
  }
  // Words that already have their own line in the details are not repeated.
  function says(n) {
    if (n.kind === "imaging" || n.text === placeholder) return "";
    const text = writtenText(n);
    if (text === undefined) return '<p class="meta" role="status">Opening the file…</p>';
    const listed = new Set([n.title, ...(n.facts || []).flatMap(([name, values]) => values.flatMap((value) => [value, name + " " + value]))]);
    const fresh = text && !listed.has(text) && text.split(" · ").filter((piece) => !listed.has(piece)).join(" · ");
    return fresh ? part("What it says", long(fresh)) : "";
  }
  // Every word on a paper record. One added before its words were kept is read the first time it opens.
  const unread = new Map();
  function fullText(n) {
    if (n.kind !== "scan") return "";
    const found = n.fullText || unread.get(n.id);
    if (!found) return part("Full text", '<p class="meta" role="status">Reading the page. A scan can take a minute…</p>');
    if (!found.text) return part("Full text", '<p class="meta">' + esc({ locked: "This file is locked with a password, so its words could not be read.", wordless: "No words could be made out in this file." }[found.problem] || "The words could not be read this time.") + "</p>");
    const notes = [found.scanned && "Read from a picture, so some words may be wrong. [?] marks a word that was hard to read, and [unclear] one that could not be read. Check the page itself.",
      found.read < found.pages && "Only the first " + found.read + " of " + found.pages + " pages were read."].filter(Boolean).join(" ");
    return part("Full text", (notes && '<p class="meta">' + esc(notes) + "</p>") + '<div class="rec-page">' + long(found.text) + "</div>");
  }

  const current = () => dialog.open && dialog.querySelector("[data-record]")?.dataset.record;
  const trail = [];
  dialog.addEventListener("close", () => { trail.length = 0; });
  function show(id) {
    const n = node(id), back = node(trail.at(-1));
    if (!n) return;
    const gaps = missingFrom(state(), n);
    modal(n.title, '<div data-record="' + esc(id) + '"><div class="rec-where"><span>' + esc([n.date ? fmt(n.date, true) : "No date", sourceName(n)].filter(Boolean).join(" · ")) + "</span>" +
      recordTags(n, gaps) + "</div>" +
      arrival(n, gaps) + details(n) + says(n) + fullText(n) + (n.outcome ? part("Outcome", words(n.outcome)) : "") + (n.feedback ? part("Private feedback", words(n.feedback)) : "") +
      files(n) + links(n) + "</div>");
    const top = document.createElement("div"), foot = document.createElement("div"), body = dialog.querySelector("[data-record]");
    top.className = "rec-head";
    top.innerHTML = (back ? action("Back to " + back.title, "recordBack", "back", "textbtn rec-back") : "") + '<p class="rec-kind">' + icon(n.kind, 14) + esc(kindName(n)) + "</p>";
    top.append(dialog.querySelector(".dialoghead"), body.querySelector(".rec-where"));
    dialog.prepend(top);
    // What you can do with the record stays in reach below the part that scrolls.
    foot.className = "rec-foot";
    foot.innerHTML = filing(n);
    body.after(foot);
    for (const part of [top, body, foot]) part.style.setProperty("--hue", hueOf(n));
    if (back) top.querySelector(".rec-back").focus({ preventScroll: true });
    // Some words are inside a file. Show them once it is read.
    if (writtenText(n) === undefined) readFile(n).then(() => { if (current() === id) show(id); });
    if (n.kind === "scan" && !n.fullText && !unread.has(id)) {
      readPaper(id).then((words) => { if (words.problem === "unreadable") unread.set(id, words); else n.fullText = words; }, () => unread.set(id, {}))
        .then(() => { if (current() === id) show(id); });
    }
  }
  return {
    open(id) {
      const from = current();
      if (!from) trail.length = 0;
      else if (from !== id) trail.push(from);
      show(id);
    },
    back() { const id = trail.pop(); if (id) show(id); },
  };
}
