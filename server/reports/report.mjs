// What a patient writes on a problem's report, and the links they share one with. The report itself is worked out on the page
// (web/src/areas/report), so a link shows exactly what was on screen when it was made.
const text = (value, most) => String(value ?? "").replace(/\r\n?/g, "\n").trim().slice(0, most), line = (value, most) => text(value, most).replace(/\s+/g, " ");
const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const list = (value, most) => Array.isArray(value) ? value.slice(0, most) : [];

// One that the records name ("found:…") has no saved entry of its own until the patient takes it as theirs, so `found` says
// whether the app lists it for this workspace now. Without it, only the patient's own problems count. Working that out reads
// every event, so it is done once: words already kept for one show it was listed, and an id that is not the app's shape is
// refused at once.
const isProblem = (db, id, found = () => false) => typeof id === "string" && (db.nodes.some((n) => n.id === id && n.kind === "problem") ||
  /^found:[\w-]{22}$/.test(id) && (Object.hasOwn(db.reportWords || {}, id) || found(id)));
export function keepWords(db, problem, words, found) {
  if (!isProblem(db, problem, found)) throw Error("Choose a problem.");
  (db.reportWords ||= {})[problem] = { doctor: line(words?.doctor, 120), why: text(words?.why, 6000), short: text(words?.short, 12000), questions: text(words?.questions, 12000) };
}

const shownLine = (row) => ({ when: line(row?.when, 60), name: line(row?.name, 400), words: text(row?.words, 2000), by: line(row?.by, 400), went: line(row?.went, 40) });
// Only these parts of a report are ever kept in a link, whatever else is sent.
export function share(db, { problem, report, days }, { id, hash, now = Date.now(), found }) {
  if (!isProblem(db, problem, found)) throw Error("Choose a problem.");
  if (![1, 7, 30].includes(Number(days))) throw Error("Choose a valid expiry.");
  const kept = {
    title: line(report?.title, 400), name: line(report?.name, 200), prepared: line(report?.prepared, 40), doubt: line(report?.doubt, 200), doctor: line(report?.doctor, 120), why: text(report?.why, 6000), short: text(report?.short, 12000),
    questions: list(report?.questions, 200).map((one) => line(one, 2000)).filter(Boolean),
    parts: list(report?.parts, 12).map((part) => ({ title: line(part?.title, 60), rows: list(part?.rows, 1000).map(shownLine), more: line(part?.more, 80), ...(part?.next ? { next: true } : {}) })).filter((part) => part.rows.length),
  };
  if (!kept.title) throw Error("Choose a problem.");
  if (!kept.why && !kept.short && !kept.questions.length && !kept.parts.length) throw Error("There is nothing to share yet.");
  const made = { id, title: kept.title, problem, created: new Date(now).toISOString(), expires: new Date(now + Number(days) * 86400000).toISOString(), hash, revoked: false, snapshot: { demo: db.demo, report: kept } };
  db.shares.push(made);
  return made;
}

const page = (title, body) => '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + title + '</title><link rel="icon" href="/mark.svg"><link rel="stylesheet" href="/share.css">' + body + "</html>";
const full = (name) => !name || /[.!?…]$/.test(name) ? name : name + ".", day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const rowsOf = (rows) => rows.map((row) => "<div class=row><span class=quiet>" + escape(row.when) + "</span><span><b>" + escape(row.words || row.went || row.by ? full(row.name) : row.name) + "</b>" +
  [row.words, row.went].filter(Boolean).map((words) => " " + escape(words)).join("") + (row.by ? " <span class=quiet>" + escape(row.by) + "</span>" : "") + "</span></div>").join("");
const part = (title, inside) => inside && "<section><h2>" + escape(title) + "</h2>" + inside + "</section>";
const more = (words) => words ? '<p class="quiet more">' + escape(words) + "</p>" : "";
export function sharePage(s) {
  const r = s.snapshot.report;
  if (!r) return briefPage(s);
  const said = (words) => words && '<p class="said">' + escape(words) + "</p>";
  const parts = (next) => r.parts.filter((one) => !!one.next === next).map((one) => part(one.title, rowsOf(one.rows) + more(one.more))).join(""), second = parts(true);
  const questions = part("My Questions", r.questions.length ? "<ul>" + r.questions.map((one) => "<li>" + escape(one) + "</li>").join("") + "</ul>" : "");
  return page("Shared report", '<body class="shared"><article class="sheet"><h1>' + escape(r.title) + "</h1>" + (r.name ? "<p class=quiet>" + escape(r.name) + "</p>" : "") + "<p class=quiet>Prepared " + escape(r.prepared) + (r.doctor ? " for " + escape(r.doctor) : "") + (s.snapshot.demo ? ". A made-up patient." : "") + "</p>" + (r.doubt ? "<p><b>" + escape(r.doubt) + "</b></p>" : "") +
    part("Why I’m Here", said(r.why)) + part("In Short", said(r.short)) + parts(false) + (second ? "" : questions) + "</article>" +
    (second ? '<article class="sheet"><p class="quiet page">' + [r.title, r.name, "Page 2"].filter(Boolean).map((one) => "<span>" + escape(one) + "</span>").join("") + "</p>" + second + questions + "</article>" : "") +
    '<footer>Opens until ' + escape(day(s.expires)) + "</footer></body>");
}
// Links made before reports, which hold a brief of four sections and the records it quotes. They open as they always did.
function briefPage(s) {
  const sources = s.snapshot.records;
  return page("Shared visit brief", '<main><header><b><img src="/mark.svg" width="30" height="30" alt=""> throughline</b><span>Shared visit brief</span></header><p class="kicker">' + (s.snapshot.demo ? "Synthetic case. " : "") + "Patient-prepared brief</p><h1>" + escape(s.title) +
    "</h1><p>" + escape(s.snapshot.patient) + ". Prepared " + escape(s.created.slice(0, 10)) + ". Expires " + escape(s.expires.slice(0, 10)) + "</p>" +
    s.snapshot.sections.map((x) => "<section><h2>" + escape(x.title) + "</h2><p>" + escape(x.text) + "</p>" + x.refs.map((id) => '<a href="#r' + sources.findIndex((n) => n.id === id) + '">' + escape(sources.find((n) => n.id === id)?.title) + "</a>").join(" ") + "</section>").join("") +
    "<h2>Source material</h2>" + sources.map((n, i) => '<article id="r' + i + '"><b>' + escape(n.title) + "</b><small>" + escape([n.date, n.author, n.sourceName].filter(Boolean).join(", ")) + "</small><p>" + escape(n.text) + "</p></article>").join("") + "</main>");
}
