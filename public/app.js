import { openWrapped } from "./wrapped.js";
import { gatherScreens } from "./gather.js";
import { recordScreen } from "./record.js";
import { paperScreen } from "./paper.js";
import { requestScreens } from "./requests.js";
import { arrivalTag, doneButton, esc, icon, kinds, recordTags } from "./icons.js";
import { enableDragging, filteredMap, focusBranch, inCareWindow, isExploratory, problemBranches, renderMap } from "./map.js";
import { canPlaceRecord, noteSections, problemRecords, keptFromPatient, receivedFiles, recordSourceOrder, related as linkedRecords, recordSpan, resolvedAt, snapshot, sourceVisits, visitEntries, visitGroups, visitHighlights } from "./history.js";
const root = document.querySelector("#root"), dialog = document.querySelector("#dialog");
const defaultTimelineFilters = { problem: "", search: "", source: "", kind: "", group: "" };
const s = {
  page: null,
  recordSource: "",
  editRecordLinks: false,
  view: "problems",
  focus: "dizzy",
  selected: null,
  tab: "History",
  edge: null,
  anchor: null,
  zoom: 1,
  framed: false,
  panX: 0,
  panY: 0,
  problemIds: null,
  singleRecord: null,
  year: null,
  period: 0,
  activeProblem: null,
  showResolved: false,
  explicitSelection: false,
  allNodes: true,
  narrow: matchMedia("(max-width: 700px)").matches,
  system: "",
  search: "",
  timeline: { ...defaultTimelineFilters },
  full: false,
};
let db, graph, mapDb, mapIds, branches, mapFocus, stopDragging, brief, briefId, toastTimer;
let cameraMotion = null;
const openRecordPanels = new Set(), recordPanels = new Map(), fileText = new WeakMap();
let draggedRecord = "", visitDropTarget = null;
const node = (id) => db.nodes.find((n) => n.id === id),
  sourceName = (n) =>
    db.sources[n.source]?.name || ({ journal: "Patient journal", paper: "Imported files", imaging: "Imported files" }[n.source]) ||
    "Atlas";
const fmt = (date, year = false) =>
  date
    ? new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      ...(year ? { year: "numeric" } : {}),
      timeZone: "UTC",
    }).format(new Date(date.length === 10 ? date + "T12:00:00Z" : date))
    : "Date unavailable";
const today = () => new Date().toLocaleDateString("en-CA");
const nav = {
  "Health map": "map",
  Timeline: "timeline", Wrapped: "clock",
  "My journal": "journal",
  "Visit briefs": "brief",
  Records: "source",
};
const action = (label, a, ico = "", cls = "btn", val = "") =>
  '<button class="' + cls + '" data-act="' + a + '" data-val="' + esc(val) + '">' +
  (ico ? icon(ico, 16) : "") + esc(label) + "</button>";
const iconButton = (label, a, ico, val = "") =>
  '<button class="iconbtn" title="' + esc(label) + '" aria-label="' + esc(label) + '" data-act="' + a +
  '" data-val="' + esc(val) + '">' + icon(ico, 17) + "</button>";
