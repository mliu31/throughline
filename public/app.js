import { openWrapped } from "./wrapped.js";
import { esc, icon, kinds } from "./icons.js";
import { enableDragging, filteredMap, focusBranch, inCareWindow, isExploratory, problemBranches, renderMap } from "./map.js";
import { canPlaceRecord, recordGroups, recordSourceOrder, related as linkedRecords, resolvedAt, snapshot, sourceVisits } from "./history.js";
const root = document.querySelector("#root"), dialog = document.querySelector("#dialog");
const defaultTimelineFilters = { search: "", source: "", kind: "" };
const recordSorts = [
  { id: "date", title: "Recent" },
  { id: "specialty", title: "Specialty" }, { id: "clinician", title: "Clinician" },
];
const s = {
  page: null,
  recordSource: "",
  recordSort: "date",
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
const openRecordPanels = new Set(), recordPanels = new Map();
let draggedRecord = "", visitDropTarget = null;
const node = (id) => db.nodes.find((n) => n.id === id),
  sourceName = (n) =>
    db.sources[n.source]?.name || ({ journal: "Patient journal", paper: "Paper practice" }[n.source]) ||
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
const boxicon = (kind, size = 19) => '<span class="boxicon ' + kind + '">' + icon(kind, size) + "</span>";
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
function modal(title, html) {
  dialog.innerHTML = '<div class="dialoghead"><h2>' + esc(title) + "</h2>" +
    iconButton("Close", "close", "close") + "</div>" + html + '<p class="error" role="alert"></p>';
  if (!dialog.open) dialog.showModal();
}
async function reload() {
  db = await api("state");
  if (!s.page) {
    s.page = db.demo ? "Health map" : "Records";
    s.recordSource = db.demo ? "" : "epic";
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
  const section = document.getElementById("records-" + source);
  if (section && section !== document.querySelector(".records-source")) section.scrollIntoView();
}
function setRecordsUrl() {
  const query = new URLSearchParams({ source: s.recordSource || "all" });
  if (s.recordSort !== "date") query.set("sort", s.recordSort);
  history.replaceState(null, "", `/?${query}`);
}
function navItem(name) {
  const active = s.page === name;
  return '<button class="navitem' + (active ? ' on' : '') + '"' + (active ? ' aria-current="page"' : '') + ' data-act="page" data-val="' +
    name + '" title="' + name + '">' + icon(nav[name], 17) + name + '</button>';
}
function row(n, inVisit) {
  const result = !n.reportType && ["test", "treatment"].includes(n.kind) && n.text !== n.title ? n.text : "";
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
function orderDetails(record) {
  if (record.resourceType !== "ServiceRequest") return "";
  const requestedFor = record.requestedFor?.slice(0, 10);
  const label = requestedFor?.length === 10 ? fmt(requestedFor, true) : requestedFor;
  return [record.requestIntent, record.requestStatus, label && "Requested for " + label].filter(Boolean).join(" · ");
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
    "</small></span>" + icon("down", 14) + '</button></div></aside><button class="navscrim" data-act="menu" tabindex="-1" aria-label="Close navigation"></button><div class="main"><header class="mobilebar"><div>' +
    '<button class="iconbtn" data-act="menu" aria-controls="sidebar" aria-expanded="' + document.body.classList.contains("drawer") +
    '" aria-label="Navigation">' + icon("menu", 20) + '</button><span class="mobilewordmark">throughline</span></div>' +
    action(workspace, "workspace", "", "workspacelink") + '</header><main><div class="pageheading"><h1>' + esc(s.page) + "</h1>" +
    (s.page === "Records" ? action("Sources", "manageRecords", "source") :
      action("Add entry", "entry", "plus", s.page === "Health map" ? "btn" : "btn primary")) +
    "</div>" + pageContent() + "</main></div>";
  bindMapDragging();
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
      related(n.id).length + " linked source records</small></div>" +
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
  return '<section class="listcard"><div class="timelinefilters">' +
    '<label>Search records<input type="search" placeholder="Title, text, or clinician" data-timeline-filter="search" value="' +
    esc(s.timeline.search) + '"></label>' + select("source", "Source", "All sources", sources) +
    select("kind", "Record type", "All types", types) + '</div><p id="timeline-count" role="status">' +
    result.summary + '</p><div id="results">' + result.html + "</div></section>";
}
function timelineResults(entries) {
  const { source, kind, search } = s.timeline;
  const query = search.trim().toLowerCase();
  const matches = entries.filter((n) =>
    (!source || n.source === source) && (!kind || n.kind === kind) &&
    [n.title, n.text, n.author, sourceName(n)].join(" ").toLowerCase().includes(query)
  );
  return {
    summary: `${matches.length} ${matches.length === 1 ? "record" : "records"} · newest first`,
    html: matches.map(row).join("") || (entries.length
      ? "<p>No records match these filters.</p>"
      : "<p>Your records will appear here after you connect a source or add an entry.</p>"),
  };
}
function connections(id) {
  const edges = graph.edges.filter((e) => e.from === id || e.to === id);
  if (!edges.length) return "";
  return '<details class="connection-list"><summary>Connections (' + edges.length + ")</summary>" +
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
      ' CONNECTION DETAILS</div><div class="detailbody"><h2 tabindex="-1">' + esc(edge.label) + "</h2><p>" +
      esc(node(edge.from).title) + " → " + esc(node(edge.to).title) + '</p><div class="inset"><b>' +
      esc(r.author) + "</b><small>" + fmt(r.date, true) + " · " + esc(sourceName(r)) + "</small><p>" +
      esc(r.text) + "</p></div>" + (edge.enteredBy
        ? "<p>Link added by " + esc(edge.enteredBy) + " · " + esc(edge.annotation) + "</p>"
        : "") +
      action("Open source", "record", "external", "btn", r.id) + '</div><div class="detailfoot">' +
      action("Back to selected node", "backnode", "arrow", "btn wide") + "</div></section>";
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
  if (db.nodes.some(n => n.source === "journal" && n.kind === "visit")) sources.push(["journal", { name: "Patient-entered visits" }]);
  if (db.nodes.some(n => n.source === "paper")) sources.push(["paper", { name: "Paper records" }]);
  return sources;
}
function recordSync(key, source) {
  if (!source.vendor) return "";
  if (db.demo && source.lastSync) return '<span class="record-sync">Sample records</span>';
  if (!source.lastSync) return '<button type="button" class="btn" data-act="connect" data-val="' + esc(key) +
    '" aria-label="Connect ' + esc(source.name) + '">Connect</button>';
  const date = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(new Date(source.lastSync));
  return '<div class="record-sync">' + iconButton(`Refresh ${source.name}`, "connect", "refresh", key) +
    '<div class="record-sync-status"><time datetime="' + esc(source.lastSync) + '">Imported ' + date + '</time>' +
    (partialImport(source.coverage) ? action("Partial import", "recordImport", "", "record-import-link", key) : "") + '</div></div>';
}
const recordHistories = () => recordSourceOrder(recordSources().map(([key, source]) => ({ key, source, ...sourceVisits(db, key) })));
function recordsPage() {
  recordPanels.clear();
  const sorts = recordSorts.map(({ id, title }) => '<button type="button" data-act="recordSort" data-val="' + id +
    '" aria-pressed="' + (s.recordSort === id) + '">' + title + '</button>').join("");
  return '<div class="records-hub' + (s.editRecordLinks ? ' editing-records' : '') + '"><div class="record-toolbar"><div class="record-sorts" role="group" aria-label="Sort visits">' +
    sorts + '</div>' + action(s.editRecordLinks ? "Done" : "Edit links", "editRecordLinks", s.editRecordLinks ? "check" : "pen") + '</div>' +
    (s.editRecordLinks ? '<p class="record-edit-hint">Drag a record’s handle onto a visit, or click the handle to choose.</p>' : '') +
    '<div class="records-by-source">' + recordHistories().map(sourceSection).join("") + '</div></div>';
}
function sourceSection({ key, source, visits, referenced, unlinked }) {
  const entries = [
    ...visits,
    ...referenced.map(({ id, display, records }) => ({ visit: { id, title: display || "Visit", referenceOnly: true }, records })),
  ].map(entry => ({ ...entry, source }));
  const groups = recordGroups(entries, s.recordSort);
  const unknownGroup = s.recordSort === "clinician" ? "Clinician not listed" : "Specialty or department not listed";
  const count = [source.sandbox ? "Sandbox" : "", visits.length ? visits.length + (visits.length === 1 ? " visit" : " visits") : "",
    referenced.length ? referenced.length + " referenced" : ""].filter(Boolean).join(" · ");
  const loose = key !== "journal" && unlinked.length ? recordPanel("unlinked-" + key,
    '<span>Unlinked records</span><small>' + unlinked.length + '</small><span class="visit-chevron">' +
      icon("next", 16) + '</span>',
    () => groupedVisitRecords(unlinked, null), "unlinked-records") : "";
  return '<section class="records-source" id="records-' + key + '"><div class="records-source-head"><div>' +
    '<h2>' + esc(source.name) + '</h2>' + (count ? '<p>' + count + '</p>' : '') + '</div>' + recordSync(key, source) + '</div>' +
    (entries.length ? '<div class="record-groups">' + groups.map(([name, relatedVisits]) => '<div class="record-group">' +
      (s.recordSort === "date" ? "" : '<h3>' + esc(name || unknownGroup) + '</h3>') +
      '<div class="sourcevisits">' + relatedVisits.map(visitCard).join("") + '</div></div>').join("") + '</div>' :
      (source.lastSync ? '<p class="records-empty">No visits in this import.</p>' : '')) + loose + '</section>';
}
function recordPanel(id, summary, details, className) {
  const open = openRecordPanels.has(id);
  recordPanels.set(id, details);
  return '<details class="' + className + '" data-record-panel="' + esc(id) + '"' + (open ? " open" : "") +
    '><summary>' + summary + '</summary><div class="visitdetails"' + (open ? ' data-loaded="true"' : '') + '>' +
    (open ? details() : "") + '</div></details>';
}
function manageRecords() {
  modal("Sources", '<div class="record-connections">' + Object.entries(db.sources).map(([key, source]) =>
    '<section class="record-connection"><div><strong>' + esc(source.name) + '</strong>' + recordSync(key, source) +
    '</div>' + sourceCoverage(source.coverage) + '</section>').join("") + '</div><div class="formactions record-source-tools">' +
    action("Import scan", "scan", "plus") + action("Add visit", "outsideVisit", "plus") +
    action("Request integration", "integration", "source") + '</div>' +
    (db.integrationRequests || []).map(request => '<p class="meta">' + esc(request.name) + ' · Request saved locally</p>').join(""));
}
const visitSections = [
  ["Visit & notes", [["document", "Clinical notes"], ["condition", "Conditions"], ["other", "Other records"]]],
  ["Medications", [["treatment", "Medication orders"]]],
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
      if (items.length > 12) return '<details class="record-batch"><summary>' + label +
        ' <small>' + items.length + '</small></summary>' + rows + '</details>';
      return '<div class="visitsubgroup"><h5>' + label + '</h5>' + rows + '</div>';
    }).join("");
    const original = visit && index === 0 ? action("Open visit record", "record", "folder", "textbtn", visit.id) : "";
    if (!lists && !original) return "";
    return '<section class="visitrecords"><h4>' + title + '</h4>' + original + lists + '</section>';
  }).join("");
}
function visitCard({ visit, records, source, system, specialty, clinicians }) {
  const place = specialty || visit.department;
  const placeLabel = specialty ? specialty : place && `Department · ${place}`;
  const metadata = [system !== source.name && system, s.recordSort !== "specialty" && placeLabel,
    s.recordSort === "clinician" ? clinicians.slice(1).join(", ") : clinicians.join(", ")].filter(Boolean).join(" · ");
  const issue = [
    ["Visit reason", visit.reasons],
    ["Visit reason", records.filter(n => n.visitReason).map(n => n.title)],
    ["Visit diagnosis", visit.diagnoses],
    ["Linked condition", records.filter(n => n.kind === "condition" && n.title !== "Condition").map(n => n.title)],
    ["Linked problem", db.edges.filter(e => e.label === "discussed at" && e.to === visit.id)
      .map(e => node(e.from)).filter(n => n?.kind === "problem").map(n => n.title)],
  ].find(([, values]) => values?.length);
  const issues = issue ? issue[0] + " · " + [...new Set(issue[1])].join(", ") : "";
  const status = ["planned", "cancelled", "entered-in-error"].includes(visit.encounterStatus)
    ? '<small class="visitstatus">' + esc(visit.encounterStatus.replaceAll("-", " ")) + '</small>' : "";
  const when = (visit.encounterStart || visit.date || "").slice(0, 10);
  const known = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(when) && Number.isFinite(Date.parse(when));
  const dateLabel = known ? new Intl.DateTimeFormat("en-US", {
    year: "numeric", ...(when.length >= 7 && { month: "short" }),
    ...(when.length === 10 && { day: "numeric" }), timeZone: "UTC",
  }).format(new Date(when)) : "";
  const date = known ? '<time class="visitdate" datetime="' + when + '">' + dateLabel + '</time>' :
    '<span class="visitdate missing" aria-label="Visit date unavailable">—</span>';
  const title = visit.visitTypes?.at(-1) || visit.title;
  const summary = '<span class="visit-row">' + date +
    '<span class="visit-copy"><span class="visittitle"><strong>' + esc(title) + '</strong>' + status + '</span>' +
    (metadata ? '<small class="visitmeta">' + esc(metadata) + '</small>' : "") +
    (issues ? '<span class="visitreason">' + esc(issues) + '</span>' : "") +
    (visit.referenceOnly ? '<small class="visitmeta">Visit details unavailable</small>' : '') +
    '</span><span class="visit-count">' + (records.length ? records.length + (records.length === 1 ? " record" : " records") : "") +
    '</span><span class="visit-chevron">' + icon("next", 16) + '</span></span>';
  return recordPanel(visit.id, summary, () => groupedVisitRecords(records, visit.referenceOnly ? null : visit),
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
  if (!choices) return modal("Place under a visit", "<p>Add or import a visit to link this record.</p>");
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
const partialImport = (coverage = {}) => Object.values(coverage).some(result => result.includes("incomplete"));
function sourceCoverage(coverage = {}) {
  const searches = Object.entries(coverage);
  if (!searches.length) return "";
  return '<details class="sourcecoverage"><summary>Import details' +
    "</summary>" + searches.map(([name, result]) =>
      "<small>" + esc(name) + " · " + esc(result) + "</small>"
    ).join("") + "</details>";
}
function importDetails(key) {
  const source = db.sources[key];
  const incomplete = Object.entries(source.coverage || {}).filter(([, result]) => result.includes("incomplete"));
  const labels = { MedicationRequest: "Medication orders", "Referenced visits": "Referenced visits",
    ServiceRequest: "Orders and referrals", DocumentReference: "Clinical notes", DiagnosticReport: "Reports" };
  const summary = incomplete.map(([name, result]) => {
    const [prefix] = name.split(" · ");
    const label = labels[prefix] || name;
    const description = /\(403\)/.test(result) ? "The source denied access (403)." :
      /\(400\)/.test(result) ? "The source rejected the request (400)." : result;
    return '<li><strong>' + esc(label) + '</strong><span>' + esc(description) + '</span></li>';
  }).join("");
  modal(source.name + " import", '<ul class="import-issues">' + summary + '</ul>' + sourceCoverage(source.coverage));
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
  '<form data-form="' + kind + '">' + body + '<button class="btn primary" type="submit">' + esc(submit) +
  "</button></form>";
function requestIntegration(){
  modal("Request an integration",form("integration",
    '<p>Enter either a practice or hospital name, or the name of its records system. Leave out patient details.</p>'+
    field("name","Practice, hospital or EHR",'<input name="name" required maxlength="100" placeholder="e.g. My local PT clinic or Jane">')+
    '<p>This prototype saves requests on this computer only. Nothing is sent to a developer or clinic.</p>',"Save request locally"))
}
function outsideVisit(){
  modal("Add a completed visit",form("entry",
    '<input type="hidden" name="kind" value="visit">' +
    field("title","Visit or practice",input("title")) +
    field("specialty","Specialty",input("specialty")) +
    field("clinician","Clinician (optional)",'<input name="clinician" maxlength="120">') +
    field("date","Visit date",input("date",today(),"date")) +
    field("mode","Visit type",'<select name="mode"><option value="">Unspecified</option><option>In person</option><option>Virtual</option></select>') +
    field("problem","Related problem",problemSelect()) +
    field("text","What happened?",textarea("text")) +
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
function record(id) {
  const n = node(id);
  const placement = db.visitPlacements?.[id];
  const patientLink = placement ? '<p class="meta">Placed by you · ' + esc(placedVisitLabel(
    node(placement.visitId) || { title: placement.display || "Visit" }, db.sources[placement.source]?.name,
  )) + '</p>' : "";
  const encounterLinks = n.encounterReferences?.length
    ? '<ul class="record-provenance">' + n.encounterReferences.map(ref => {
      const visit = node(ref.id);
      const label = visit?.title || ref.display || "Visit details unavailable";
      return '<li>Linked by ' + esc(sourceName(n)) + ' to ' + esc(label) +
        (visit?.date ? ' · ' + fmt(visit.date, true) : '') + '</li>';
    }).join("") + '</ul>' : "";
  modal(
    n.title,
    '<div class="tags">' + tag(n) + '</div><p class="meta">' + esc(n.author) + " · " + fmt(n.date, true) +
      " · " + esc(sourceName(n)) + '</p>' + patientLink + encounterLinks + '<div class="inset"><p>' + esc(n.text) + "</p></div>" +
      (orderDetails(n) ? '<p class="meta">' + esc(orderDetails(n)) + '</p>' : "") +
      (n.outcome ? "<p>Outcome · " + esc(n.outcome) + "</p>" : "") +
      (n.feedback ? "<p>Private feedback · " + esc(n.feedback) + "</p>" : "") +
      (n.kind === "scan"
        ? '<a class="btn" href="/api/scan?id=' + encodeURIComponent(n.id) +
          '" target="_blank" rel="noopener">Open original scan</a>'
        : "") +
      (n.hasRaw ? action("Original FHIR record", "raw", "source", "btn", id) : "") +
      (n.attachments || []).map((a, i) =>
        a.available
          ? '<a class="btn" target="_blank" rel="noopener" href="/api/attachment?id=' +
            encodeURIComponent(id) + "&index=" + i + '">Open ' + esc(a.title || "clinical document") + "</a>"
          : "<p>" + esc(a.title || "Attachment") + " · " + esc(a.reason) + "</p>"
      ).join("") + '<div class="formactions">' + action("Show on map", "locate", "map", "btn", id) +
      action("Link a record", "link", "link", "btn", id) +
      (canPlaceRecord(n) ? action("Place under a visit", "placeRecord", "visit", "btn", id) : "") + "</div>",
  );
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
async function act(a, v) {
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
  if (a === "manageRecords") return manageRecords();
  if (a === "recordImport") return importDetails(v);
  if (a === "editRecordLinks") {
    s.editRecordLinks = !s.editRecordLinks;
    if (s.editRecordLinks) document.querySelectorAll(".unlinked-records").forEach(panel => openRecordPanels.add(panel.dataset.recordPanel));
    draw();
    document.querySelector('[data-act="editRecordLinks"]').focus({ preventScroll: true });
    return;
  }
  if (a === "placeRecord") return placeRecord(v);
  if (a === "resetVisitPlacement") return saveVisitPlacement(v, "");
  if (a === "recordSort") {
    if (s.recordSort === v) return;
    s.recordSort = v;
    setRecordsUrl();
    draw();
    document.querySelector('.record-sorts [aria-pressed="true"]').focus({ preventScroll: true });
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
  if (a === "integration") return requestIntegration();
  if (a === "outsideVisit") return outsideVisit();
  if (a === "entry") return entry();
  if (a === "record") return record(v);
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
    modal("Original FHIR record", "<pre>" + esc(JSON.stringify(x, null, 2)) + "</pre>");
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
    modal("Linked history", mapHistory(v).map(row).join("") || "<p>No linked records yet.</p>");
    return;
  }
  if (a === "link") {
    modal(
      "Link a record",
      form(
        "link",
        '<input type="hidden" name="from" value="' + esc(v) + '">' +
          field(
            "to",
            "Related record",
            '<select required name="to">' + options(db.nodes.filter((n) => n.id !== v)) + "</select>",
          ) +
          field(
            "label",
            "Relationship",
            '<select name="label"><option>my related record</option><option>discussed at</option><option>described in</option><option>investigated</option><option>tested for</option><option>prescribed for</option><option>effect considered</option><option>I noticed this after</option></select>',
          ) +
          field(
            "evidence",
            "Source for this connection",
            '<select name="evidence"><option value="">My own observation</option>' + options(records()) +
              "</select>",
          ) + field("reason", "Why I linked these records", textarea("reason")),
        "Save connection",
      ),
    );
    return;
  }
  if (a === "scan") {
    modal(
      "Import paper record",
      form(
        "scan",
        field("title", "Record title", input("title")) +
          field("practice", "Practice or clinician", input("practice")) +
          field("date", "Record date", input("date", today(), "date")) +
          field(
            "file",
            "PDF, PNG or JPEG · up to 10 MB",
            '<input type="file" accept=".pdf,.png,.jpg,.jpeg" required name="file">',
          ) + field("text", "Source excerpt (optional)", textarea("text", "", false)) +
          field("problem", "Related problem", problemSelect()),
        "Import scan",
      ),
    );
    return;
  }
  if (a === "workspace" || (a === "connect" && db.demo)) {
    modal(
      "Choose workspace",
      "<p>The sample workspace contains the fictional dizziness case. Your personal workspace stores your own records separately.</p>" +
        action(
          db.demo ? "Open personal workspace" : "Open sample workspace",
          "switch",
          "",
          "btn primary",
          db.demo ? "personal" : "demo",
        ),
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
    s.recordSort = "date";
    s.editRecordLinks = false;
    openRecordPanels.clear();
    if (new URLSearchParams(location.search).has("source")) history.replaceState(null, "", "/");
    return reload();
  }
  if (a === "connect") {
    if (!db.configured[v]) {
      modal(
        "Set up " + db.sources[v].name,
        "<p>Register a patient-facing public app with " + esc(db.sources[v].vendor) + ". Set <code>" +
          v.toUpperCase() + "_CLIENT_ID</code> on the local server and restart it.</p><p>Callback: <code>" +
          esc(location.origin) +
          "/oauth/callback</code></p><p>See the project README for sandbox and production configuration.</p>",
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
        action("Revoke link", "confirmrevoke", "", "btn primary", v),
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
      '<details><summary>Synthetic transcript</summary><p class="nodetext">' + esc(d.transcript) +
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
          "<p>No linked clinician visits yet. A primary care visit is one place to review your history and open questions.</p>"),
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
      await act(el.dataset.act, el.dataset.val);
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
  if (submit) submit.disabled = true;
  const data = new FormData(f), b = Object.fromEntries(data);
  const k = f.dataset.form;
  try {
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
      s.focus = s.selected = n.id;
      s.system = "";
      if (b.kind === "problem") s.problemIds = [n.id];
      else if (b.problem && !s.problemIds.includes(b.problem)) s.problemIds = [b.problem];
      if (b.kind !== "problem" && !b.problem) s.problemIds = [];
      s.singleRecord = b.kind !== "problem" && !b.problem ? n.id : null;
      s.anchor = null;
      s.edge = null;
    }
    if (k === "resolution") {
      await api("resolution", b);
      if (b.date) s.showResolved = true;
    }
    if (k === "link") await api("link", b);
    if (k === "scan") {
      if (b.file.size > 10 * 1024 * 1024) throw Error("Choose a file under 10 MB.");
      const url = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = reject;
        r.readAsDataURL(b.file);
      });
      delete b.file;
      await api("scan", { ...b, data: url.split(",")[1] });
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
            : ""),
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
    if (k === "confirm") await api("confirm", { key: b.key });
    dialog.close();
    await reload();
    note(k === "draft" && submit?.value === "discard" ? "Draft discarded." : "Saved.");
  } catch (err) {
    failure(err);
  } finally {
    if (submit) submit.disabled = false;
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
document.addEventListener("input", (e) => {
  if (e.target.id === "mapyear") return scrubYear(e.target);
  if (e.target.id === "search") {
    s.search = e.target.value;
    document.querySelector("#results").innerHTML = journalRows();
  }
  const filter = e.target.dataset.timelineFilter;
  if (filter) {
    s.timeline[filter] = e.target.value;
    const result = timelineResults(records());
    document.querySelector("#timeline-count").textContent = result.summary;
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
matchMedia("(max-width: 700px)").addEventListener("change", (e) => {
  s.narrow = e.matches;
  s.anchor = null;
  if (db && s.page === "Health map") draw();
});
try {
  const q = new URLSearchParams(location.search);
  const source = ["all", "epic", "athena", "journal", "paper"].find(key => key === q.get("source"));
  if (source) {
    s.page = "Records";
    s.recordSource = source === "all" ? "" : source;
    s.recordSort = recordSorts.find(sort => sort.id === q.get("sort"))?.id || "date";
  }
  await reload();
  if (source && source !== "all") showRecordSource(source);
  if(q.has("wrapped")) await act("page","Wrapped");
  if (q.has("import")) {
    const key = q.get("import"), p = await api("preview?key=" + encodeURIComponent(key));
    go("Records", p.source);
    modal(
      "Confirm the patient",
      form(
        "confirm",
        "<p>" + esc(p.name) + " · " + esc(p.dob || "Birth date unavailable") + " · " + p.count +
          " source records</p><p>Workspace: " + esc(db.patient) +
          '</p><label class="check"><input type="checkbox" required>These records belong to this workspace’s patient.</label><input type="hidden" name="key" value="' +
          esc(key) + '">',
        "Import confirmed records",
      ),
    );
  }
  if (q.has("syncError")) note(q.get("syncError"));
  if (q.size) {
    if (s.page === "Records") setRecordsUrl();
    else history.replaceState(null, "", "/");
  }
} catch (e) {
  root.textContent = e.message;
}