const tag = (n) => '<span class="tag ' + n.kind + '">' + icon(n.kind, 13) + esc(kinds[n.kind]) + "</span>";
const disclosure = (label) => '<summary class="disclosure">' + icon("next", 14) + "<span>" + label + "</span></summary>";
const boxicon = (kind, size = 19) => '<span class="boxicon ' + kind + '">' + icon(kind, size) + "</span>";
const countLabel = (count, noun) => count + " " + noun + (count === 1 ? "" : "s");
const problems = () => db.nodes.filter((n) => n.kind === "problem");
const related = (id) => linkedRecords(db, id);
const records = () => db.nodes.filter((n) => n.source).sort((a, b) =>
  (b.date || "").localeCompare(a.date || "")
);
async function api(path, body) {
  const res = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
  const d = await res.json();
  if (!res.ok) throw Error(d.error || "Request failed.");
  return d;
}
function note(msg) {
  const t = document.querySelector("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 4300);
}
// The menu a choice was made from. The next popup gets an arrow back to it.
let backTo = "";
// Buttons end a popup at the bottom right, the main one last. A popup whose buttons already let you out has no X.
const footer = (...buttons) => '<div class="popupfoot">' + buttons.join("") + "</div>";
const done = () => footer(doneButton());
function modal(title, html, back = backTo) {
  backTo = "";
  delete dialog.dataset.here;
  const closes = /class="btn primary donebtn"|data-decline/.test(html);
  dialog.innerHTML = '<div class="dialoghead">' + (back ? iconButton("Back", "dialogBack", "back", back).replace('class="iconbtn"', 'class="iconbtn dialogback"') : "") + "<h2>" + esc(title) + "</h2>" +
    (closes ? "" : iconButton("Close", "close", "close")) + "</div>" + html + (html.includes("formsubmit") ? "" : '<p class="error" role="alert"></p>');
  if (!dialog.open) dialog.showModal();
}
async function reload() {
  db = await api("state");
  if (!s.page) {
    s.page = db.demo ? "Health map" : "Records";
    s.recordSource = "";
  }
  if (!s.activeProblem) s.activeProblem = localStorage.getItem(problemStorageKey());
  const savedYear = Number(sessionStorage.getItem(yearStorageKey()));
  s.year = savedYear >= firstMapYear() && savedYear < new Date().getFullYear() ? savedYear : null;
  s.problemIds = (s.problemIds ?? problems().slice(0, 1).map((n) => n.id)).filter((id) =>
    ["problem", "condition"].includes(node(id)?.kind)
  );
  draw();
}
function go(page, source = "") {
  s.page = page;
  s.recordSource = source;
  if (page === "Records") setRecordsUrl();
  else if (new URLSearchParams(location.search).has("source")) history.replaceState(null, "", "/");
  s.search = "";
  s.full = false;
  document.body.classList.remove("drawer");
  draw();
  window.scrollTo(0, 0);
  if (page === "Records") showRecordSource(source);
}
function showRecordSource(source) {
  const section = document.getElementById("records-" + (["paper", "imaging"].includes(source) ? "files" : source));
  if (section && section !== document.querySelector(".records-source")) section.scrollIntoView();
}
function setRecordsUrl() {
  history.replaceState(null, "", "/?" + new URLSearchParams({ source: s.recordSource || "all" }));
}
function navItem(name) {
  const active = s.page === name;
  return '<button class="navitem' + (active ? ' on' : '') + '"' + (active ? ' aria-current="page"' : '') + ' data-act="page" data-val="' +
    name + '" title="' + name + '">' + icon(nav[name], 17) + name + '</button>';
}
function row(n, inVisit) {
  const result = !n.reportType && ["test", "treatment", "background"].includes(n.kind) && n.text !== n.title ? n.text : "";
  const subtitle = inVisit === true ? orderDetails(n) || result || n.author : [sourceName(n), n.author].filter(Boolean).join(" · ");
  const relationship = n.placedByPatient ? "Placed by you · " + sourceName(n) :
    n.viaNote ? "Referenced in visit note: " + n.viaNote : n.viaRequest ? "Linked to order: " + n.viaRequest : "";
  const link = inVisit === true && relationship ? '<small class="order-link">' + esc(relationship) + '</small>' : "";
  return '<button class="recordrow" data-act="record" data-val="' + esc(n.id) + '">' + boxicon(n.kind) +
    "<span><strong>" + esc(n.title) + "</strong><small>" + esc(subtitle) +
    "</small>" + link + "</span><time>" + fmt(n.date, true) + "</time>" + icon("next", 14) + "</button>";
}
function visitRecordRow(record) {
  const contents = row(record, true);
  if (!s.editRecordLinks || !canPlaceRecord(record)) return contents;
  return '<div class="editable-visit-record"><button type="button" class="record-move" draggable="true"' +
    ' data-act="placeRecord" data-val="' + esc(record.id) + '" aria-label="Move ' + esc(record.title) +
    ' to a visit" title="Drag to a visit, or click to choose">' + icon("grip", 17) + '</button>' + contents + '</div>';
}
function orderDetails(record, withIntent = true) {
  if (record.resourceType !== "ServiceRequest") return "";
  const requestedFor = record.requestedFor?.slice(0, 10);
  const label = requestedFor?.length === 10 ? fmt(requestedFor, true) : requestedFor;
  return [withIntent && record.requestIntent, record.requestStatus, label && "Requested for " + label].filter(Boolean).join(" · ");
}
function draw() {
  stopCamera();
  stopDragging?.();
  const name = db.patient, initials = name.split(" ").map((x) => x[0]).join("").slice(0, 2);
  const workspace = db.demo ? "Sample workspace" : "Personal workspace";
  const wordmark = '<img src="/mark.svg" width="36" height="36" alt=""><span>throughline</span>';
  root.innerHTML =
    '<aside id="sidebar"><div class="brand">' + wordmark + '</div><nav aria-label="Main navigation">' +
    navItem("Health map") +
    ["Timeline", "My journal", "Visit briefs", "Wrapped"].map(navItem).join("") +
    '<hr>' + navItem("Records") + '</nav><div class="asidebottom"><button class="profile" ' +
    'data-act="workspace" aria-label="' + esc(name) + ', ' + workspace + '"><span class="avatar">' + esc(initials) +
    "</span><span><b>" + esc(name) + "</b><small>" + workspace +
    "</small></span>" + icon("down", 14) + '</button></div></aside><button class="navscrim" data-act="menu" tabindex="-1" aria-label="Close navigation"></button><div class="main">' + (db.demo ? "" : gatherUi.banner()) + '<header class="mobilebar"><div>' +
    '<button class="iconbtn" data-act="menu" aria-controls="sidebar" aria-expanded="' + document.body.classList.contains("drawer") +
    '" aria-label="Navigation">' + icon("menu", 20) + '</button><span class="mobilewordmark">throughline</span></div>' +
    action(workspace, "workspace", "", "workspacelink") + '</header><main' + (s.page === "Health map" ? "" : ' class="reading"') + '><div class="pageheading"><h1>' + esc(s.page) + "</h1>" +
    (s.page === "Records" ? recordActions() :
      s.page === "Timeline" ? '<div class="pageactions">' +
        action(s.editRecordLinks ? "Done" : "Edit links", "editRecordLinks", s.editRecordLinks ? "check" : "pen") +
        action("Add entry", "entry", "plus", "btn primary") + '</div>' :
      action("Add entry", "entry", "plus", s.page === "Health map" ? "btn" : "btn primary")) +
    "</div>" + pageContent() + "</main></div>";
  bindMapDragging();
  drawOutline();
}
function bindMapDragging() {
  const svg = root.querySelector("#canvas");
  stopDragging = svg ? enableDragging(svg, s) : null;
  if (svg) paintCamera();
}
const mapRoots = () => mapDb.nodes.filter(n => ["problem", "condition"].includes(n.kind));
function problemPicker() {
  const choices = mapRoots(), count = mapIds.length;
  const value = s.allNodes ? "All problems" : count === 1 ? node(mapIds[0]).title : count ? count + " selected" : "Choose problems";
  return '<div class="mapfilters"><details data-picker="main" class="picker"><summary><span>My problems</span><strong>' +
    esc(value) + "</strong>" + icon("down", 14) + '</summary><div class="pickerlist">' +
    '<div class="pickeractions">' + action("All nodes", "allnodes", "map", "textbtn") +
      action("Clear", "clearproblems", "", "textbtn") + "</div>" +
    choices.map(n => '<label><input type="checkbox" value="' + esc(n.id) + '" ' +
      (mapIds.includes(n.id) ? "checked" : "") + "><span>" + esc(n.title) +
      (resolvedAt(n, s.year) ? ' <small>Resolved</small>' : '') + "</span></label>").join("") +
    action("Add a problem", "newproblem", "plus", "textbtn") + '</div></details>' +
    '<label class="resolvedfilter"><input type="checkbox" id="showresolved" ' +
    (s.showResolved ? "checked" : "") + '>Show resolved</label></div>';
}
function yearStorageKey() {
  return "throughline.mapYear." + (db.demo ? "sample" : "personal");
}
function problemStorageKey() {
  return "throughline.focusProblem." + (db.demo ? "sample" : "personal");
}
function firstMapYear() {
  return [...db.nodes.flatMap(n => [n.date, n.resolvedOn]), ...db.edges.map(e => e.enteredAt)]
    .reduce((first, date) => /^\d{4}/.test(date || "") ? Math.min(first, Number(date.slice(0, 4))) : first,
      new Date().getFullYear());
}
function yearTimeline() {
  if (!db.nodes.some(n => n.date)) return "";
  const present = new Date().getFullYear();
  const first = firstMapYear();
  const value = s.year ?? present;
  const label = s.year ? String(s.year) : "Present";
  const stops = present - first <= 5 ? Array.from({ length: present - first + 1 }, (_, i) => first + i) : [first, present];
  return '<div class="yeartimeline"><div><label for="mapyear">Timeline</label><output for="mapyear" id="yearvalue">' +
    label + '</output></div><div class="yeartrack">' +
    '<input id="mapyear" type="range" min="' + Math.min(first, present - 1) + '" max="' + present +
    '" value="' + value + '" step="1" aria-valuetext="' + label + '"' + (first === present ? ' disabled' : '') + '>' +
    '<div class="yearends" aria-hidden="true">' + stops.map(y => '<span>' + (y === present ? "Present" : y) +
      '</span>').join("") + '</div></div><select id="careperiod" aria-label="Care period">' +
    [[0, "All time"], [1, "Last year"], [2, "Last 2 years"], [5, "Last 5 years"]].map(([value, title]) =>
      '<option value="' + value + '"' + (s.period === value ? " selected" : "") + '>' + title + '</option>').join("") + '</select></div>';

}
function mapHistory(id) {
  return linkedRecords(mapDb, id).filter((n) =>
    graph.evidence.has(n.id) && (n.kind !== "problem" || mapIds.includes(n.id))
  );
}
function areaPicker() {
  const areas = db.nodes.filter((n) => n.kind === "system");
  return '<label class="areapicker">Body or care area<select id="bodyarea"><option value="">All linked areas</option>' +
    ["Body systems", "Care areas"].map((group) =>
      '<optgroup label="' + group + '">' +
      areas.filter((n) => (n.group || "Body systems") === group).sort((a, b) =>
        a.title.localeCompare(b.title)
      ).map((n) =>
        '<option value="' + esc(n.id) + '" ' + (s.system === n.id ? "selected" : "") + ">" +
        esc(n.title + " — " + n.text) + "</option>"
      ).join("") + "</optgroup>"
    ).join("") + "</select></label>";
}
function mapPage() {
  const {plot, footer, detail} = mapPanel();
  return '<div class="mapworkspace' + (s.full ? " full" : "") + '"><div class="explorer' +
    (detail ? '' : ' emptygraph') + '"><section class="mapcard"><div class="mapplot">' + plot + '</div>' +
    yearTimeline() + footer + '</section>' + detail + '</div></div>';
}
function mapPanel() {
  mapDb = snapshot(db, s.year, s.showResolved);
  const choices = mapRoots();
  mapIds = s.allNodes ? choices.map(n => n.id) : s.problemIds.filter(id => choices.some(n => n.id === id));
  if (!mapIds.length && !s.explicitSelection && choices.length && !s.singleRecord) mapIds = [choices[0].id];
  graph = filteredMap(mapDb, { ...s, problemIds: mapIds });
  graph = inCareWindow(graph, [...mapIds, s.system, s.singleRecord], s.period, s.year ? s.year + "-12-31" : today(),
    s.allNodes ? (branchFocused() ? [s.activeProblem] : []) : mapIds);
  branches = problemBranches(mapDb, graph, mapIds);
  if (!branches.has(s.activeProblem)) {
    const candidates = graph.nodes.filter(n => branches.has(n.id));
    const visitDates = new Map();
    for (const n of candidates) {
      const branch = branches.get(n.id);
      visitDates.set(n.id, graph.nodes.reduce((latest, v) =>
        v.kind === "visit" && branch.has(v.id) && v.date > latest ? v.date : latest, ""));
    }
    candidates.sort((a, b) => visitDates.get(b.id).localeCompare(visitDates.get(a.id)) ||
      (b.date || "").localeCompare(a.date || ""));
    s.activeProblem = candidates[0]?.id;
  }
  const has = (id) => graph.nodes.some((n) => n.id === id);
  s.focus = (s.view === "systems" && ((has(s.system) && s.system) || graph.nodes.find((n) => n.kind === "system")?.id)) ||
    (has(s.singleRecord) && s.singleRecord) || mapIds.find(has) || graph.nodes[0]?.id;
  if (!has(s.selected)) s.selected = s.view === "problems" && s.activeProblem ? s.activeProblem : s.focus;
  const selectedEdge = graph.edges.find(e => e.id === s.edge);
  if (!selectedEdge) s.edge = null;
  const targets = selectedEdge ? [selectedEdge.from, selectedEdge.to] : has(s.selected) ? [s.selected] : [];
  mapFocus = s.view === "problems" ? focusBranch(graph, branches, targets, s.activeProblem, () => {
    const dated = snapshot(db, s.year, true);
    const hidden = dated.nodes.filter(n => resolvedAt(n, s.year) && !s.showResolved);
    return problemBranches(dated, {nodes: hidden}, hidden.map(n => n.id));
  }) : null;
  const canvas = graph.nodes.length
    ? renderMap(graph, s)
    : '<div class="mapempty"><h2>' +
      (s.period ? 'No matching records in this period' : s.year ? 'No matching records through ' + s.year : s.system ? 'No links to this area yet' : 'Choose a problem to start') +
      '</h2><p>' + (s.period ? 'Choose a longer period below the graph.' : s.year ? 'Choose a different problem or year.' : 'Choose problems above or add one in your own words.') +
      '</p>' + (s.period ? '' : s.year ? action("Return to present", "year", "", "btn") :
        s.system ? action("All linked areas", "allareas", "", "btn") :
        choices.length ? action("Select all problems", "allproblems", "", "btn") : action("Add a problem", "newproblem", "plus", "btn")) + '</div>';
  const plot = problemPicker() +
    '<div class="cardbar"><div class="perspectives">' +
    action("Problems", "perspective", "map", s.view === "problems" ? "active" : "", "problems") +
    action("Body systems", "perspective", "systems", s.view === "systems" ? "active" : "", "systems") +
    "</div>" + iconButton(s.full ? "Exit expanded map" : "Expand map", "expand", "expand") + "</div>" +
    (s.view === "systems" ? areaPicker() : "") + '<div class="maparea">' + canvas + "</div>";
  const footer = graph.nodes.length ? '<div class="mapfooter"><div class="linekey">' +
    '<span class="focusindicator" hidden></span>' +
    (graph.edges.some(isExploratory) ? '<span class="exploredkey"><i></i>Explanation explored</span>' : '') +
      '</div><div class="maptools">' + iconButton("Zoom out", "zoom", "minus", "-1") +
      '<span>' + Math.round(s.zoom*100) + '%</span>' + iconButton("Zoom in", "zoom", "plus", "1") +
      iconButton("Reset map","fit","fit") + '</div></div>' : '';
  return { plot, footer, detail: graph.nodes.length ? details() : "" };
}
function pageContent() {
  if (s.page === "Health map") return mapPage();
  if (s.page === "Timeline") return timelinePage();
  if (s.page === "Records") return recordsPage();
  if (s.page === "Visit briefs") {
    return '<section class="listcard"><h2>Your problems</h2>' + (problems().map((n) =>
      '<div class="listline">' + boxicon("problem") + "<div><b>" + esc(n.title) + "</b><small>" +
      countLabel(related(n.id).length, "linked source record") + "</small></div>" +
      action("Edit brief", "brief", "pen", "btn", n.id) + "</div>"
    ).join("") || "<p>Add a problem in your journal to prepare a brief.</p>") +
      '</section><section class="listcard"><h2>Shared links</h2>' + (db.shares.map((x) =>
        '<div class="listline"><div><b>' + esc(x.title) + "</b><small>" + (x.revoked
          ? "Revoked"
          : new Date(x.expires) <= new Date()
          ? "Expired"
          : "Expires " + fmt(x.expires, true)) +
        "</small></div>" + (!x.revoked && new Date(x.expires) > new Date()
          ? action("Revoke link", "revoke", "", "btn", x.id)
          : "") +
        "</div>"
      ).join("") || "<p>No briefs shared yet.</p>") + "</section>";
  }
  return '<section class="listcard"><div class="sectionhead"><h2>Private drafts</h2>' +
    action("Try synthetic transcript", "scribe", "spark", "btn") + "</div>" +
    (db.drafts.map((d) => action("Review draft · " + fmt(d.created), "draft", "note", "btn", d.id)).join("") ||
      "<p>Review and approve a draft before adding it to your journal.</p>") + "</section>" +
    '<section class="listcard"><div class="sectionhead"><h2>My entries</h2>' +
    '<input id="search" type="search" aria-label="Search history" placeholder="Search history" value="' +
    esc(s.search) + '"></div><div id="results">' + journalRows() + "</div></section>";
}
function journalRows() {
  return records().filter((n) =>
    n.source === "journal" &&
    [n.title, n.text, n.author, sourceName(n)].join(" ").toLowerCase().includes(s.search.toLowerCase())
  ).map(row).join("") || "<p>No matching records.</p>";
}
function timelinePage() {
  const entries = records();
  const sources = new Map(entries.map((n) => [n.source, sourceName(n)]));
  const types = new Map(entries.map((n) => [n.kind, kinds[n.kind] || n.kind]));
  const select = (key, label, all, choices) => '<label>' + label + '<select data-timeline-filter="' + key + '">' +
    options([{ id: "", title: all }, ...[...choices].map(([id, title]) => ({ id, title })).sort((a, b) =>
      a.title.localeCompare(b.title)
    )], s.timeline[key]) + "</select></label>";
  const result = timelineResults(entries);
  const { mine, diagnoses } = timelineProblems();
  const group = (label, items) => items.length ? '<optgroup label="' + label + '">' + options(items, s.timeline.problem) + '</optgroup>' : "";
  return (s.editRecordLinks ? '<p class="record-edit-hint">Drag a record’s handle onto a visit, or click the handle to choose.</p>' : '') +
    '<section class="records-source' + (s.editRecordLinks ? ' editing-records' : '') + '"><div class="timelinehead"><div class="timelinefilters">' +
    '<label>Problem<select data-timeline-filter="problem"><option value="">All problems</option>' +
    group("My problems", mine) + group("Diagnoses in my records", diagnoses) + '</select></label>' +
    select("source", "Source", "All sources", sources) + select("kind", "Record type", "All types", types) +
    '<label>Search<input type="search" placeholder="Title, text, or clinician" data-timeline-filter="search" value="' +
    esc(s.timeline.search) + '"></label>' +
    '<label class="timeline-by">Group by<select data-timeline-filter="group">' + options([
      { id: "", title: "Nothing" }, { id: "clinician", title: "Clinician" }, { id: "specialty", title: "Specialty" },
    ], s.timeline.group) + '</select></label></div><div class="timeline-summary"><p id="timeline-count" role="status">' +
    esc(result.summary) + '</p><button type="button" class="textbtn" id="timeline-clear" data-act="clearTimeline"' +
    (timelineChanged() ? "" : " hidden") + '>Clear</button></div></div><div id="results">' + result.html + "</div></section>";
}
const timelineChanged = () => Object.values(s.timeline).some(value => value.trim());
function timelineProblems() {
  const mine = problems().map(n => ({ id: n.id, title: n.title, problem: n.id }));
  const known = new Set(mine.map(({ title }) => title.trim().toLowerCase())), diagnoses = [];
  const named = db.nodes.flatMap(n => n.kind === "condition" ? n.title === "Condition" ? [] : [n.title] : n.kind === "visit" ? [...n.reasons || [], ...n.diagnoses || []] : []);
  for (const title of named.sort((a, b) => a.localeCompare(b))) {
    const key = title.trim().toLowerCase();
    if (!key || known.has(key)) continue;
    known.add(key);
    diagnoses.push({ id: "=" + key, title });
  }
  return { mine: mine.sort((a, b) => a.title.localeCompare(b.title)), diagnoses };
}
function timelineResults(entries) {
  recordPanels.clear();
  const { problem, group, source, kind, search } = s.timeline;
  const { mine: myProblems, diagnoses } = timelineProblems();
  const chosen = [...myProblems, ...diagnoses].find(({ id }) => id === problem);
  const about = chosen && problemRecords(db, { id: chosen.problem, title: chosen.title });
  const query = search.trim().toLowerCase();
  const match = n => (!source || n.source === source) && (!kind || n.kind === kind) &&
    [n.title, n.text, n.fullText?.text, n.author, ...n.clinicians || [], sourceName(n)].join(" ").toLowerCase().includes(query);
  const all = visitEntries(recordHistories().flatMap(({ key, source, visits, referenced }) => [...visits,
    ...referenced.map(({ id, display, records }) => ({ visit: { id, title: display || "Visit", source: key, kind: "visit", referenceOnly: true }, records })),
  ].map(entry => ({ ...entry, source }))));
  const inVisit = new Set(all.flatMap(({ visit, records }) => [visit.id, ...records.map(n => n.id)]));
  const visits = all.filter(({ visit, records }) => [visit, ...records].some(match) &&
    (!about || [visit, ...records].some(n => about.has(n.id))));
  const others = entries.filter(n => !inVisit.has(n.id) && match(n) && (!about || about.has(n.id)));
  const mine = others.filter(n => n.source === "journal"), loose = others.filter(n => n.source !== "journal");
  const list = html => '<div class="sourcevisits">' + html + '</div>';
  const heading = label => '<h3 class="timeline-group">' + esc(label) + '</h3>';
  const day = ({ visit }) => (visit.encounterStart || visit.date || "").slice(0, 10);
  const arranged = group
    ? visitGroups(visits, group).map(([label, items]) => heading(label ||
        (group === "specialty" ? "Specialty or department not listed" : "Clinician not listed")) + list(items.map(visitCard).join(""))).join("") +
      (mine.length ? heading("My entries") + list(mine.map(entryCard).join("")) : "")
    : list([...visits.map(entry => ({ day: day(entry), html: () => visitCard(entry) })), ...mine.map(n => ({ day: n.date || "", html: () => entryCard(n) }))]
        .sort((a, b) => b.day.localeCompare(a.day)).map(item => item.html()).join(""));
  const unlinked = loose.length ? recordPanel("unlinked", '<span>Not linked to a visit</span><small>' + loose.length +
    '</small><span class="visit-chevron">' + icon("next", 16) + '</span>', () => groupedVisitRecords(loose, null), "unlinked-records") : "";
  const found = visits.length + others.length;
  return {
    summary: [countLabel(visits.length, "visit"), mine.length && mine.length + (mine.length === 1 ? " entry" : " entries") + " of mine",
      chosen && "about " + chosen.title, "newest first" + (group ? " within each " + group : "")].filter(Boolean).join(" · "),
    html: found ? arranged + unlinked : '<p class="records-empty">' + (entries.length ? "Nothing matches these filters."
      : "Your visits will appear here after you connect a source or add an entry.") + "</p>",
  };
}
function entryCard(n) {
  return '<button type="button" class="sourcevisit timeline-entry" data-act="record" data-val="' + esc(n.id) + '"><span class="visit-row">' +
    visitDate(n.date) + '<span class="visit-copy"><span class="visittitle"><strong>' + esc(n.title) + '</strong>' + tag(n) + '</span>' +
    (n.text && n.text !== n.title ? '<small class="visitmeta">' + esc(n.text) + '</small>' : "") + '</span><span></span>' +
    '<span class="visit-chevron">' + icon("next", 16) + '</span></span></button>';
}
function connections(id) {
  const edges = graph.edges.filter((e) => e.from === id || e.to === id);
  if (!edges.length) return "";
  return '<details class="connection-list">' + disclosure("Connections (" + edges.length + ")") +
    edges.map((e) =>
      '<button data-edge="' + esc(e.id) + '"><small>' + esc(e.label) + "</small>" +
      esc(node(e.from === id ? e.to : e.from).title) + "</button>"
    ).join("") + "</details>";
}
function details() {
  const n = node(s.selected),
    edge = db.edges.find((e) => e.id === s.edge),
    r = edge ? node(edge.evidence) : n;
  if (edge) {
    return '<section class="detail"><div class="detailtop">' + icon("link", 15) +
      'Connection details</div><div class="detailbody"><h2 tabindex="-1">' + esc(edge.label) + "</h2><p>" +
      esc(node(edge.from).title) + " → " + esc(node(edge.to).title) + '</p><div class="inset"><b>' +
      esc(r.author) + "</b><small>" + fmt(r.date, true) + " · " + esc(sourceName(r)) + "</small><p>" +
      esc(r.text) + "</p></div>" + (edge.enteredBy
        ? "<p>Link added by " + esc(edge.enteredBy) + " · " + esc(edge.annotation) + "</p>"
        : "") +
      action("Open source", "record", "external", "btn", r.id) + '</div><div class="detailfoot">' +
      action("Back to selected node", "backnode", "back", "btn wide") + "</div></section>";
  }
  const hist = mapHistory(n.id),
    visibleHistory = s.tab === "History"
      ? hist.filter((x) =>
        x.kind !== "document" ||
        !hist.some((v) => v.kind === "visit" && v.date === x.date && v.author === x.author)
      )
      : hist;
  return '<section class="detail"><div class="detailbody"><div class="tags">' + tag(n) +
    (resolvedAt(n, s.year) ? '<span class="resolvedtag">Resolved' + (n.resolvedOn ? ' · ' + esc(n.resolvedOn) : '') + '</span>' : '') +
    '</div><h2 tabindex="-1">' +
    esc(n.title) +
    "</h2>" +
    (n.kind === "problem"
      ? "<blockquote>“" + esc(n.text) + "”</blockquote>"
      : '<p class="nodetext">' + esc(n.text) + "</p>") +
    '<div class="detailtabs">' +
    ["History", "Sources"].map((k) =>
      action(k, "tab", k === "History" ? "clock" : "folder", s.tab === k ? "sel" : "", k)
    ).join("") + '</div><div class="detailhistory">' +
    (visibleHistory.slice(0, 3).map((x) =>
      '<button data-act="record" data-val="' + esc(x.id) + '"><i class="histdot ' + x.kind + '"></i><small>' +
      esc(s.tab === "History" ? fmt(x.date, true) : sourceName(x)) + "</small><b>" + esc(x.title) +
      "</b><span>" + esc(s.tab === "History" ? x.author : fmt(x.date, true)) + "</span></button>"
    ).join("") || "<p>No linked history yet.</p>") + "</div>" +
    (hist.length > 3 ? action("All " + hist.length + " records", "history", "arrow", "textbtn", n.id) : "") +
    connections(n.id) + (n.kind === "problem" && !s.year ? action(n.resolvedOn ? "Edit resolution date" : "Mark resolved", "resolution", "", "textbtn", n.id) : "") + '</div><div class="detailfoot">' +
    (n.kind === "problem"
      ? action("Prepare visit brief", "brief", "brief", "btn primary wide", n.id)
      : n.source
      ? action("Open source record", "record", "folder", "btn wide", n.id)
      : action("View linked records", "history", "clock", "btn wide", n.id)) +
    "</div></section>";
}
function recordSources() {
  const sources = Object.entries(db.sources);
  if (db.nodes.some(n => n.source === "journal" && n.kind === "visit")) sources.push(["journal", { name: "Added by me" }]);
  if (db.nodes.some(n => n.source === "paper")) sources.push(["paper", { name: "Imported files" }]);
  if (db.nodes.some(n => n.source === "imaging")) sources.push(["imaging", { name: "Imported files" }]);
  return sources;
}
const syncDay = source => new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(new Date(source.lastSync));
const refreshedDay = key => db.refreshedAt?.[key] ? syncDay({ lastSync: db.refreshedAt[key] }) : "";
const lastRefreshed = () => Object.values(db.sources).filter(source => source.vendor && source.lastSync).sort((a, b) => b.lastSync.localeCompare(a.lastSync))[0];
function recordActions() {
  // The page is only as fresh as its stalest health system.
  const oldest = Object.values(db.refreshedAt || {}).filter(Boolean).sort()[0];
  return '<div class="recordactions">' + (db.demo ? '<small>Sample records</small>' : oldest ? '<small>Last refreshed ' + syncDay({ lastSync: oldest }) + '</small>' : "") +
    '<div class="pageactions">' + action("Add Data", "addData", "plus", "btn primary") + action("Refresh data", "gather", "refresh") + '</div></div>';
}
const recordHistories = () => recordSourceOrder(recordSources().map(([key, source]) => ({ key, source, ...sourceVisits(db, key) })));
const fileLabels = {
  Encounter: "Visits", DocumentReference: "Notes and documents", DiagnosticReport: "Reports", Observation: "Vital signs, labs and other observations",
  Condition: "Conditions", MedicationRequest: "Medication orders", ServiceRequest: "Orders and referrals", Other: "Other files",
  Procedure: "Procedures and surgeries", Immunization: "Vaccines", AllergyIntolerance: "Allergies", FamilyMemberHistory: "Family history",
  MedicationDispense: "Pharmacy fills", CarePlan: "Care plans", Goal: "Goals", CareTeam: "Care team", Device: "Implants and devices",
  QuestionnaireResponse: "Questionnaires", Appointment: "Appointments",
};
const searchLabels = {
  "Condition · problem-list-item": "Problem list", "Condition · encounter-diagnosis": "Visit diagnoses", "Condition · medical-history": "Medical history",
  "Condition · reason-for-visit": "Reasons for visit", "DiagnosticReport · LAB": "Lab reports", "DiagnosticReport · RAD": "Imaging",
  "Observation · laboratory": "Lab values", "Observation · vital-signs": "Vital signs",
  "Observation · imaging": "Imaging findings", "Observation · genomics": "Genetic findings", "Observation · social-history": "Social history",
  "Observation · survey": "Assessments", "Observation · functional-mental-status": "Daily activities", "Observation · obstetrics-gynecology": "OB/GYN history",
  "Observation · external-results": "Results from other hospitals", "Observation · external-vital-signs": "Vital signs from other hospitals",
  "Condition · health-concern": "Health concerns", "Condition · infection": "Infections", "Condition · genomics": "Genetic conditions",
  "Condition · external-problem-list-item": "Problems from other hospitals", "Condition · external-encounter-diagnosis": "Diagnoses from other hospitals",
  "DiagnosticReport · LP29708-2": "Heart reports", "DiagnosticReport · LP7839-6": "Pathology reports",
  "DiagnosticReport · external-diagnosticreport": "Reports from other hospitals",
  "DocumentReference · type=11502-2": "Written lab reports", "DocumentReference · imaging-result": "Written imaging reports",
  "DocumentReference · external-clinical-note": "Notes from other hospitals", "DocumentReference · document-information": "Scanned documents",
  "DocumentReference · correspondence": "Letters",
  "CarePlan · 38717003": "Long-term care plans", "CarePlan · 734163000": "Visit care plans", "CarePlan · 736271009": "Outpatient care plans",
};
// Epic's own names for the APIs behind each search. One without a name here covers several of them.
const epicApis = {
  Encounter: "Patient Chart", MedicationRequest: "Signed Medication Order", ServiceRequest: "Orders",
  "Observation · vital-signs": "Vital Signs", "Observation · laboratory": "Labs", "Observation · genomics": "Genomics",
  "Observation · social-history": "Social History", "Observation · survey": "Assessments",
  "Observation · functional-mental-status": "Activities of Daily Living", "Observation · obstetrics-gynecology": "Obstetrics and Gynecology",
  "Observation · external-results": "Outside Record Results", "Observation · external-vital-signs": "Outside Record Vital Signs",
  "Condition · problem-list-item": "Problems", "Condition · encounter-diagnosis": "Encounter Diagnosis", "Condition · medical-history": "Medical History",
  "Condition · reason-for-visit": "Reason for Visit", "Condition · health-concern": "Health Concerns", "Condition · infection": "Infection",
  "Condition · genomics": "Genomics", "Condition · external-problem-list-item": "Outside Record Problems",
  "Condition · external-encounter-diagnosis": "Outside Record Encounter Diagnosis",
  "DiagnosticReport · LAB": "Results", "DiagnosticReport · RAD": "Results", "DiagnosticReport · LP29708-2": "Results",
  "DiagnosticReport · LP7839-6": "Results", "DiagnosticReport · external-diagnosticreport": "Outside Record Results",
  "DocumentReference · clinical-note": "Clinical Notes", "DocumentReference · type=11502-2": "Labs", "DocumentReference · imaging-result": "Radiology Results",
  "DocumentReference · external-clinical-note": "Outside Record - Clinical Notes", "DocumentReference · document-information": "Document Information",
  "DocumentReference · correspondence": "Correspondences",
  "CarePlan · 38717003": "Longitudinal", "CarePlan · 736271009": "Outpatient",
};
const lookupLabels = {
  "Referenced visits": "Visits other records mention", "Referenced results": "Results that reports mention",
  "Referenced orders and referrals": "Orders other records mention",
};
function apiName(key, { name, type }) {
  if (lookupLabels[name]) return type + ".Read";
  const [, category] = name.split(" · "), epic = (db.sources[key]?.platform || key) === "epic" && epicApis[name];
  return type + ".Search" + (epic ? " (" + epic + ")" : category ? " · " + category : "");
}
const searchLabel = name => lookupLabels[name] || searchLabels[name] || fileLabels[name.split(" · ")[0]] || name;
const refusal = text => /\b403\b/.test(text) ? "Access denied by the source (403)." : /\b400\b/.test(text) ? "The source rejected the request (400)." :
  (text.match(/incomplete \((.*)\)/)?.[1] || text).replace(/^./, letter => letter.toUpperCase()).replace(/\.?$/, ".");
// What the patient added by hand, in one place: scans, then everything else.
function importedFiles() {
  const imaging = receivedFiles(db, "imaging"), paper = receivedFiles(db, "paper");
  const part = (name, { calls }) => ({ name, type: "Other", result: "", reason: "", files: calls.flatMap(({ files }) => files), missing: calls.flatMap(({ missing }) => missing) });
  return { total: imaging.total + paper.total, partial: new Map([...imaging.partial, ...paper.partial]), unshared: [], calls: [part("Imaging", imaging), part("Records", paper)] };
}
function recordsPage() {
  recordPanels.clear();
  const sources = recordHistories().filter(({ key }) => !["journal", "paper", "imaging"].includes(key)).map(item => ({ ...item, received: receivedFiles(db, item.key) }))
    .filter(({ source, received }) => !source.manual || received.total);
  const imported = importedFiles();
  if (imported.total) sources.push({ key: "files", source: { name: "Imported files" }, received: imported });
  const nextColor = rowColors(sources.reduce((sum, { received }) => sum + received.calls.length, 0));
  if (!sources.length) return '<div class="records-start"><p>Add the hospitals and clinics you have been to. Each one needs your portal sign-in to import.</p>' +
    '<div class="formactions">' + action("Add Data", "addData", "plus", "btn primary") + '</div></div>' + requestsUi.section();
  return '<div class="records-layout"><div>' + requestsUi.section() + '<div class="records-by-source">' + sources.map(item => sourceSection(item, nextColor)).join("") +
    '</div></div><nav class="outline" aria-label="Sources"></nav></div>';
}
// The outline follows the headings on the page. A health system's name goes to it. Its arrow, or its name once
// you are there, opens its list. Lists stay the way the patient left them.
const openedOutlines = new Set();
const outlineParts = () => [...root.querySelectorAll(".records-source, .records-source .apicall")];
function drawOutline() {
  const nav = root.querySelector(".outline");
  if (!nav) return;
  const groups = [];
  let heading = "";
  outlineParts().forEach((part, i) => {
    const name = esc(part.querySelector("h2, h3").textContent);
    const button = '<button type="button" data-act="outline" data-val="' + i + '">' + name + '</button>';
    if (part.matches(".apicall")) {
      const { group } = part.dataset;
      groups.at(-1).parts.push((group && group !== heading ? '<li class="outline-group">' + esc(group) + "</li>" : "") + "<li>" + button + "</li>");
      heading = group;
    }
    else groups.push({ open: openedOutlines.has(part.id), parts: [], button: part.querySelector(".apicall") ? '<div class="outline-system">' + button + '<button type="button" data-act="outlineToggle" data-val="' + i +
      '" aria-expanded="' + openedOutlines.has(part.id) + '" aria-label="Sections in ' + name + '">' + icon("next", 12) + '</button></div>' : button });
  });
  nav.innerHTML = "<h2>Sources</h2><ul>" + groups.map(({ button, parts, open }) => "<li" + (open ? ' class="open"' : "") + ">" + button + (parts.length ? "<ul>" + parts.join("") + "</ul>" : "") + "</li>").join("") + "</ul>";
  followOutline();
}
function toggleOutline(at) {
  const toggle = root.querySelector('.outline [data-act="outlineToggle"][data-val="' + at + '"]');
  if (!toggle) return;
  const open = toggle.closest("li").classList.toggle("open"), { id } = outlineParts()[at];
  toggle.setAttribute("aria-expanded", String(open));
  if (open) openedOutlines.add(id); else openedOutlines.delete(id);
}
// The end of the page cannot scroll far enough to tell its last sections apart, so the one that was clicked counts.
let clickedPart = -1;
function followOutline() {
  const nav = root.querySelector(".outline");
  if (!nav?.offsetParent) return;
  const parts = outlineParts(), atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  if (!atEnd) clickedPart = -1;
  const at = atEnd ? parts[clickedPart] ? clickedPart : parts.length - 1 : Math.max(0, parts.findLastIndex(part => part.getBoundingClientRect().top <= 90));
  const current = nav.querySelector('[data-act="outline"][data-val="' + at + '"]');
  if (!current || current.hasAttribute("aria-current")) return;
  const previous = nav.querySelector("[aria-current]"), group = current.closest(".outline > ul > li");
  previous?.removeAttribute("aria-current");
  current.setAttribute("aria-current", "true");
  // A long outline scrolls by itself, without moving the page.
  nav.scrollTop = (current.offsetParent ? current : group).offsetTop - nav.clientHeight / 2;
}
window.addEventListener("scroll", followOutline, { passive: true });
window.addEventListener("resize", followOutline);
const cardLimit = 8;
// Every row gets a color no other row on the page has. Even steps around the color wheel keep them apart,
// three depths separate the closest hues, and the stride puts unlike colors next to each other.
function rowColors(total) {
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  let stride = Math.max(1, Math.round(total * 0.38));
  while (gcd(stride, total) > 1) stride++;
  let row = 0;
  return () => {
    const slot = row++ * stride % total;
    // The wheel wraps, so its last step must not share a depth with its first.
    const depth = total % 3 === 1 && slot === total - 1 ? 1 : slot % 3;
    return '" data-depth="' + depth + '" style="--hue:' + (slot * 360 / total).toFixed(1);
  };
}
const addedByHand = file => ["scan", "imaging"].includes(file.kind);
function fileCard(file, gaps) {
  const text = file.text && file.text !== file.title ? file.text : "";
  const documents = (file.attachments || []).filter(a => a.available).length;
  const lost = gaps && (gaps.length && gaps.every(gap => gap.absent) ? (db.sources[file.source]?.vendor || "The source") + " sent this with nothing inside it."
    : gaps.length ? gaps.map(gap => gap.title).join(" and ") + " not received. " + [...new Set(gaps.map(gap => refusal(gap.reason)))].join(" ")
    : "The source marked this report final, but there is no result or file inside it.");
  // Repeated orders share a title. The visit each one came from tells them apart.
  const order = file.resourceType === "ServiceRequest" && [file.encounterReferences?.[0]?.display, orderDetails(file)].filter(Boolean).join(" · ");
  const from = file.parent && db.sources[file.source] ? "Done at " + db.sources[file.source].name : "";
  const detail = lost || [from, order || text].filter(Boolean).join(" · ") || (documents ? countLabel(documents, "file") : "") || file.author;
  return '<button type="button" class="filecard" data-act="record" data-val="' + esc(file.id) + '"><span class="filecard-top"><time>' + fmt(file.date, true) +
    '</time>' + recordTags(file, gaps) + '</span><strong>' + esc(file.title) + '</strong>' +
    (detail ? '<small>' + esc(detail.slice(0, 200)) + '</small>' : "") + '</button>';
}
function missingCard({ display, mentions }, type) {
  const noun = type === "Encounter" ? "Visit" : "Order or referral";
  return '<div class="filecard absent"><span class="filecard-top">' + arrivalTag("missing", "Not received") + '</span><strong>' + esc(display || noun) +
    '</strong><small>' + countLabel(mentions, "record") + (mentions === 1 ? " mentions it" : " mention it") + '</small></div>';
}
// Access denied can mean the whole record type was never granted, or that the source refused these particular records.
function whyRefused(source, { type, result, reason, missing }) {
  const vendor = source.vendor || "The source";
  const said = reason || missing.find(item => item.reason)?.reason;
  const quote = said ? " " + vendor + "’s answer: “" + said + "”" : "";
  if (!/\b403\b/.test(result) || !source.granted) return refusal(result) + quote;
  return (source.granted.includes(type) ? vendor + " gave Throughline access to " + type + " records, but refused " + (missing.length ? "these." : "this search.")
    : vendor + " didn’t give Throughline access to " + type + " records when you signed in.") + quote;
}
const moreCardsLabel = (open, total) => '<strong data-total="' + total + '">' + (open ? icon("minus", 16) + "Show fewer" : "Expand all " + total + icon("plus", 16)) + '</strong>';
function moreCards(panel) {
  const button = document.querySelector('[data-act="moreCards"][data-val="' + CSS.escape(panel) + '"]'), open = !openRecordPanels.has(panel);
  if (open) {
    openRecordPanels.add(panel);
    button.insertAdjacentHTML("beforebegin", recordPanels.get(panel)());
  } else {
    openRecordPanels.delete(panel);
    button.parentElement.querySelector(".filecards-rest")?.remove();
  }
  button.setAttribute("aria-expanded", open);
  button.innerHTML = moreCardsLabel(open, button.querySelector("strong").dataset.total);
  button.scrollIntoView({ block: "nearest" });
}
function callSection(key, call, partial, color, group) {
  const { name, type, files, missing, result } = call;
  // Incomplete records come first, so a gap is never behind "Show all".
  const ordered = [...files.filter(file => partial.has(file.id)), ...files.filter(file => !partial.has(file.id))];
  const cards = list => list.map(file => fileCard(file, partial.get(file.id))).join("");
  const refused = result.includes("incomplete");
  const note = refused ? whyRefused(db.sources[key], call) : "";
  // The last card opens the rest. It would save nothing in place of a single record.
  const limit = ordered.length > cardLimit + 1 ? cardLimit : ordered.length, rest = ordered.slice(limit);
  const panel = "files-" + key + "-" + name, open = openRecordPanels.has(panel);
  if (rest.length) recordPanels.set(panel, () => '<div class="filecards-rest">' + cards(rest) + '</div>');
  return '<section class="apicall' + color + '" data-group="' + esc(group) + '"><div class="apicall-head"><h3>' + esc(searchLabel(name)) + (files.length ? " (" + files.length + ")" : "") + '</h3>' + (db.sources[key] && (!files.length || files.some(file => !addedByHand(file) && file.parent !== key)) ? '<code>' + esc(apiName(key, call)) + '</code>' : "") + '<p>' +
    (missing.length ? arrivalTag("missing", missing.length + " not received") : refused ? (files.length ? arrivalTag("partial", "Partial") : arrivalTag("missing", "Not received")) : "") + '</p></div><div class="apicall-body">' +
    (note ? '<p class="apicall-note">' + esc(note) + '</p>' : "") +
    (ordered.length || missing.length ? '<div class="filecards">' + cards(ordered.slice(0, limit)) +
      missing.map(item => missingCard(item, type)).join("") + (rest.length ? (open ? recordPanels.get(panel)() : "") +
      '<button type="button" class="filecard more" data-act="moreCards" data-val="' + esc(panel) + '" aria-expanded="' + open + '">' + moreCardsLabel(open, files.length) + '</button>' : "") + '</div>' : "") + '</div></section>';
}
// The source refused these to the patient's login. Say so once, with what did arrive in their place.
const unsharedNouns = { Encounter: "Visit", ServiceRequest: "Order" };
function unsharedSection(source, unshared, grouped) {
  if (!unshared.length) return "";
  const vendor = source.vendor || "The source";
  const total = unshared.reduce((sum, { count = 1 }) => sum + count, 0);
  const card = ({ type, display, mentions, count, search }) => {
    const noun = unsharedNouns[type] || "Record";
    const [title, detail] = search ? [searchLabel(search), "All of it"] : count ? [countLabel(count, "detailed finding"), "The result they belong to is here and names each one"] :
      [display || noun, noun + " details. " + countLabel(mentions, "record") + " from it " + (mentions === 1 ? "is" : "are") + " here"];
    return '<div class="filecard absent"><strong>' + esc(title) + '</strong><small>' + esc(detail) + '</small></div>';
  };
  return '<section class="apicall" data-group="' + (grouped ? "Not shared" : "") + '"><div class="apicall-head"><h3>Refused by ' + esc(vendor) + ' (' + total + ')</h3><code>' + esc(vendor + " refused to share these particular records saying “" + unshared[0].reason + "”") + '</code></div><div class="apicall-body">' +
    '<div class="filecards">' + unshared.map(card).join("") + '</div></div></section>';
}
function sourceSection({ key, source, received }, nextColor) {
  const { partial, calls, unshared } = received;
  // A short list reads fine without headings.
  const grouped = calls.length > 4;
  const span = key !== "files" && recordSpan(calls.flatMap(({ files }) => files), today());
  const month = date => date.length < 7 ? date : new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(date.slice(0, 7) + "-01"));
  const refreshed = !db.demo && refreshedDay(key);
  const about = [key === "files" && "Open a file to choose where it is filed", db.places?.[key] && { place: db.places[key] }, span && [...new Set(span.map(month))].join(" – ")].filter(Boolean).map(part => part.place ? '<span class="place">' + esc(part.place) + "</span>" : "<span>" + esc(part) + "</span>").join(" ");
  const groups = new Map();
  const place = (group, row) => row && groups.set(group, [...groups.get(group) || [], row]);
  for (const call of calls) place(grouped ? call.group : "", callSection(key, call, partial, nextColor(), grouped ? call.group : ""));
  place(grouped ? "Not shared" : "", unsharedSection(source, unshared, grouped));
  return '<section class="records-source" id="records-' + key + '"><div class="records-source-head"><div>' +
    '<h2>' + esc(source.name) + '</h2>' + (about ? '<p>' + about + '</p>' : '') + '</div>' + (refreshed ? '<small class="refreshed">Last refreshed ' + esc(refreshed) + '</small>' : "") + (source.vendor && !source.lastSync ? '<div class="formactions">' + (source.platform ? action("Remove", "healthSystemRemove", "", "textbtn", key) : "") +
      '<button type="button" class="btn" data-act="connect" data-val="' + esc(key) + '" aria-label="Connect ' + esc(source.name) + '">Connect</button></div>' : "") + '</div>' +
    [...groups].map(([group, rows]) => '<div class="recordrows">' + (group ? '<h3 class="recordgroup">' + esc(group) + '</h3>' : "") + rows.join("") + '</div>').join("") + '</section>';
}
function recordPanel(id, summary, details, className, open = openRecordPanels.has(id)) {
  recordPanels.set(id, details);
  return '<details class="' + className + '" data-record-panel="' + esc(id) + '"' + (open ? " open" : "") +
    '><summary>' + summary + '</summary><div class="visitdetails"' + (open ? ' data-loaded="true"' : '') + '>' +
    (open ? details() : "") + '</div></details>';
}
const dataChoices = [
  ["healthSystem", "system", "Health System", "Sign in to a portal and import your records"],
  ["importData", "folder", "Import Data", "Scans, paper records or a past visit"],
  ["recordRequests", "request", "Request Records by Letter", "For anything a portal doesn’t share"],
];
const importChoices = [
  ["imaging", "imaging", "Scans", "X-rays, CTs and MRIs from a disc, folder or ZIP"],
  ["scan", "document", "Paper Record", "A PDF or photo of a report or letter"],
  ["outsideVisit", "visit", "Past Visit", "Type in a visit no portal has"],
];
const choiceList = (choices) => '<ul class="datachoices">' + choices.map(([act, ico, name, detail]) => '<li><button type="button" data-act="' + act + '" data-val="">' +
  (ico ? icon(ico, 20) : "") + '<span><strong>' + esc(name) + '</strong><small>' + esc(detail) + '</small></span></button></li>').join("") + '</ul>';
function choiceMenu(title, choices, here, back, footer = "") {
  modal(title, choiceList(choices) + footer, back);
  dialog.dataset.here = here;
}
const addData = () => choiceMenu("Add Data", dataChoices, "addData");
const importData = () => choiceMenu("Import Data", importChoices, "importData", "addData");
// throughline reads two records systems. Epic signs in at each hospital. athenahealth signs in once and lists every practice's chart.
const epicChoice = (name) => ["epicSearch", "", name, "Find your hospital and sign in"];
const athenaChoice = (name, detail) => ["connectAthena", "", name, detail];
function addHealthSystem() {
  choiceMenu("Add a health system", [epicChoice("Epic MyChart"), athenaChoice("athenahealth", "Sign in once, then choose the chart at each practice")], "healthSystem", "addData",
    '<p class="meta choicefoot">Somewhere else? ' + action("Add your records another way", "addData", "", "textbtn") + '.</p>');
}
function epicSearch() {
  modal("Find your Epic hospital", field("healthsystem", "Search by hospital, clinic or city",
    '<input id="healthsystem" type="search" autocomplete="off" autofocus data-platform="epic" placeholder="St. Jude Children’s Research Hospital" aria-describedby="healthsystem-count">') +
    '<p id="healthsystem-count" class="meta" role="status"></p><ul id="healthsystem-results" class="healthsystems"></ul>', "healthSystem");
  dialog.dataset.here = "epicSearch";
  document.querySelector("#healthsystem").focus();
  // The list takes a second to open. Start before the first letter.
  api("health-systems?platform=epic&q=").catch((error) => note(error.message));
  findHealthSystems("").catch((error) => note(error.message));
}
let systemSearch = 0;
async function findHealthSystems(query) {
  const turn = ++systemSearch, typed = query.trim().length > 1;
  await new Promise((resolve) => setTimeout(resolve, 150));
  if (turn !== systemSearch) return;
  const status = document.querySelector("#healthsystem-count");
  if (typed) status?.replaceChildren("Searching…");
  let found = [];
  const platform = document.querySelector("#healthsystem")?.dataset.platform || "";
  try {
    // The search runs in throughline itself. If it stops answering, say so instead of searching forever.
    if (typed) found = await Promise.race([api("health-systems?platform=" + platform + "&q=" + encodeURIComponent(query)),
      new Promise((_, reject) => setTimeout(() => reject(Error("timeout")), 15000))]);
  } catch {
    if (turn !== systemSearch || !status?.isConnected) return;
    document.querySelector("#healthsystem-results").innerHTML = "";
    status.textContent = "The search didn’t answer. Check that throughline is still running, then type again.";
    return;
  }
  const list = document.querySelector("#healthsystem-results");
  // Typing can outrun a search, and the dialog can close. Show only the latest answer.
  if (turn !== systemSearch || !list) return;
  // In test mode, Epic's sandbox comes first, so the whole Connect path can be tried with a test patient.
  const test = platform === "epic" && db.sandbox && db.sources.epic;
  // One button goes all the way to the portal's sign-in.
  list.innerHTML = (test ? '<li><div><strong>' + esc(test.name) + '</strong><small>Epic test system · sign in with a sandbox test patient</small></div>' +
    '<button type="button" class="btn primary" data-act="connect" data-val="epic" aria-label="Connect ' + esc(test.name) + '">Connect</button></li>' : "") + found.map((item) => '<li><div><strong>' + esc(item.name) + '</strong><small>' +
    esc([item.match, item.place, item.locations > 1 && item.locations.toLocaleString("en-US") + " locations"].filter(Boolean).join(" · ")) + '</small></div>' +
    (db.sources[item.id]?.lastSync ? '<span class="meta">Connected</span>' : '<button type="button" class="btn primary" data-act="healthSystemConnect" data-val="' + esc(JSON.stringify([item.id, item.name])) +
      '" aria-label="Connect ' + esc(item.name) + '">Connect</button>') + '</li>').join("");
  status.textContent = !typed ? (query.trim() ? "Type at least two letters." : "")
    : !found.length ? "No matches. Try fewer words, or the name on your portal." : found.length.toLocaleString("en-US") + (found.length === 1 ? " match" : " matches");
}
// The report for a scan, and the scans for a report.
const scansFor = id => db.edges.filter(e => e.label === "images for" && e.to === id).map(e => node(e.from)).filter(Boolean);
function viewScan(scan, label = "View images") {
  if (!scan.imaging?.images) return "";
  if (!db.viewer.installed) return action(label, "viewerMissing", "imaging", "btn");
  const list = encodeURIComponent("/scans/" + encodeURIComponent(scan.imaging.uid) + ".json");
  return '<a class="btn" target="_blank" rel="noopener" href="' + esc(location.protocol + "//" + location.hostname + ":" + db.viewer.port + "/viewer?url=" + list) + '">' +
    icon("imaging", 16) + esc(label) + '</a>';
}
let scanImport = null;
function dropScanImport() {
  const run = scanImport;
  scanImport = null;
  if (run?.id) api("imaging-cancel", { id: run.id }).catch(() => {});
}
// Where a file came from: a source in the list, or a new one named here.
function sourceField(chosen = "", own = false, { label = "Hospital or clinic it came from", first = own ? ["scan", "The hospital named on each scan"] : ["", "Choose one"], except, existing = false } = {}) {
  const sources = Object.entries(db.sources).filter(([id]) => id !== except);
  if (!sources.length && !first[0] && !existing) chosen = "new";
  return '<div class="sourcepick">' + field("site", label, '<select id="site" name="site" required><option value="' + first[0] + '">' + first[1] + '</option>' +
    sources.map(([id, source]) => '<option value="' + esc(id) + '"' + (id === chosen ? " selected" : "") + '>' + esc(source.name) + '</option>').join("") +
    (existing ? "" : '<option value="new"' + (chosen === "new" ? " selected" : "") + '>Add a new source…</option>') + '</select>') +
    (existing ? "" : '<div class="newsource">' + field("siteName", "Name of the new source", input("siteName", "", "text", false)) + '</div>') + '</div>';
}
// Any record can move to another hospital, such as the clinic that ordered a scan done somewhere else.
const canMove = n => n.source && n.source !== "journal" && !["problem", "system"].includes(n.kind);
function filedUnder(n) {
  const placed = db.sources[n.source], label = "Health system";
  if (!Object.keys(db.sources).some(id => id !== n.source)) return "";
  return '<form data-form="moveRecord" class="filedunder"><input type="hidden" name="id" value="' + esc(n.id) + '">' +
    (placed ? sourceField(n.parent, false, { label, first: ["none", esc(placed.name)], except: n.source, existing: true }) : sourceField("", false, { label, existing: true })) +
    '<div class="filedunder-save">' + (n.orderedBy && placed?.manual ? '<label class="linkall"><input type="checkbox" name="everyOrder" value="yes" checked><span>Do the same for everything ordered by ' + esc(n.orderedBy) + '</span></label>' : "") +
    '<button class="btn primary" type="submit">Save</button></div></form>';
}
// Nothing to save until another hospital is picked.
document.addEventListener("change", e => {
  if (e.target.name === "site") e.target.closest(".filedunder")?.classList.add("changed");
});
function addScans() {
  dropScanImport();
  modal("Add scans", '<div class="scandrop" data-scandrop><p>Drop a ZIP, a folder or a disc here.</p><div class="formactions">' +
    '<label class="btn">Choose files or a ZIP<input type="file" multiple data-scanfiles></label>' +
    '<label class="btn">Choose a folder or disc<input type="file" webkitdirectory data-scanfiles></label></div></div>' +
    '<p class="meta">For X-rays, CTs, MRIs, ultrasounds and other scans in DICOM format, as hospitals give them out. The original files are copied to this computer and sent nowhere.</p>');
}
const dicomStart = async (file) => {
  const bytes = new Uint8Array(await file.slice(0, 132).arrayBuffer()), word = (from, length) => String.fromCharCode(...bytes.slice(from, from + length));
  return word(128, 4) === "DICM" || word(0, 2) === "PK";
};
// A dropped folder arrives as a tree. Read every level.
async function droppedFiles(items) {
  const files = [], walk = async (entry) => {
    if (entry.isFile) return void files.push(await new Promise((resolve, reject) => entry.file(resolve, reject)));
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) return;
      for (const child of batch) await walk(child);
    }
  };
  // The browser empties the list after the drop, so take everything before waiting.
  const dropped = [...items].filter(item => item.kind === "file").map(item => item.webkitGetAsEntry?.() || item.getAsFile());
  for (const item of dropped) if (item instanceof File) files.push(item); else if (item) await walk(item);
  return files;
}
async function sendScans(files) {
  const run = scanImport = {};
  // Closing the window, or starting again, stops this import and clears its files.
  const current = () => scanImport === run && dialog.open && dialog.querySelector("[data-scanprogress]");
  modal("Adding scans", '<p role="status" data-scanprogress>Looking for scans…</p><progress class="scanprogress" max="1" value="0" aria-label="Progress"></progress>');
  try {
    const { id } = await api("imaging-start", {});
    run.id = id;
    const queue = [];
    let ignored = 0;
    for (const file of files) if (await dicomStart(file)) queue.push(file); else ignored++;
    const total = queue.length;
    if (!total) throw Error("No scans found in there. Choose the whole disc or folder, or the ZIP the hospital gave you.");
    let done = 0;
    const worker = async () => {
      for (let file; current() && (file = queue.shift());) {
        const res = await fetch("/api/imaging-file?id=" + encodeURIComponent(id), { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
        const found = await res.json();
        if (!res.ok) throw Error(found.error || "A file could not be read.");
        done++;
        if (!current()) return;
        dialog.querySelector("progress").value = done / total;
        dialog.querySelector("[data-scanprogress]").textContent = total === 1 ? "Reading the files…" : done.toLocaleString("en-US") + " of " + total.toLocaleString("en-US") + " files read";
      }
    };
    if (total === 1) dialog.querySelector("[data-scanprogress]").textContent = "Reading the files. A large ZIP can take a few minutes…";
    await Promise.all([1, 2, 3, 4].map(worker));
    if (!current()) return;
    reviewScans(id, await api("imaging?id=" + encodeURIComponent(id)));
  } catch (error) {
    if (!current()) return;
    addScans();
    dialog.querySelector(".error").textContent = error.message;
  } finally {
    // The window can close before the import has a number to cancel.
    if (run.id && scanImport !== run) api("imaging-cancel", { id: run.id }).catch(() => {});
  }
}
function reviewScans(id, { studies, unreadable }) {
  if (!studies.length) throw Error("No scans could be read from those files.");
  modal("Check your scans", form("imaging", '<input type="hidden" name="id" value="' + esc(id) + '"><ul class="scanlist">' + studies.map((study, i) => {
    const known = study.choices.some(choice => choice.id === study.report);
    return '<li><label class="scanpick"><input type="checkbox" name="pick" value="' + i + '"' + (study.otherPerson ? "" : " checked") + '><span><strong>' + esc(study.title) + '</strong><small>' +
      esc([study.date ? fmt(study.date, true) : "No date", study.type, study.images ? countLabel(study.images, "image") : "No pictures", study.place].filter(Boolean).join(" · ")) + '</small>' +
      (study.patient ? '<small>Name on the scan: ' + esc(study.patient) + (study.birthDate ? ", born " + fmt(study.birthDate, true) : "") + '</small>' : "") + '</span></label>' +
      '<input type="hidden" name="uid" value="' + esc(study.uid) + '">' +
      (study.otherPerson ? '<p class="scanwarning">The birth date on this scan is different from yours. Only add it if it is yours.</p>' : "") +
      (study.saved ? '<p class="meta">Already saved. Any new images will be added to it.</p>' : "") +
      '<label>Report<select name="report"><option value="">No report linked</option>' + study.choices.map(choice => '<option value="' + esc(choice.id) + '"' +
        (known && choice.id === study.report ? " selected" : "") + '>' + esc([choice.title, choice.date && fmt(choice.date, true)].filter(Boolean).join(" · ")) + '</option>').join("") + '</select></label>' +
      (study.report && !study.saved ? '<p class="meta">' + (study.certain ? "Matched by its scan or order number." : "Same day and same kind of scan. Check that it is the right one.") + '</p>' : "") + '</li>';
  }).join("") + '</ul>' + (unreadable ? '<p class="scanwarning">' + countLabel(unreadable, "scan file") + ' could not be read and ' + (unreadable === 1 ? "was" : "were") + ' left out.</p>' : "") + sourceField("", studies.every(study => study.place || study.report || study.saved)), "Save scans"));
}
const visitSections = [
  ["Visit & notes", [["document", "Clinical notes"], ["condition", "Conditions"], ["other", "Other records"]]],
  ["Medications", [["treatment", "Medications, vaccines and surgeries"]]],
  ["Orders & results", [["request", "Referrals and orders"], ["visit", "Visits linked to an order"],
    ["imaging", "Imaging reports"], ["report", "Other reports"], ["test", "Measurements and tests"]]],
];
function groupedVisitRecords(records, visit) {
  const byKind = new Map(visitSections.flatMap(([, groups]) => groups.map(([key]) => [key, []])));
  for (const record of records) (byKind.get(record.reportType || record.kind) || byKind.get("other")).push(record);
  return visitSections.map(([title, groups], index) => {
    const lists = groups.map(([key, label]) => {
      const items = byKind.get(key);
      if (!items.length) return "";
      const rows = items.map(visitRecordRow).join("");
      if (items.length > 12) return '<details class="record-batch">' +
        disclosure(label + " <small>" + items.length + "</small>") + rows + '</details>';
      return '<div class="visitsubgroup"><h5>' + label + '</h5>' + rows + '</div>';
    }).join("");
    const original = visit && index === 0 ? action("Open visit record", "record", "folder", "textbtn", visit.id) : "";
    if (!lists && !original) return "";
    return '<section class="visitrecords"><h4>' + title + '</h4>' + original + lists + '</section>';
  }).join("");
}
const attachmentUrl = (id, index) => "/api/attachment?id=" + encodeURIComponent(id) + "&index=" + index;
function readableFile(record) {
  const files = record.attachments || [];
  const readable = files.flatMap((file, i) => file.available && /^text\/(html|plain)/.test(file.contentType) ? [i] : []);
  return readable.find(i => /impression/i.test(files[i].title)) ?? readable[0] ?? -1;
}
// The written words behind a record. Undefined means its file has not been read yet.
function writtenText(record) {
  if (record.text && record.text !== record.title) return record.text;
  const text = readableFile(record) < 0 ? "" : fileText.get(node(record.id));
  return text === "" ? linkedResults(record) : text;
}
// Some reports hold no words of their own. The source keeps them in the results the report links to.
function linkedResults(record) {
  const found = (record.resultReferences || []).map(({ id }) => db.nodes.find(n => n.id === id)).filter(n => n?.text && n.text !== n.title);
  return found.length === 1 ? found[0].text : found.map(n => n.title + ": " + n.text).join("\n");
}
async function readFile(record) {
  const index = readableFile(record), key = node(record.id);
  let text = "";
  try {
    const res = await fetch(attachmentUrl(record.id, index));
    if (res.ok) {
      text = await res.text();
      if (record.attachments[index].contentType.startsWith("text/html")) {
        const doc = new DOMParser().parseFromString(text, "text/html");
        doc.querySelectorAll("script, style, title").forEach(el => el.remove());
        const words = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_TEXT);
        while (words.nextNode()) words.currentNode.data = words.currentNode.data.replace(/\s+/g, " ");
        doc.querySelectorAll("td, th").forEach(el => el.after(" "));
        doc.querySelectorAll("br, p, div, li, tr, h1, h2, h3, h4, h5, h6").forEach(el => el.after("\n"));
        text = doc.documentElement.textContent;
      }
    }
  } catch { /* The link to the original stays available. */ }
  fileText.set(key, text.trim());
}
function visitExcerpt(record, noun, extra = "") {
  const text = writtenText(record), index = readableFile(record), files = record.attachments || [];
  const long = text?.length > 320;
  const other = files.findIndex(file => file.available);
  const link = index < 0 && other < 0 ? "" : '<a class="textbtn" target="_blank" rel="noopener" href="' +
    esc(attachmentUrl(record.id, index < 0 ? other : index)) + '">' +
    (long ? "Read the full " + noun : "Open the original") + icon("external", 14) + '</a>';
  if (text === undefined) return '<p class="visit-missing">Opening the ' + noun + '…</p>';
  if (text) return '<p class="' + (record.reportType || noun === "note" ? "visit-quote" : "visit-value") + '">' +
    esc(long ? text.slice(0, 600) : text) + '</p>' + link + extra;
  const blocked = files.find(file => !file.available);
  if (link) return link + extra;
  return '<p class="visit-missing">' + (blocked
    ? "The written " + noun + " didn’t come through." + (/\b403\b/.test(blocked.reason)
      ? " " + esc(db.sources[record.source]?.vendor || "The portal") + " blocked the file." : "")
    : ["scan", "imaging"].includes(record.kind) ? "Open it to see the scan." : "No written " + noun + " came with this record.") + '</p>' + extra;
}
function visitItem(record, visit, body) {
  const when = record.date && record.date !== visit?.date ? '<small>' + fmt(record.date, true) + '</small>' : "";
  return '<div class="visit-item"><button type="button" class="visit-open" data-act="record" data-val="' + esc(record.id) + '">' +
    esc(record.title) + '</button>' + when + body + '</div>';
}
const problemsAt = visitId => db.edges.filter(e => e.label === "discussed at" && e.to === visitId)
  .map(e => node(e.from)).filter(n => n?.kind === "problem");
function visitSummary(id, visit, records) {
  const { notes, results, plans, readings, complaints, diagnoses } = visitHighlights(records);
  const unread = [...notes, ...results].filter(record => writtenText(record) === undefined);
  if (unread.length) Promise.all(unread.map(readFile)).then(() => {
    const summary = document.querySelector('[data-visit-summary="' + CSS.escape(id) + '"]');
    if (summary) summary.innerHTML = visitSummary(id, visit, records);
  });
  const part = (title, html, main = false) => html ? '<section class="visit-part' + (main ? " main" : "") + '"><h4>' + title +
    '</h4><div>' + html + '</div></section>' : "";
  const more = (count, noun) => count > 0 ? action(countLabel(count, "more " + noun), "visitAll", "", "textbtn", id) : "";
  const limited = (items, noun, body) => items.slice(0, 6).map(record => visitItem(record, visit, body(record))).join("") +
    more(items.length - 6, noun);
  const missing = words => '<p class="visit-missing">' + words + '</p>';
  const documents = notes.filter(record => record.kind === "document")
    .sort((a, b) => (writtenText(b)?.length || 0) - (writtenText(a)?.length || 0));
  const sections = documents.map(record => ({ record, ...noteSections(writtenText(record) || "") }));
  const quote = key => {
    const found = sections.filter((entry, i) => entry[key] &&
      !sections.slice(0, i).some(earlier => earlier[key]?.includes(entry[key])));
    return found.slice(0, 2).map(({ record, [key]: words }) => '<p class="visit-quote">' + esc(words) + '</p>' +
      '<button type="button" class="visit-source" data-act="record" data-val="' + esc(record.id) + '">From ' +
      esc([record.title, record.author].filter(Boolean).join(" · ")) + '</button>').join("") + more(found.length - 2, "note");
  };
  const names = items => [...new Set(items)].map(title => '<p class="visit-value"><strong>' + esc(title) + '</strong></p>').join("");
  const listed = items => new Set(items.map(record => record.title.toLowerCase()));
  const extra = (items, records) => names((items || []).filter(title => !listed(records).has(title.toLowerCase())));
  const inNote = documents.length ? " The doctor’s note is below." : "";
  const story = db.visitStories?.[id] || {};
  const mine = key => story[key] ? '<p class="visit-value mine">' + esc(story[key]) + '</p><div class="visit-by">In my words ' +
    action("Edit", "visitStory", "", "textbtn", key + ":" + id) + '</div>' : "";
  const none = key => '<p class="visit-missing">None recorded.' + inNote + '</p>' +
    (visit ? action("Add it in my words", "visitStory", "plus", "textbtn", key + ":" + id) : "");
  const both = quote("both");
  const complaint = extra(visit?.reasons, complaints) + limited(complaints, "complaint", () => "") + quote("complaint") + mine("complaint");
  const diagnosis = extra(visit?.diagnoses, diagnoses) + limited(diagnoses, "diagnosis", () => "") + quote("diagnosis") + both + mine("diagnosis");
  const treatment = limited(plans, "item", record => {
    const order = orderDetails(record, false);
    const detail = order ? "Order · " + order : record.text !== record.title ? record.text : "";
    return detail ? '<p class="visit-value">' + esc(detail) + '</p>' : "";
  }) + quote("treatment") + (both ? missing("The note covers diagnosis and plan together, above.") : "") + mine("treatment");
  const tagged = problemsAt(id);
  const tags = visit ? tagged.map(tagProblem).join("") + action(tagged.length ? "Edit" : "Tag a problem", "visitStory", tagged.length ? "" : "plus", "textbtn", "problem:" + id) : "";
  const patientNotes = notes.filter(record => record.kind === "note");
  const visitText = !documents.length && visit?.text && visit.text !== visit.title ? '<p class="visit-quote">' + esc(visit.text) + '</p>' : "";
  const readingDates = [...new Set(readings.flatMap(reading => reading.dates))].sort();
  const readingNotes = [
    readingDates.some(date => date !== visit?.date) && "Dated " + [...new Set([readingDates[0], readingDates.at(-1)])].map(date => fmt(date, true)).join(" to ") + ".",
    readings.some(reading => reading.noted) && "Some came with notes. Open All records to read them.",
  ].filter(Boolean).join(" ");
  return part("My problem", tags && '<div class="visit-tags">' + tags + '</div>', true) +
    part("Complaint", complaint || none("complaint"), true) +
    part("Diagnosis", diagnosis || none("diagnosis"), true) +
    part("Treatment", treatment || none("treatment"), true) +
    part("Doctor’s note", documents.length ? visitItem(documents[0], visit, '<small>' + esc(documents[0].author) + '</small>' +
      visitExcerpt(documents[0], "note", more(documents.length - 1, "note"))) : "") +
    part("What happened", visitText) +
    part("My notes", limited(patientNotes, "note", record => visitExcerpt(record, "note"))) +
    part("Tests and imaging", limited(results, "result", record => visitExcerpt(record, record.reportType ? "report" : "result"))) +
    part("Readings", readings.length ? '<dl class="visit-readings">' + readings.map(({ label, values }) => '<div><dt>' + label +
      '</dt><dd>' + esc(values.slice(0, 3).join(", ")) + (values.length > 3 ? " and " + (values.length - 3) + " more" : "") + '</dd></div>').join("") +
      '</dl>' + (readingNotes ? missing(readingNotes) : "") : "");
}
function visitContents(id, visit, records) {
  const all = () => groupedVisitRecords(records, visit);
  if (s.editRecordLinks) return all();
  return '<div data-visit-summary="' + esc(id) + '">' + visitSummary(id, visit, records) + '</div>' + (records.length
    ? recordPanel("all-" + id, icon("next", 14) + '<span>All records (' + records.length + ')</span>', all, "visit-all")
    : visit ? action("Open visit record", "record", "folder", "textbtn", visit.id) : "");
}
const tagProblem = n => '<span class="tag problem">' + icon("problem", 13) + esc(n.title) + '</span>';
const storyFields = [
  ["complaint", "Complaint", "What I went in for"],
  ["diagnosis", "Diagnosis", "What they thought it was, even if they weren’t sure"],
  ["treatment", "Treatment", "What they did or told me to do"],
];
const storyInputs = (story = {}) => storyFields.map(([name, label, hint]) => field(name, label,
  '<textarea name="' + name + '" maxlength="2000" rows="2" placeholder="' + hint + '">' + esc(story[name]) + '</textarea>')).join("");
function editVisitStory(value) {
  const focus = value.slice(0, value.indexOf(":")), id = value.slice(focus.length + 1);
  const visit = node(id), tagged = new Set(problemsAt(id).map(n => n.id));
  const { records } = recordHistories().flatMap(({ visits }) => visits).find(entry => entry.visit.id === id);
  const { complaints, diagnoses } = visitHighlights(records);
  const known = new Set(problems().map(n => n.title.toLowerCase()));
  const suggested = [...new Set([...visit.reasons || [], ...visit.diagnoses || [], ...[...complaints, ...diagnoses].map(n => n.title)])]
    .filter(title => !known.has(title.toLowerCase()));
  const choices = (name, title, items) => items.length ? '<fieldset class="choices"><legend>' + title + '</legend>' +
    items.map(({ value, label, checked }) => '<label class="check"><input type="checkbox" name="' + name + '" value="' + esc(value) + '"' +
      (checked ? " checked" : "") + '>' + esc(label) + '</label>').join("") + '</fieldset>' : "";
  modal("My notes on this visit", '<p class="meta">' + esc([visit.title, visit.date && fmt(visit.date, true)].filter(Boolean).join(" · ")) + '</p>' +
    form("visitStory",
    '<input type="hidden" name="visitId" value="' + esc(id) + '">' +
    '<p>Tag every visit about the same problem, wherever you were seen.</p>' +
    choices("problem", "My problems", problems().filter(n => !resolvedAt(n) || tagged.has(n.id))
      .map(n => ({ value: n.id, label: n.title, checked: tagged.has(n.id) }))) +
    choices("newProblem", "From this visit", suggested.map(title => ({ value: title, label: title }))) +
    field("ownProblem", "New problem, in my words", '<input name="ownProblem" maxlength="140" placeholder="My lower back hurts">') +
    storyInputs(db.visitStories?.[id]), "Save"));
  if (focus !== "problem") dialog.querySelector('[name="' + focus + '"]').focus();
}
function visitDate(value) {
  const when = (value || "").slice(0, 10);
  const known = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(when) && Number.isFinite(Date.parse(when));
  if (!known) return '<span class="visitdate missing" aria-label="Date unavailable">—</span>';
  return '<time class="visitdate" datetime="' + when + '">' + new Intl.DateTimeFormat("en-US", {
    year: "numeric", ...(when.length >= 7 && { month: "short" }),
    ...(when.length === 10 && { day: "numeric" }), timeZone: "UTC",
  }).format(new Date(when)) + '</time>';
}
function visitCard({ visit, records, source, system, specialty, clinicians }) {
  const place = specialty || visit.department;
  const placeLabel = specialty ? specialty : place && `Department · ${place}`;
  const { group } = s.timeline;
  const oneSource = new Set(db.nodes.map(n => n.source).filter(key => key && key !== "journal")).size < 2;
  const metadata = [(visit.organization || !oneSource) && system, group !== "specialty" && placeLabel,
    (group === "clinician" ? clinicians.slice(1) : clinicians).join(", ")].filter(Boolean).join(" · ");
  const issue = [
    ["Visit reason", visit.reasons],
    ["Visit reason", records.filter(n => n.visitReason).map(n => n.title)],
    ["Visit diagnosis", visit.diagnoses],
    ["Diagnosis", records.filter(n => n.kind === "condition" && n.title !== "Condition").map(n => n.title)],
  ].find(([, values]) => values?.length);
  const issueNames = [...new Set(issue?.[1])];
  const issues = issue ? issue[0] + " · " + issueNames.join(", ") : "";
  const status = ["planned", "cancelled", "entered-in-error"].includes(visit.encounterStatus)
    ? '<small class="visitstatus">' + esc(visit.encounterStatus.replaceAll("-", " ")) + '</small>' : "";
  const title = visit.visitTypes?.at(-1) || visit.title;
  const spans = visit.recordsFrom && visit.recordsFrom !== visit.date;
  const when = spans ? '<span class="visitdate">' + fmt(visit.recordsFrom, true) + ' to<br>' + fmt(visit.date, true) + '</span>' : visitDate(visit.encounterStart || visit.date);
  const unsent = visit.referenceOnly ? (source.vendor || "The source") + (keptFromPatient(source.refusals?.[visit.id])
    ? " refused to share this visit’s own details, but its records are here." : " didn’t send this visit, only records that mention it.") +
    (visit.recordsFrom ? (spans ? " Dates are" : " Date is") + " from " + (records.length === 1 ? "that record." : "those records.") : "") : "";
  const summary = '<span class="visit-row">' + when +
    '<span class="visit-copy"><span class="visittitle"><strong>' + esc(title) + '</strong>' + status + problemsAt(visit.id).map(tagProblem).join("") + '</span>' +
    (metadata ? '<small class="visitmeta">' + esc(metadata) + '</small>' : "") +
    (issues ? '<span class="visitreason">' + esc(issues) + '</span>' : "") +
    (unsent ? '<small class="visitmeta">' + esc(unsent) + '</small>' : '') +
    '</span><span class="visit-count">' + (records.length ? records.length + (records.length === 1 ? " record" : " records") : "") +
    '</span><span class="visit-chevron">' + icon("next", 16) + '</span></span>';
  return recordPanel(visit.id, summary, () => visitContents(visit.id, visit.referenceOnly ? null : visit, records),
    "sourcevisit" + (visit.referenceOnly ? " referenced-visit" : ""));
}
function placedVisitLabel(visit, source) {
  return [visit.visitTypes?.at(-1) || visit.title, visit.date, visit.department, source].filter(Boolean).join(" · ");
}
function placeRecord(id) {
  const record = node(id);
  const current = db.visitPlacements?.[id];
  const choices = recordHistories().map(({ source, visits, referenced }) => {
    const targets = [...visits.map(({ visit }) => ({ id: visit.id, title: placedVisitLabel(visit) })),
      ...referenced.map(({ id, display, records }) => ({ id, title: `${display || "Visit"} · Date unavailable · ${records.length} records` }))];
    return targets.length ? '<optgroup label="' + esc(source.name) + '">' + options(targets, current?.visitId || "") + '</optgroup>' : "";
  }).join("");
  if (!choices) return modal("Place under a visit", "<p>Add or import a visit to link this record.</p>" + done());
  modal("Place under a visit", '<p class="meta">' + esc(record.title) + '</p>' + form("visitPlacement",
    '<input type="hidden" name="recordId" value="' + esc(id) + '">' +
    field("visitId", "Visit", '<select name="visitId" required><option value="">Choose a visit</option>' + choices + '</select>'),
    "Save link") + (current ? action("Restore source placement", "resetVisitPlacement", "", "textbtn", id) : ""));
}
async function saveVisitPlacement(recordId, visitId) {
  await api("visit-placement", { recordId, visitId });
  const target = visitId || "unlinked-" + node(recordId).source;
  openRecordPanels.add(target);
  if (dialog.open) dialog.close();
  await reload();
  const summary = document.querySelector('[data-record-panel="' + CSS.escape(target) + '"] > summary');
  if (summary) {
    summary.focus({ preventScroll: true });
    summary.scrollIntoView({ block: "nearest" });
  }
  note(visitId ? "Record placed under visit." : "Source placement restored.");
}
function options(items, val = "") {
  return items.map((n) =>
    '<option value="' + esc(n.id) + '" ' + (val === n.id ? "selected" : "") + ">" + esc(n.title) + "</option>"
  ).join("");
}
const field = (name, label, html) => "<label>" + esc(label) + html + "</label>";
const input = (name, value = "", type = "text", required = true) =>
  '<input name="' + name + '" type="' + type + '" value="' + esc(value) + '" ' +
  (required ? "required" : "") + ">";
const textarea = (name, value = "", required = true) =>
  '<textarea name="' + name + '" ' + (required ? "required" : "") + ">" + esc(value) + "</textarea>";
const problemSelect = () =>
  '<select name="problem"><option value="">No problem linked</option>' +
  options(problems(), node(s.selected)?.kind === "problem" ? s.selected : "") + "</select>";
const form = (kind, body, submit) =>
  '<form data-form="' + kind + '">' + body + '<div class="formsubmit"><p class="error" role="alert"></p><button class="btn primary" type="submit">' + esc(submit) +
  "</button></div></form>";
function requestIntegration(){
  modal("Request an integration",form("integration",
    '<p>Enter either a practice or hospital name, or the name of its records system. Leave out patient details.</p>'+
    field("name","Practice, hospital or EHR",'<input name="name" required maxlength="100" placeholder="e.g. My local PT clinic or Jane">')+
    '<p>This prototype saves requests on this computer only. Nothing is sent to a developer or clinic.</p>',"Save request locally")+
    (db.integrationRequests || []).map(request => '<p class="meta">' + esc(request.name) + ' · Request saved locally</p>').join(""))
}
function outsideVisit(){
  modal("Add a completed visit",form("entry",
    '<input type="hidden" name="kind" value="visit">' +
    field("title","Visit or practice",input("title")) +
    field("specialty","Specialty (optional)",input("specialty","","text",false)) +
    field("clinician","Clinician (optional)",'<input name="clinician" maxlength="120">') +
    field("date","Visit date",input("date",today(),"date").replace("<input", '<input max="' + today() + '"')) +
    field("mode","Visit type",'<select name="mode"><option value="">Unspecified</option><option>In person</option><option>Virtual</option></select>') +
    field("problem","Related problem",problemSelect()) +
    storyInputs() +
    field("text","What happened? (optional)",textarea("text","",false)) +
    '<label class="check"><input type="checkbox" required name="attended" value="yes">I attended this visit and it is missing from my timeline.</label>',"Save visit"));
}
function entry() {
  modal(
    "Add an entry",
    action("Add a completed visit", "outsideVisit", "plus", "btn") +
    form(
      "entry",
      field(
        "kind",
        "Entry type",
        '<select name="kind"><option value="note">Personal note</option><option value="problem">New problem in my words</option></select>',
      ) + field("title", "Title", input("title")) + field("text", "My account", textarea("text")) +
        field("date", "Date", input("date", today(), "date")) + '<div id="notefields">' +
        field("problem", "Related problem", problemSelect()) +
        field(
          "encounter",
          "Visit, if available",
          '<select name="encounter"><option value="">Link later</option>' +
            options(db.nodes.filter((n) => n.kind === "visit")) + "</select>",
        ) +
        field(
          "outcome",
          "How did it change?",
          '<select name="outcome"><option value="">Unrecorded</option><option>Improved</option><option>Unchanged</option><option>Worsened</option><option>Unsure</option></select>',
        ) +
        field(
          "feedback",
          "Would I see this clinician again? (private)",
          input("feedback", "", "text", false),
        ) + "</div>",
      "Save entry",
    ),
  );
}
const filing = n => (canMove(n) ? filedUnder(n) : "") + '<div class="rec-show">' + action("Show locally", "reveal", "folder", "btn", n.id) + action("Show on map", "locate", "map", "btn", n.id) + '</div>';
const recordUi = recordScreen({ state: () => db, node, modal, dialog, action, fmt, writtenText, readFile, attachmentUrl, scansFor, viewScan, sourceName, refusal, filing, readPaper: id => api("paper-text", { id }),
  openRequest: name => (db.recordRequests || []).some(r => !r.done && r.hospital.toLowerCase() === name.toLowerCase()) });
const record = id => recordUi.open(id);
function timelineVisit(id) {
  dialog.close();
  s.timeline = { ...defaultTimelineFilters };
  openRecordPanels.add(id);
  go("Timeline");
  const summary = document.querySelector('[data-record-panel="' + CSS.escape(id) + '"] > summary');
  summary?.focus({ preventScroll: true });
  summary?.scrollIntoView({ block: "start" });
}
const sectionNames = ["Why I’m here", "What we tried", "What happened", "What I still need answered"];
async function editBrief(id, keep = false) {
  briefId = id;
  if (!keep) brief = await api("brief?id=" + encodeURIComponent(id));
  modal(
    "Prepare visit brief",
    '<p class="meta">' + esc(node(id).title) + " · Patient-prepared</p>" + form(
      "brief",
      brief.map((v, i) =>
        field("s" + i, sectionNames[i], textarea("s" + i, v.text)) +
        v.refs.map((ref) =>
          '<button type="button" data-act="citation" data-val="' + esc(ref) + '" class="citation">' +
          icon("link", 12) + esc(node(ref)?.title) + "</button>"
        ).join("")
      ).join("") + '<div class="formactions">' + action("Whom could I see?", "nextcare", "compass", "btn") +
        action("Share selection", "share", "share", "btn") + "</div>",
      "Save brief",
    ),
  );
}
function capture() {
  dialog.querySelectorAll("textarea").forEach((t, i) => {
    if (brief[i]) brief[i].text = t.value;
  });
}
function shareForm() {
  capture();
  modal(
    "Share a brief",
    form(
      "share",
      "<p>Select the sections and source excerpts this person can read. Private clinician feedback stays in your journal.</p>" +
        brief.map((x, i) =>
          '<label class="check"><input type="checkbox" name="sections" value="' + i + '" checked>' +
          sectionNames[i] + "</label>"
        ).join("") + "<h3>Source excerpts</h3>" +
        related(briefId).map((n) =>
          '<label class="check"><input type="checkbox" name="refs" value="' + esc(n.id) + '" ' +
          (brief.some((x) => x.refs.includes(n.id)) ? "checked" : "") +
          ">" + esc(n.title) + "</label>"
        ).join("") +
        field(
          "days",
          "Link expires in",
          '<select name="days"><option value="1">1 day</option><option value="7" selected>7 days</option><option value="30">30 days</option></select>',
        ),
      "Create link",
    ),
  );
}
function focus(id) {
  if (resolvedAt(node(id), s.year)) s.showResolved = true;
  s.system = "";
  s.singleRecord = null;
  if (!filteredMap(db, s).nodes.some((n) => n.id === id)) {
    const owning = node(id)?.kind === "problem"
      ? node(id)
      : problems().find((p) => filteredMap(db, { ...s, problemIds: [p.id] }).nodes.some((n) => n.id === id));
    s.problemIds = owning ? [owning.id] : [];
    if (!owning) s.singleRecord = id;
  }
  s.selected = id;
  s.edge = s.anchor = null;
  resetCamera();
  go("Health map");
  if (branches.has(id)) frameProblem();
}
const requestsUi = requestScreens({ api, modal, form, field, input, textarea, action, fmt, note, reload, today, dialog, state: () => db });
const gatherUi = gatherScreens({ api, modal, iconButton, action, fmt, note, reload, dialog, state: () => db, confirmImport,
  requestRecords: (ids) => { go("Records"); requestsUi.actions.recordRequests(ids); }, importScans: () => addScans() });
async function confirmImport(key) {
  const p = await api("preview?key=" + encodeURIComponent(key));
  // A practice found through athenahealth's shared sign-in joins the list when the import is confirmed.
  go("Records", db.sources[p.source] ? p.source : "");
  // Confirm imports. Not me turns them down, and in a refresh moves on to the next health system.
  modal("Is this you?", form("confirm", "<p>The portal sent " + p.count.toLocaleString("en-US") + (p.count === 1 ? " record" : " records") + " for <strong>" + esc(p.name) + "</strong>" +
    (p.dob ? ", born " + esc(fmt(p.dob, true)) : "") + ". They will be added to " + esc(db.patient) + "’s records.</p>" +
    '<input type="hidden" name="key" value="' + esc(key) + '">', "Confirm"));
  const refreshing = db.gather && !db.gather.finished;
  dialog.querySelector('.formsubmit [type="submit"]').insertAdjacentHTML("beforebegin", action("Not me", refreshing ? "gatherSkip" : "close", "", "btn", refreshing ? p.source : "").replace("<button", '<button type="button" data-decline'));
  dialog.querySelector('.dialoghead [data-act="close"]')?.remove();
}
const paperUi = paperScreen({ modal, form, field, input, textarea, sourceField, problemSelect, dialog, fmt, state: () => db });
async function act(a, v) {
  if (Object.hasOwn(gatherUi.actions, a) && !db.demo) return gatherUi.actions[a](v);
  if (Object.hasOwn(requestsUi.actions, a) && !db.demo) return requestsUi.actions[a](v);
  if (a === "close") {
    dialog.close();
    return;
  }
  if (a === "page" && v === "Wrapped") {
    document.body.classList.remove("drawer");
    openWrapped(db, { timeline:()=>go("Timeline"), sources:()=>go("Records"), visit:outsideVisit, integration:requestIntegration, list:visits=>modal("Completed visits",visits.map(row).join("")), record });
    return;
  }
  if (a === "page") return go(v);
  if (a === "addData") return addData();
  if (a === "importData") return importData();
  if (a === "dialogBack") return act(v);
  if (a === "editRecordLinks") {
    s.editRecordLinks = !s.editRecordLinks;
    if (s.editRecordLinks) document.querySelectorAll(".unlinked-records").forEach(panel => openRecordPanels.add(panel.dataset.recordPanel));
    draw();
    document.querySelector('[data-act="editRecordLinks"]').focus({ preventScroll: true });
    return;
  }
  if (a === "visitStory") return editVisitStory(v);
  if (a === "visitAll") {
    const panel = document.querySelector('[data-record-panel="' + CSS.escape("all-" + v) + '"]');
    panel.open = true;
    panel.querySelector("summary").focus({ preventScroll: true });
    panel.scrollIntoView({ block: "nearest" });
    return;
  }
  if (a === "placeRecord") return placeRecord(v);
  if (a === "resetVisitPlacement") return saveVisitPlacement(v, "");
  if (a === "clearTimeline") {
    s.timeline = { ...defaultTimelineFilters };
    draw();
    document.querySelector('[data-timeline-filter="problem"]').focus({ preventScroll: true });
    return;
  }
  if (a === "menu") {
    const open = document.body.classList.toggle("drawer");
    const toggle = document.querySelector(".mobilebar [data-act=menu]");
    toggle.setAttribute("aria-expanded", String(open));
    (open ? document.querySelector(".navitem.on") : toggle).focus();
    return;
  }
  if (a === "year") {
    const slider = document.querySelector("#mapyear");
    if (slider) {
      slider.value = v || slider.max;
      scrubYear(slider);
      slider.focus({preventScroll: true});
    }
    return;
  }
  if (a === "resolution") {
    const n = node(v);
    modal("When did this resolve?", form("resolution", '<input type="hidden" name="id" value="' + esc(v) +
      '">' + field("date", "Resolution date", '<input type="date" name="date" min="' + esc(n.date) +
      '" max="' + today() + '" value="' + esc(n.resolvedOn || today()) + '" ' + (n.resolvedOn ? "" : "required") + '>') +
      (n.resolvedOn ? "<p>Clear the date to remove the resolved status.</p>" : ""), "Save"));
    return;
  }
  if (a === "outlineToggle") return toggleOutline(Number(v));
  if (a === "outline") {
    const part = outlineParts()[Number(v)], group = root.querySelector('.outline [data-act="outline"][data-val="' + v + '"]').closest(".outline > ul > li");
    const here = part.matches(".records-source") && group.querySelector("[aria-current]"), from = window.scrollY;
    clickedPart = Number(v);
    part.scrollIntoView();
    followOutline();
    // A click on the highlighted health system opens its list. It closes the list only when there was nowhere to scroll.
    if (here && (!group.classList.contains("open") || Math.abs(window.scrollY - from) < 2)) toggleOutline(Number(v));
    return;
  }
  if (a === "integration") return requestIntegration();
  if (a === "viewerMissing") return modal("Scan viewer not installed", "<p>Your scans are saved. To look at them, run <code>npm run viewer</code> in the throughline folder once, then reload this page.</p>" + done());
  if (a === "imaging" && !db.demo) return addScans();
  if (a === "healthSystem" && !db.demo) return addHealthSystem();
  if (a === "epicSearch" && !db.demo) return epicSearch();
  if (a === "healthSystemLetter" && !db.demo) {
    // The letter goes to the place the patient was looking for.
    const typed = document.querySelector("#healthsystem")?.value.trim() || "";
    await requestsUi.actions.recordRequests("[]");
    const others = dialog.querySelector("[name=others]");
    others.value = typed;
    others.focus();
    return;
  }
  if (a === "healthSystemConnect") {
    const [id, name] = JSON.parse(v);
    if (!db.sources[id]) {
      await api("health-system", { id, name });
      await reload();
    }
    return act("connect", id);
  }
  if (a === "healthSystemRemove") {
    await api("health-system-remove", { id: v });
    await reload();
    return note("Health system removed.");
  }
  if (a === "outsideVisit") return outsideVisit();
  if (a === "entry") return entry();
  if (a === "record") return record(v);
  if (a === "recordBack") return recordUi.back();
  if (a === "reveal") {
    const { file, together } = await api("show-file", { id: v });
    const foot = dialog.querySelector(".rec-foot"), said = foot?.querySelector(".rec-saved") || document.createElement("p");
    said.className = "meta rec-saved";
    said.setAttribute("role", "status");
    foot?.append(said);
    said.textContent = together ? "Opened the folder. This record is inside " + file + ", with your others." : "Opened " + file + ".";
    return;
  }
  if (a === "timelineVisit") return timelineVisit(v);
  if (a === "moreCards") return moreCards(v);
  if (a === "brief") return editBrief(v);
  if (a === "share") return shareForm();
  if (a === "citation") {
    capture();
    record(v);
    dialog.querySelector(".dialoghead").insertAdjacentHTML(
      "afterend",
      action("Return to brief", "resumeBrief", "brief", "textbtn"),
    );
    return;
  }
  if (a === "resumeBrief") return editBrief(briefId, true);
  if (a === "raw") {
    const x = await api("source?id=" + encodeURIComponent(v));
    modal("Original FHIR record", "<pre>" + esc(JSON.stringify(x, null, 2)) + "</pre>" + done());
    return;
  }
  if (a === "locate" || a === "focus") {
    if (a === "locate") {
      const date = node(v)?.date;
      if (s.year && (!date || Number(date.slice(0, 4)) > s.year)) {
        s.year = null;
        sessionStorage.removeItem(yearStorageKey());
      }
      s.period = 0;
    }
    dialog.close();
    focus(v);
    return;
  }
  if (a === "perspective") {
    if (s.view === v) return;
    if (v === "problems" && node(s.selected)?.kind === "system") {
      const neighbors = graph.edges.filter(e => e.from === s.selected || e.to === s.selected)
        .map(e => node(e.from === s.selected ? e.to : e.from));
      s.selected = neighbors.find(n => n.kind === "visit")?.id || neighbors.find(n => n.kind !== "system")?.id;
    }
    const pos = s.positions?.[s.selected];
    s.anchor = pos && { id: s.selected, x: pos[0], y: pos[1] };
    s.view = v;
    s.system = "";
    s.edge = null;
  }
  if (a === "newproblem") {
    entry();
    dialog.querySelector('[name="kind"]').value = "problem";
    dialog.querySelector("#notefields").hidden = true;
    dialog.querySelector('[name="title"]').focus();
    return;
  }
  if (a === "allareas") s.system = "";
  if (a === "allnodes") {
    s.allNodes = true;
    s.system = "";
    s.singleRecord = s.anchor = s.edge = null;
    resetCamera();
    draw();
    document.querySelector(".picker summary").focus();
    return;
  }
  if (a === "allproblems" || a === "clearproblems") {
    changeProblems(a === "allproblems" ? mapRoots().map((n) => n.id) : []);
    return;
  }
  if (a === "backnode") s.edge = null;
  if (a === "tab") s.tab = v;
  if (a === "fit") {
    s.manual = s.anchor = null;
    resetCamera();
  }
  if (a === "zoom") return zoomMap(Number(v) > 0 ? 1.22 : 1 / 1.22);
  if (a === "expand") s.full = !s.full;
  if (a === "history") {
    modal("Linked history", (mapHistory(v).map(row).join("") || "<p>No linked records yet.</p>") + done());
    return;
  }
  if (a === "scan") return paperUi.open();
  if (a === "workspace" || (["connect", "connectAthena", "healthSystem", "epicSearch", "imaging", "recordRequests", "gather"].includes(a) && db.demo)) {
    modal(
      "Choose workspace",
      "<p>The sample workspace contains the fictional dizziness case. Your personal workspace stores your own records separately.</p>" +
        footer(action(
          db.demo ? "Open personal workspace" : "Open sample workspace",
          "switch",
          "",
          "btn primary",
          db.demo ? "personal" : "demo",
        )),
    );
    return;
  }
  if (a === "switch") {
    await api("workspace", { personal: v === "personal" });
    dialog.close();
    s.anchor = null;
    s.edge = null;
    s.selected = "";
    s.year = null;
    s.manual = s.layoutKey = null;
    s.explicitSelection = s.showResolved = false;
    s.allNodes = true;
    s.activeProblem = null;
    s.period = 0;
    resetCamera();
    s.problemIds = s.singleRecord = null;
    s.system = "";
    s.timeline = { ...defaultTimelineFilters };
    s.page = null;
    s.recordSource = "";
    s.editRecordLinks = false;
    openRecordPanels.clear();
    if (new URLSearchParams(location.search).has("source")) history.replaceState(null, "", "/");
    return reload();
  }
  if (a === "connectAthena") {
    if (!db.athenaLogin) {
      modal("Set up athenahealth", "<p>Register a patient-facing app with athenahealth. Set <code>ATHENA_CLIENT_ID</code> on the local server and restart it.</p><p>Callback: <code>" +
        esc(location.origin) + "/oauth/callback</code></p>" + done());
      return;
    }
    location.assign((await api("connect-athenahealth", {})).url);
    return;
  }
  if (a === "connect") {
    if (!db.configured[v] && db.sandbox && db.sources[v].platform) {
      modal("Practice systems only", "<p>This copy of throughline connects to the vendors’ test systems. " + esc(db.sources[v].name) +
        " is a real hospital, so it needs the production setup.</p>" + done());
      return;
    }
    if (!db.configured[v]) {
      modal(
        "Set up " + db.sources[v].name,
        "<p>Register a patient-facing public app with " + esc(db.sources[v].vendor) + ". Set <code>" +
          (db.sources[v].platform || v).toUpperCase() + "_CLIENT_ID</code> on the local server and restart it.</p><p>Callback: <code>" +
          esc(location.origin) +
          "/oauth/callback</code></p><p>See the project README for sandbox and production configuration.</p>" + done(),
      );
      return;
    }
    location.assign((await api("connect", { source: v })).url);
    return;
  }
  if (a === "revoke") {
    modal(
      "Revoke this link?",
      "<p>Future requests to the shared brief will be denied.</p>" +
        footer(action("Revoke link", "confirmrevoke", "", "btn primary", v)),
    );
    return;
  }
  if (a === "confirmrevoke") {
    await api("revoke", { id: v });
    dialog.close();
    await reload();
    note("Link revoked.");
    return;
  }
  if (a === "scribe") {
    modal(
      "Try a synthetic transcript",
      form(
        "scribe",
        '<p>This exercise uses an invented conversation. Review the draft before adding it to your journal.</p><label class="check"><input type="checkbox" name="consent" required>I consent to processing this synthetic transcript locally.</label>',
        "Create private draft",
      ),
    );
    return;
  }
  if (a === "draft") {
    const d = db.drafts.find((x) => x.id === v);
    modal(
      "Review private draft",
      '<details>' + disclosure("Synthetic transcript") + '<p class="nodetext">' + esc(d.transcript) +
        "</p></details>" +
        form(
          "draft",
          '<input type="hidden" name="id" value="' + esc(v) + '">' +
            field("text", "Draft note", textarea("text", d.text)) +
            field("problem", "Related problem", problemSelect()) +
            '<div class="formactions"><button type="submit" name="mode" value="save" class="btn">Save draft</button><button type="submit" name="mode" value="discard" class="btn" formnovalidate>Discard</button></div>',
          "Approve as journal entry",
        ),
    );
    return;
  }
  if (a === "nextcare") {
    capture();
    await api("brief", { problem: briefId, sections: brief });
    const links = related(briefId);
    modal(
      "Who could I follow up with?",
      "<p>These options come from clinicians already involved in this problem. The records do not establish a cause.</p>" +
        (links.filter((n) => n.kind === "visit").map((n) =>
          '<div class="inset"><b>' + esc(n.author) + "</b><p>" + esc(n.text) + "</p>" +
          action("Read visit source", "record", "link", "textbtn", n.id) + "</div>"
        ).join("") ||
          "<p>No linked clinician visits yet. A primary care visit is one place to review your history and open questions.</p>") + done(),
    );
    return;
  }
  if (a === "copy") {
    try {
      await navigator.clipboard.writeText(dialog.querySelector("#shareurl").value);
      note("Link copied.");
    } catch {
      dialog.querySelector("#shareurl").select();
    }
    return;
  }
  draw();
}
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act],[data-node],[data-edge]");
  if (!el) return;
  try {
    if (el.dataset.act) {
      if (el.closest("form")) e.preventDefault();
      // A choice in a menu popup can come back to that menu.
      if (dialog.dataset.here && el.closest("dialog") && el.matches(".datachoices button, [data-back]")) backTo = dialog.dataset.here;
      try {
        await act(el.dataset.act, el.dataset.val);
      } finally {
        backTo = "";
      }
    } else if (el.dataset.node) {
      s.selected = el.dataset.node;
      const kind = node(s.selected).kind;
      s.edge = null;
      s.tab = "History";
      draw();
      rememberFocus();
      if (mapFocus && branches.has(s.selected)) frameProblem();
      if (e.detail === 0) document.querySelector(".detail h2")?.focus({ preventScroll: true });
      if (s.narrow && kind !== "visit" && !branches.has(s.selected)) document.querySelector(".detail")?.scrollIntoView({ block: "start" });
    } else {
      s.edge = el.dataset.edge;
      draw();
      rememberFocus();
      if (e.detail === 0) document.querySelector(".detail h2")?.focus({ preventScroll: true });
      if (s.narrow) document.querySelector(".detail")?.scrollIntoView({ block: "start" });
    }
  } catch (err) {
    failure(err);
  }
});
function failure(err) {
  const p = dialog.querySelector(".error");
  if (dialog.open && p) p.textContent = err.message;
  else note(err.message);
}
document.addEventListener("submit", async (e) => {
  const f = e.target;
  if (!f.dataset.form) return;
  e.preventDefault();
  const submit = e.submitter;
  if (submit) {
    submit.disabled = true;
    // Writing letters or reading a file can take seconds. Show that it is working.
    submit.setAttribute("aria-busy", "true");
  }
  const data = new FormData(f), b = Object.fromEntries(data);
  const k = f.dataset.form;
  // What was just added, so the patient lands on it instead of guessing where it went.
  let added = "";
  try {
    if (Object.hasOwn(requestsUi.submits, k)) return await requestsUi.submits[k](data);
    if (k === "visitStory") {
      const all = name => new FormData(e.target).getAll(name);
      await api("visit-story", { ...b, problems: all("problem"), newProblems: [...all("newProblem"), b.ownProblem] });
      dialog.close();
      await reload();
      document.querySelector('[data-act="visitStory"][data-val="' + CSS.escape("problem:" + b.visitId) + '"]')?.focus({ preventScroll: true });
      return note("Saved to this visit.");
    }
    if (k === "visitPlacement") return await saveVisitPlacement(b.recordId, b.visitId);
    if (k === "integration") { await api("integration",b); dialog.close(); await reload(); go("Records"); note("Request saved locally. Nothing was sent."); return; }
    if (k === "entry") {
      if (b.kind === "problem") {
        delete b.problem;
        delete b.encounter;
        delete b.feedback;
        delete b.outcome;
      }
      const n = await api("entries", b);
      if (b.kind === "visit") {
        dialog.close();
        await reload();
        timelineVisit(n.id);
        return note("Visit added to your timeline.");
      }
      s.focus = s.selected = n.id;
      s.system = "";
      if (b.kind === "problem") s.problemIds = [n.id];
      else if (b.problem && !s.problemIds.includes(b.problem)) s.problemIds = [b.problem];
      if (b.kind !== "problem" && !b.problem) s.problemIds = [];
      s.singleRecord = b.kind !== "problem" && !b.problem ? n.id : null;
      s.anchor = null;
      s.edge = null;
    }
    if (k === "imaging") {
      const uids = data.getAll("uid"), reports = data.getAll("report");
      const picked = data.getAll("pick");
      if (!picked.length) throw Error("Choose at least one scan to save.");
      added = (await api("imaging-save", { id: b.id, site: b.site, siteName: b.siteName, studies: picked.map(Number).map(i => ({ uid: uids[i], report: reports[i] })) })).ids[0];
      scanImport = null;
    }
    if (k === "resolution") {
      await api("resolution", b);
      if (b.date) s.showResolved = true;
    }
    if (k === "moveRecord") await api("record-move", b);
    if (k === "scan") {
      if (b.file.size > 10 * 1024 * 1024) throw Error("Choose a file under 10 MB.");
      const url = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = reject;
        r.readAsDataURL(b.file);
      });
      delete b.file;
      added = (await api("scan", { ...b, data: url.split(",")[1] })).id;
    }
    if (k === "brief") {
      capture();
      await api("brief", { problem: briefId, sections: brief });
    }
    if (k === "share") {
      const result = await api("share", {
        problem: briefId,
        sections: brief,
        included: data.getAll("sections").map(Number),
        records: data.getAll("refs"),
        days: b.days,
      });
      await reload();
      modal(
        "Your share link",
        "<p>Available through " + fmt(result.expires, true) +
          '. Manage this link in Visit briefs.</p><input id="shareurl" readonly value="' + esc(result.url) +
          '">' + action("Copy link", "copy", "link", "btn primary") +
          (new URL(result.url).hostname === "localhost" || new URL(result.url).hostname === "127.0.0.1"
            ? "<p>This preview link opens on this computer. Configure an HTTPS address for the share reader to reach another device.</p>"
            : "") + done(),
      );
      return;
    }
    if (k === "scribe") {
      const d = await api("drafts", { consent: !!b.consent });
      await reload();
      await act("draft", d.id);
      return;
    }
    if (k === "draft") await api("draft-action", { ...b, action: submit?.value || "approve" });
    const confirmed = k === "confirm" && await api("confirm", { key: b.key });
    if (confirmed.gather) {
      await reload();
      return gatherUi.show();
    }
    if (confirmed.source) {
      await reload();
      go("Records", confirmed.source);
      return gatherUi.summary([{ id: confirmed.source, name: db.sources[confirmed.source]?.name || "Your health system", status: "done",
        records: confirmed.count, added: confirmed.added, incomplete: confirmed.incomplete }], confirmed.platform === "athena");
    }
    dialog.close();
    await reload();
    const place = added && node(added)?.source;
    if (place) {
      go("Records", place);
      return note("Added to " + (db.sources[place]?.name || "your records") + ".");
    }
    note(k === "draft" && submit?.value === "discard" ? "Draft discarded." : "Saved.");
  } catch (err) {
    failure(err);
  } finally {
    if (submit) {
      submit.disabled = false;
      submit.removeAttribute("aria-busy");
    }
  }
});
function changeProblems(ids) {
  s.allNodes = false;
  const open = document.querySelector("[data-picker][open]")?.dataset.picker;
  const active = document.activeElement;
  s.explicitSelection = true;
  s.problemIds = ids;
  s.selected = null;
  s.singleRecord =
    s.anchor =
    s.edge =
      null;
  resetCamera();
  draw();
  if (open) {
    const picker = document.querySelector('[data-picker="' + open + '"]');
    picker.open = true;
    const control = [...picker.querySelectorAll("input,button")].find((el) =>
      active.tagName === el.tagName &&
      (el.tagName === "INPUT" ? active.value === el.value : active.dataset.act === el.dataset.act)
    );
    (control || picker.querySelector("summary")).focus({ preventScroll: true });
  }
}
function highlightDropTarget(panel) {
  if (visitDropTarget === panel) return;
  visitDropTarget?.classList.remove("visit-drop-target");
  visitDropTarget = panel;
  visitDropTarget?.classList.add("visit-drop-target");
}
function clearRecordDrag() {
  draggedRecord = "";
  document.body.classList.remove("dragging-visit-record");
  highlightDropTarget(null);
}
document.addEventListener("dragstart", e => {
  const handle = e.target.closest(".record-move");
  if (!s.editRecordLinks || !handle || !e.dataTransfer) return;
  draggedRecord = handle.dataset.val;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("application/x-throughline-visit-record", "record");
  e.dataTransfer.setDragImage(handle.parentElement, 16, 16);
  document.body.classList.add("dragging-visit-record");
});
document.addEventListener("dragover", e => {
  if (!draggedRecord || !e.dataTransfer) return;
  const panel = e.target.closest(".sourcevisit");
  highlightDropTarget(panel);
  if (!panel) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
});
document.addEventListener("dragend", clearRecordDrag);
document.addEventListener("drop", async e => {
  if (!draggedRecord) return;
  const id = draggedRecord;
  const visit = e.target.closest(".sourcevisit")?.dataset.recordPanel;
  clearRecordDrag();
  if (!visit) return;
  e.preventDefault();
  try {
    await saveVisitPlacement(id, visit);
  } catch (error) {
    failure(error);
  }
});
document.addEventListener("toggle", (e) => {
  const panel = e.target;
  const id = panel.dataset?.recordPanel;
  if (!id || !panel.isConnected) return;
  if (!panel.open) {
    openRecordPanels.delete(id);
    return;
  }
  openRecordPanels.add(id);
  const content = panel.querySelector(".visitdetails");
  if (!content.dataset.loaded && recordPanels.has(id)) {
    content.innerHTML = recordPanels.get(id)();
    content.dataset.loaded = "true";
  }
}, true);
document.addEventListener("change", (e) => {
  if (e.target.id === "careperiod") {
    s.period = Number(e.target.value);
    s.anchor = s.edge = null;
    s.panX = s.panY = 0;
    draw();
    document.querySelector("#careperiod").focus({preventScroll: true});
    return;
  }
  const picker = e.target.closest("[data-picker]");
  if (picker && e.target.type === "checkbox") {
    changeProblems([...picker.querySelectorAll("input:checked")].map((el) => el.value));
  }
  if (e.target.id === "showresolved") {
    s.showResolved = e.target.checked;
    if (s.showResolved) {
      s.problemIds = [...new Set([...s.problemIds, ...mapIds, ...db.nodes.filter(n => resolvedAt(n, s.year)).map(n => n.id)])];
    }
    s.anchor = s.edge = null;
    draw();
    document.querySelector("#showresolved").focus({preventScroll: true});
  }
  if (e.target.id === "bodyarea") {
    s.system = e.target.value;
    s.anchor = s.edge = null;
    resetCamera();
    draw();
    document.querySelector("#bodyarea").focus();
  }
});
document.addEventListener("pointerdown", (e) => {
  for (const picker of document.querySelectorAll("[data-picker][open]")) {
    if (!picker.contains(e.target)) picker.open = false;
  }
  if (e.target.id === "mapyear" && e.isPrimary && e.button === 0) {
    const card = e.target.closest(".mapcard"), plot = card.querySelector(".mapplot");
    // Keep the rail under the pointer while older graphs change size.
    card.style.width = card.getBoundingClientRect().width + "px";
    plot.style.flex = "0 0 " + plot.getBoundingClientRect().height + "px";
    plot.style.overflow = "hidden";
    const end = () => {
      card.style.width = plot.style.flex = plot.style.overflow = "";
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
  }
});
function scrubYear(slider) {
  stopCamera();
  const year = slider.value === slider.max ? null : Number(slider.value);
  if (year === s.year) return;
  s.year = year;
  if (year) sessionStorage.setItem(yearStorageKey(), String(year));
  else sessionStorage.removeItem(yearStorageKey());
  s.edge = s.anchor = null;
  s.panX = s.panY = 0;
  const label = year ? String(year) : "Present";
  slider.setAttribute("aria-valuetext", label);
  document.querySelector("#yearvalue").value = label;
  stopDragging?.();
  const explorer = slider.closest(".explorer");
  const {plot, footer, detail} = mapPanel();
  explorer.classList.toggle("emptygraph", !detail);
  explorer.querySelector(".mapplot").innerHTML = plot;
  explorer.querySelector(".mapfooter")?.remove();
  explorer.querySelector(".mapcard").insertAdjacentHTML("beforeend", footer);
  explorer.querySelector(".detail")?.remove();
  explorer.insertAdjacentHTML("beforeend", detail);
  bindMapDragging();
}
document.addEventListener("change", (e) => {
  if (e.target.matches("[data-scanfiles]") && e.target.files.length) sendScans([...e.target.files]);
});
for (const type of ["dragover", "dragleave", "drop"]) document.addEventListener(type, (e) => {
  const area = e.target.closest?.("[data-scandrop]");
  if (!area) return;
  e.preventDefault();
  area.classList.toggle("over", type === "dragover");
  if (type === "drop") droppedFiles(e.dataTransfer.items).then(sendScans).catch(() => note("That folder could not be read."));
});
dialog.addEventListener("close", dropScanImport);
// A click outside the popup closes it, like its X. A press that started inside (selecting text, say) does not.
let pressedInside = false;
dialog.addEventListener("pointerdown", (e) => { pressedInside = e.target !== dialog || inPopup(e); });
dialog.addEventListener("click", (e) => {
  if (e.target === dialog && !pressedInside && !inPopup(e)) dialog.close();
});
function inPopup(e) {
  const box = dialog.getBoundingClientRect();
  return e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
}
document.addEventListener("input", (e) => {
  if (e.target.id === "mapyear") return scrubYear(e.target);
  if (e.target.id === "healthsystem") return findHealthSystems(e.target.value).catch((error) => note(error.message));
  if (e.target.id === "search") {
    s.search = e.target.value;
    document.querySelector("#results").innerHTML = journalRows();
  }
  const filter = e.target.dataset.timelineFilter;
  if (filter) {
    s.timeline[filter] = e.target.value;
    const result = timelineResults(records());
    document.querySelector("#timeline-count").textContent = result.summary;
    document.querySelector("#timeline-clear").hidden = !timelineChanged();
    document.querySelector("#results").innerHTML = result.html;
  }
  if (e.target.name === "kind") document.querySelector("#notefields").hidden = e.target.value === "problem";
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-node],[data-edge]")) {
    e.preventDefault();
    e.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }
  const picker = e.target.closest("[data-picker][open]");
  if (e.key === "Escape" && picker) {
    picker.open = false;
    picker.querySelector("summary").focus();
    return;
  }
  if (e.key === "Escape" && s.full) {
    s.full = false;
    draw();
  }
  if (e.key === "Escape" && !dialog.open && document.body.classList.contains("drawer")) act("menu");
});
// Highlight a local neighborhood without moving nodes or replacing keyboard focus.
function rememberFocus() {
  if (mapFocus?.owner) {
    s.activeProblem = mapFocus.owner;
    localStorage.setItem(problemStorageKey(), mapFocus.owner);
  }
}
function resetCamera() {
  s.framed = false;
  s.zoom = 1;
  s.panX = s.panY = 0;
}
function branchFocused() {
  return s.view === "problems" && (s.framed || s.zoom > 1);
}
function paintCamera(updateBranch = true) {
  const canvas = document.querySelector("#canvas");
  if (!canvas) return;
  canvas.querySelector("#world").setAttribute("transform", `translate(${s.panX} ${s.panY}) scale(${s.zoom})`);
  document.querySelector(".maptools span").textContent = Math.round(s.zoom * 100) + "%";
  if (!updateBranch) return;
  const branch = branchFocused() && mapFocus?.ids;
  for (const el of canvas.querySelectorAll("[data-node]")) {
    if (branch) el.classList.remove("muted");
    el.classList.toggle("outsidebranch", Boolean(branch && !branch.has(el.dataset.node)));
  }
  for (const el of canvas.querySelectorAll("[data-edge]")) {
    if (branch) el.classList.remove("muted");
    const linked = branch && branch.has(el.dataset.from) && branch.has(el.dataset.to);
    el.classList.toggle("insidebranch", Boolean(linked));
    el.classList.toggle("outsidebranch", Boolean(branch && !linked));
  }
  const label = document.querySelector(".focusindicator");
  label.hidden = !branch;
  label.textContent = branch ? node(mapFocus.label).title : "";
}
function stopCamera() {
  if (!cameraMotion) return;
  cancelAnimationFrame(cameraMotion.frame);
  cameraMotion = null;
}
function moveCamera(zoom, panX, panY, duration, { incremental = false, onEnd } = {}) {
  stopCamera();
  const from = { zoom: s.zoom, panX: s.panX, panY: s.panY };
  const start = performance.now();
  const motion = { zoom, panX, panY, frame: 0, incremental };
  cameraMotion = motion;
  function tick(now) {
    const t = duration ? Math.min(1, Math.max(0, (now - start) / duration)) : 1;
    const progress = 1 - (1 - t) ** 3;
    const focused = s.zoom > 1;
    s.zoom = t === 1 ? zoom : from.zoom + (zoom - from.zoom) * progress;
    s.panX = from.panX + (panX - from.panX) * progress;
    s.panY = from.panY + (panY - from.panY) * progress;
    paintCamera(t === 1 || focused !== (s.zoom > 1));
    if (t < 1) motion.frame = requestAnimationFrame(tick);
    else {
      cameraMotion = null;
      onEnd?.();
    }
  }
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) duration = 0;
  tick(start);
}
function frameProblem() {
  const canvas = document.querySelector("#canvas"), branch = mapFocus?.ids;
  if (!canvas || !branch) return;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const el of canvas.querySelectorAll("[data-node]")) {
    if (!branch.has(el.dataset.node)) continue;
    const [x, y] = s.positions[el.dataset.node];
    const box = el.getBBox();
    left = Math.min(left, x + box.x);
    right = Math.max(right, x + box.x + box.width);
    top = Math.min(top, y + box.y);
    bottom = Math.max(bottom, y + box.y + box.height);
  }
  if (!Number.isFinite(left)) return;
  // The map can extend below the window or be clipped in expanded mode.
  const svg = canvas.getBoundingClientRect(), area = canvas.parentElement.getBoundingClientRect();
  const x = Math.max(svg.left, area.left, 0), y = Math.max(svg.top, area.top, 0);
  const width = Math.min(svg.right, area.right, document.documentElement.clientWidth) - x;
  const height = Math.min(svg.bottom, area.bottom, document.documentElement.clientHeight) - y;
  if (width <= 0 || height <= 0) return;
  const padding = Math.min(24, width * .06, height * .06);
  const inverse = canvas.getScreenCTM().inverse();
  const a = new DOMPoint(x + padding, y + padding).matrixTransform(inverse);
  const b = new DOMPoint(x + width - padding, y + height - padding).matrixTransform(inverse);
  const zoom = Math.min(4, (b.x - a.x) / (right - left), (b.y - a.y) / (bottom - top));
  s.framed = true;
  paintCamera();
  moveCamera(zoom, (a.x + b.x - zoom * (left + right)) / 2, (a.y + b.y - zoom * (top + bottom)) / 2, 420);
}
function zoomMap(factor, pointer, target) {
  const canvas = document.querySelector("#canvas");
  if (!canvas) return;
  // Accumulate wheel ticks, but interrupt a click-to-fit at its current position.
  const previous = cameraMotion?.incremental ? cameraMotion : s;
  const old = previous.zoom, x0 = previous.panX, y0 = previous.panY;
  let next = Math.min(4, Math.max(.5, old * factor));
  if (Math.abs(next - 1) < .005 || (old > 1 && next < 1) || (old < 1 && next > 1)) next = 1;
  const bounds = canvas.viewBox.baseVal;
  if (next > 1 && factor > 1 && s.view === "problems") {
    if (!target && pointer && old <= 1) {
      const x = (pointer.x - s.panX) / s.zoom, y = (pointer.y - s.panY) / s.zoom;
      let nearest = Infinity;
      for (const [id, pos] of Object.entries(s.positions)) {
        const distance = Math.hypot(pos[0] - x, pos[1] - y);
        if (distance < nearest) { target = id; nearest = distance; }
      }
    }
    if (target && target !== s.selected && (old <= 1 || !mapFocus?.ids.has(target) || branches.has(target))) {
      s.selected = target;
      s.edge = null;
      s.tab = "History";
      draw();
    }
    rememberFocus();
  }
  if (next === old) return;
  const positions = [...(mapFocus?.ids || [])].map(id => s.positions[id]).filter(Boolean);
  let pivot = {x: bounds.width / 2, y: bounds.height / 2};
  if (pointer) pivot = pointer;
  else if (positions.length && s.view === "problems") {
    const xs = positions.map(p => p[0]), ys = positions.map(p => p[1]);
    pivot = {x: x0 + old * (Math.min(...xs) + Math.max(...xs)) / 2,
      y: y0 + old * (Math.min(...ys) + Math.max(...ys)) / 2};
  }
  let x = pivot.x - (pivot.x - x0) * next / old;
  let y = pivot.y - (pivot.y - y0) * next / old;
  if (!pointer && next > old && next > 1) {
    const towardCenter = Math.min(1, next / old - 1);
    x += (bounds.width / 2 - pivot.x) * towardCenter;
    y += (bounds.height / 2 - pivot.y) * towardCenter;
  }
  if (next <= 1 && factor < 1) s.framed = false;
  if (next <= 1 && !s.framed) {
    x = (1 - next) * bounds.width / 2;
    y = (1 - next) * bounds.height / 2;
  }
  highlight(null);
  moveCamera(next, x, y, pointer ? 160 : 250, {
    incremental: true,
    onEnd() {
      if (next <= 1 && next < old && s.view === "problems" && !s.allNodes && mapIds.length) {
        s.allNodes = true;
        s.singleRecord = null;
        draw();
      }
    },
  });
}
document.addEventListener("wheel", e => {
  const canvas = e.target.closest("#canvas");
  if (!canvas) return;
  e.preventDefault();
  const pointer = new DOMPoint(e.clientX, e.clientY).matrixTransform(canvas.getScreenCTM().inverse());
  const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 200 : 1);
  zoomMap(Math.exp(-Math.max(-200, Math.min(200, delta)) * .0025), pointer,
    e.target.closest("[data-node]")?.dataset.node);
}, {passive: false});
function highlight(target) {
  const canvas = document.querySelector("#canvas");
  if (!canvas) return;
  const item = target?.closest("#canvas [data-node], #canvas [data-edge]");
  const id = item?.dataset.node, edgeId = item?.dataset.edge;
  const neighbors = new Set(id ? [id] : []);
  for (const el of canvas.querySelectorAll(".edge")) {
    const active = el.dataset.edge === edgeId || el.dataset.from === id || el.dataset.to === id;
    if (active) {
      neighbors.add(el.dataset.from);
      neighbors.add(el.dataset.to);
    }
    el.classList.toggle("lit", active);
    el.classList.toggle("muted", !!item && !active && !branchFocused());
  }
  for (const el of canvas.querySelectorAll(".map-node")) {
    const active = neighbors.has(el.dataset.node);
    el.classList.toggle("lit", active);
    el.classList.toggle("muted", !!item && !active && !branchFocused());
  }
}
for (
  const [event, leaving] of [["pointerover", false], ["pointerout", true], ["focusin", false], [
    "focusout",
    true,
  ]]
) {
  document.addEventListener(event, (e) => {
    if (!e.target.closest("#canvas [data-node], #canvas [data-edge]")) return;
    const next = leaving ? e.relatedTarget : e.target;
    highlight(next instanceof Element ? next : null);
  });
}
let drag = null;
document.addEventListener("pointerdown", (e) => {
  const svg = e.target.closest("#canvas");
  if (svg) stopCamera();
  if (svg && !e.target.closest("[data-node],[data-edge]")) {
    svg.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, px: s.panX, py: s.panY, scale: svg.getScreenCTM().a };
  }
});
document.addEventListener("pointermove", (e) => {
  if (!drag) return;
  s.panX = drag.px + (e.clientX - drag.x) / drag.scale;
  s.panY = drag.py + (e.clientY - drag.y) / drag.scale;
  document.querySelector("#world")?.setAttribute(
    "transform",
    `translate(${s.panX} ${s.panY}) scale(${s.zoom})`,
  );
});
document.addEventListener("pointerup", () => drag = null);
document.addEventListener("pointercancel", () => drag = null);
// Scroll bars show only while their own area is moving.
const scrollTimers = new WeakMap();
document.addEventListener("scroll", (e) => {
  const area = e.target === document ? document.documentElement : e.target;
  area.classList.add("scrolling");
  clearTimeout(scrollTimers.get(area));
  scrollTimers.set(area, setTimeout(() => area.classList.remove("scrolling"), 900));
}, { capture: true, passive: true });
matchMedia("(max-width: 700px)").addEventListener("change", (e) => {
  s.narrow = e.matches;
  s.anchor = null;
  if (db && s.page === "Health map") draw();
});
try {
  const q = new URLSearchParams(location.search);
  const source = /^[\w-]+$/.exec(q.get("source") || "")?.[0];
  if (source) {
    s.page = "Records";
    s.recordSource = source === "all" ? "" : source;
  }
  await reload();
  if (source && source !== "all") showRecordSource(source);
  if(q.has("wrapped")) await act("page","Wrapped");
  if (q.has("import")) await confirmImport(q.get("import"));
  if (q.has("gather")) {
    go("Records");
    gatherUi.show();
  } else if (db.gather?.items.some((item) => item.status === "importing")) gatherUi.follow();
  if (q.has("syncError")) note(q.get("syncError"));
  if (q.size) {
    if (s.page === "Records") setRecordsUrl();
    else history.replaceState(null, "", "/");
  }
} catch (e) {
  root.textContent = e.message;
}
