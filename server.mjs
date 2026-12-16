import http from "node:http";
import https from "node:https";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { linkRecord, linkedSources, links, moveLinks } from "./links.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as directory from "./directory.mjs";
import { listDrafts, mergeContacts, removeDraft, sameHospital } from "./drafts.mjs";
import { homePage } from "./websites.mjs";
import { officeFor } from "./offices.mjs";
import { edge, generateBrief, loadWorkspace, placeScans, related, reportType, sectionTitles, seed, sourceNamed } from "./model.mjs";
import * as imaging from "./imaging.mjs";
import { facts } from "./facts.mjs";
import * as gather from "./gather.mjs";
import { paperLimit, readPaper } from "./paper.mjs";
import * as requests from "./requests.mjs";
import { reveal } from "./reveal.mjs";
import * as smart from "./smart.mjs";
import { installed as viewerInstalled, viewerHandler } from "./viewer.mjs";
import { canPlaceRecord } from "./public/history.js";
const root = path.dirname(fileURLToPath(import.meta.url));
// Settings the patient saved once. Values set in the terminal win. A copy with its own data folder, such as a test, ignores them.
if (!process.env.ASTER_DATA && fs.existsSync(path.join(root, ".env"))) process.loadEnvFile(path.join(root, ".env"));
const dir = path.resolve(
    process.env.ASTER_DATA ||
      path.join(root, ".aster", process.env.SMART_ENV === "sandbox" ? "sandbox" : "local"),
  );
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const port = Number(process.env.PORT || 5173), readerPort = Number(process.env.SHARE_PORT || port + 1),
  viewerPort = Number(process.env.VIEWER_PORT || port + 2);
const scanFolder = path.join(dir, "imaging"), scans = imaging.imports(scanFolder);
// The list of health systems updates itself weekly from the vendors. Set DIRECTORY_REFRESH=off to keep the shipped one.
if (process.env.DIRECTORY_REFRESH !== "off") directory.keepFresh(dir);
// When a hand-added file arrived. Files saved before this was recorded use the date their copy was written.
const touched = (n) => {
  if (n.importedAt) return n.importedAt;
  const copy = n.kind === "imaging" && n.imaging?.folder ? imaging.studyFolder(scanFolder, n) : n.kind === "scan" ? path.join(dir, n.id + ".scan") : "";
  try { return copy ? fs.statSync(copy).mtime.toISOString() : ""; } catch { return ""; }
};
const letters = path.join(dir, "requests"), draftFolder = path.join(dir, "drafts");
const openRequest = (db, hospital) => (db.recordRequests || []).find((r) => !r.done && sameHospital(r.hospital, hospital));
// Ways to reach each hospital, kept by its name so the next letter there starts with them.
const contactsFor = (db, hospital) => mergeContacts(db.hospitalContacts?.[hospital.toLowerCase()]?.contacts, listDrafts(draftFolder).find((draft) => sameHospital(draft.hospital, hospital))?.contacts);
function keepContacts(db, hospital, contacts) {
  const kept = (db.hospitalContacts ||= {})[hospital.toLowerCase()];
  db.hospitalContacts[hospital.toLowerCase()] = { ...kept, contacts: mergeContacts(kept?.contacts, contacts) };
}
// Reads the hospital's own website. Set RECORDS_LOOKUP=off to never do that.
const lookups = new Map(), canLookUp = process.env.RECORDS_LOOKUP !== "off";
// A website the patient typed while a lookup ran. It is read next, never dropped.
const typedNext = new Map();
function lookFor(key, { hospital, source }, website = "") {
  const name = hospital.toLowerCase();
  if (!canLookUp) return;
  if (lookups.get(name)?.looking) {
    if (website) typedNext.set(name, website);
    return;
  }
  lookups.set(name, { looking: true });
  // Each hospital is looked up on its own, so one slow website does not hold up the others.
  (async () => {
    for (let typedNow = website; ; ) {
      try {
        const kept = profiles[key].hospitalContacts?.[name], typed = typedNow || kept?.typed || "";
        const { contacts, ...answer } = await officeFor(hospital, { issuer: profiles[key].sources[source]?.issuer, website: typed }), next = structuredClone(profiles[key]);
        // A page that cannot be read today does not erase what was found before.
        (next.hospitalContacts ||= {})[name] = { ...answer, date: today(), ...(typed ? { typed } : {}), contacts: contacts.length || typedNow ? contacts : kept?.contacts || [] };
        save(key, next);
        if (!typedNext.has(name)) lookups.delete(name);
      } catch (error) {
        console.error("Records office lookup failed.", error.message);
        if (!typedNext.has(name)) lookups.set(name, { error: "The lookup did not finish. Try again." });
      }
      typedNow = typedNext.get(name);
      if (!typedNow) return;
      typedNext.delete(name);
    }
  })();
}
// Once the patient acts on a request, keep the agent's addresses and clear the draft.
function settleDraft(db, id, hospital) {
  const request = (db.recordRequests || []).find((r) => r.id === id), draft = listDrafts(draftFolder).find((d) => sameHospital(d.hospital, request?.hospital || hospital));
  if (!draft) return;
  keepContacts(db, request?.hospital || hospital, draft.contacts);
  removeDraft(draftFolder, draft.id);
}
const sessions = new Map(), profiles = {};
const token = () => randomBytes(32).toString("base64url"),
  hash = (s) => createHash("sha256").update(s).digest("hex");
const escape = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]),
  );
// The patient's own calendar day, as the browser counts it. UTC would be tomorrow every evening in America.
const now = () => new Date().toISOString(), today = () => new Date().toLocaleDateString("en-CA");
for (const key of ["demo", "personal"]) {
  const file = path.join(dir, key + ".json");
  profiles[key] = fs.existsSync(file) ? loadWorkspace(JSON.parse(fs.readFileSync(file, "utf8"))) : seed(key === "personal", process.env.SMART_ENV === "sandbox");
  imaging.readOrders(scanFolder, profiles[key]);
}
function save(key, db) {
  const file = path.join(dir, key + ".json");
  fs.writeFileSync(file + ".tmp", JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(file + ".tmp", file);
  profiles[key] = db;
}
// What a paper record says, kept with it. It stays apart from the patient's own excerpt, so it never goes into a brief or a shared link.
const readPapers = new Map(), paperKey = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function wordsOf(bytes, options) {
  const found = await readPaper(bytes, new Date().toLocaleDateString("en-CA"), options), { problem, text = "", scanned = false, pages = 0, read = 0 } = found;
  // A file that timed out or broke may open next time. One that is locked or has no words will not.
  if (problem === "unreadable") return { found };
  const words = { text, scanned, pages, read, ...(problem && { problem }) };
  readPapers.set(paperKey(bytes), words);
  if (readPapers.size > 5) readPapers.delete(readPapers.keys().next().value);
  return { found, words };
}
function txt(v, max = 10000) {
  return String(v || "").trim().slice(0, max);
}
function required(v) {
  if (!v) throw Error("Complete the required fields.");
  return v;
}
function date(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw Error("Choose a valid date.");
  return v;
}
function getNode(db, id, kind) {
  const n = db.nodes.find((n) => n.id === id && (!kind || n.kind === kind));
  if (!n) throw Error("Record not found.");
  return n;
}
function visitPlacement(db, visitId) {
  const visit = db.nodes.find(n => n.id === visitId && n.kind === "visit" && n.source);
  if (visit) return { visitId, source: visit.source, display: visit.title };
  for (const record of db.nodes) {
    const issuer = db.sources[record.source]?.issuer;
    const prefix = record.id.split("/")[0] + "/";
    if (!record.raw || !issuer || !visitId.startsWith(prefix + "Encounter/")) continue;
    const reference = smart.encounterReferences(record.raw, issuer).find(ref => prefix + ref.reference === visitId);
    if (reference) return { visitId, source: record.source, display: reference.display };
  }
  throw Error("Choose a visit from this workspace.");
}
function projection(n) {
  return {
    id: n.id,
    kind: n.kind,
    title: n.title,
    text: n.text,
    date: n.date,
    author: n.author,
    source: n.source,
  };
}
// Files the patient adds go under the place they came from. One that is not listed yet becomes a source of its own.
function chooseSource(db, { site, siteName }) {
  if (site !== "new") {
    if (!Object.hasOwn(db.sources, String(site))) throw Error("Choose where this came from.");
    return site;
  }
  return sourceNamed(db, required(txt(siteName, 100)).replace(/\s+/g, " "));
}
function dropEmptySources(db) {
  const linked = linkedSources(db);
  for (const [id, source] of Object.entries(db.sources)) if (source.manual && !linked.has(id) && !db.nodes.some((n) => n.source === id)) delete db.sources[id];
}
const foundPlaces = new Map();
function placesOf(db) {
  return Object.fromEntries(Object.entries(db.sources).filter(([, source]) => !source.sandbox).map(([id, source]) => {
    const clinics = db.nodes.filter((n) => n.source === id && n.raw?.resourceType === "Encounter")
      .flatMap(({ raw }) => [raw.location?.find((item) => item.location?.display)?.location.display, raw.serviceProvider?.display]).filter(Boolean);
    const key = JSON.stringify([source.issuer, source.name, clinics]);
    if (!foundPlaces.has(key)) foundPlaces.set(key, directory.whereabouts(source, clinics));
    return [id, foundPlaces.get(key)];
  }));
}
function state(db) {
  const nodes = new Map(db.nodes.map(n => [n.id, n])), linked = links(db);
  const conceptLabel = value => value?.text || (value?.coding || []).find(coding => coding.display)?.display;
  return {
    ...db,
    places: placesOf(db),
    nodes: db.nodes.map(({ raw, attachments, ...n }) => {
      const issuer = db.sources[n.source]?.issuer;
      const prefix = n.id.split("/")[0] + "/";
      const reasonLabel = ref => {
        if (ref?.display) return ref.display;
        const reference = issuer && smart.resourceReference(ref?.reference, issuer, "Condition");
        return reference && conceptLabel(nodes.get(prefix + reference)?.raw?.code);
      };
      return {
        ...n,
        ...linked.get(n.id),
        attachments: attachments?.map(({ data, ...a }) => a),
        hasRaw: !!raw,
        facts: facts(raw, reasonLabel),
        resourceType: raw?.resourceType,
        // Imports from before searches were saved: the record's own category names the search that returned it.
        searches: n.searches || [raw?.category].flat().flatMap(category => category?.coding || []).map(({ code }) => raw.resourceType + " · " + code),
        reportType: reportType(raw),
        ...(raw?.resourceType === "DocumentReference" ? {
          documentNumbers: [raw.masterIdentifier, ...raw.identifier || []].filter(number => number?.value).map(({ system, value }) => system + "|" + value),
          practiceSetting: conceptLabel(raw.context?.practiceSetting) || "" } : {}),
        ...(raw?.resourceType === "Condition" ? {
          visitReason: (raw.category || []).some(category => /^reason for visit$/i.test(category.text || "") ||
            category.coding?.some(code => code.code === "reason-for-visit" || /^reason for visit$/i.test(code.display || ""))),
        } : {}),
        ...(raw && issuer ? {
          encounterReferences: smart.encounterReferences(raw, issuer).map(({ reference, display }) => ({
            id: prefix + reference, display,
          })),
          resultReferences: smart.resultReferences(raw, issuer).map(({ reference, display }) => ({ id: prefix + reference, display })),
          requestReferences: smart.serviceRequestReferences(raw, issuer).map(({ reference }) => prefix + reference),
          requestNames: Object.fromEntries(smart.serviceRequestReferences(raw, issuer).map(({ reference, display }) => [prefix + reference, display])),
        } : {}),
        ...(raw?.resourceType === "ServiceRequest" ? {
          requestedFor: raw.occurrenceDateTime || raw.occurrencePeriod?.start || "",
          requestStatus: raw.status || "",
          requestIntent: raw.intent || "",
        } : {}),
        ...(n.kind === "visit" && raw ? {
          completed: raw.status === "finished",
          encounterStatus: raw.status || "",
          encounterStart: raw.period?.start || "",
          specialty: conceptLabel(raw.serviceType) || "",
          department: (raw.location || []).find(item => item.location?.display)?.location.display || "",
          organization: raw.serviceProvider?.display || "",
          visitTypes: (raw.type || []).filter(type => !type.coding?.some(code => code.system === "http://www.ama-assn.org/go/cpt"))
            .map(conceptLabel).filter(Boolean),
          mode: raw.class?.code === "VR" ? "Virtual" : "",
          reasons: [...(raw.reasonCode || []).map(conceptLabel), ...(raw.reasonReference || []).map(reasonLabel)].filter(Boolean),
          diagnoses: (raw.diagnosis || []).map(entry => reasonLabel(entry.condition)).filter(Boolean),
          clinicians: (raw.participant || []).map(p => p.individual).filter(individual =>
            issuer && ["Practitioner", "PractitionerRole"].some(type => smart.resourceReference(individual?.reference, issuer, type))
          ).map(individual => individual.display).filter(Boolean)
        } : {}),
      };
    }),
    shares: db.shares.map(({ id, title, expires, revoked, created }) => ({
      id,
      title,
      expires,
      revoked,
      created,
    })),
    viewer: { port: viewerPort, installed: viewerInstalled() },
    // When each health system last changed: its last portal refresh or the newest file added by hand.
    refreshedAt: Object.fromEntries(Object.entries(db.sources).map(([id, source]) => [id, db.nodes
      .filter((n) => n.source === id || n.parent === id).map(touched).concat(source.lastSync || "").sort().at(-1) || null])),
    missingScans: Object.fromEntries(Object.keys(db.sources).map((id) => [id, requests.reportsWithoutScans(db, id).length])),
    recordRequests: (db.recordRequests || []).map((r) => ({ ...r, due: requests.dueDate(r), ...(r.fax ? { fax: { ...r.fax, waiting: requests.faxWaiting(r) } } : {}), contacts: contactsFor(db, r.hospital), lookup: lookups.get(r.hospital.toLowerCase()) || { ...db.hospitalContacts?.[r.hospital.toLowerCase()], contacts: undefined },
      practice: !!db.sources[r.source]?.sandbox, testPatient: requests.testPatient(db, r) })),
    canLookUp,
    agentDrafts: db.demo ? [] : listDrafts(draftFolder).filter((draft) => !openRequest(db, draft.hospital)),
    mailFrom: requests.mailAccount()?.user || "",
    sandbox: process.env.SMART_ENV === "sandbox",
    configured: Object.fromEntries(Object.entries(db.sources).map(([k, source]) => [k, !source.manual && !!smart.configuration(k, source).client])),
    athenaLogin: !!smart.configuration("athena", smart.athenaLogin).client,
  };
}
function confirmImport(item, importKey, owner, db) {
  const before = item && db.nodes.filter((n) => n.source === item.id).length;
  const filed = smart.confirm(importKey, owner, db);
  imaging.linkScans(db);
  if (item) gather.imported(item, before, db);
  return filed;
}
function setVisitStory(db, visitId, b) {
  const story = Object.fromEntries(["complaint", "diagnosis", "treatment"].map(key => [key, txt(b[key], 2000)]).filter(([, text]) => text));
  const { [visitId]: previous, ...stories } = db.visitStories || {};
  db.visitStories = Object.keys(story).length ? { ...stories, [visitId]: story } : stories;
}
function makeEntry(db, b) {
  const kind = ["problem","visit"].includes(b.kind) ? b.kind : "note";
  const n = {
    id: randomUUID(),
    kind,
    title: required(txt(b.title, 140)),
    // A visit can be just a place and a day. A note or a problem needs words.
    text: kind === "visit" ? txt(b.text) : required(txt(b.text)),
    date: date(b.date),
    author: db.patient,
    source: "journal",
  };
  if (kind === "visit") {
    if (n.date > today() || new Date(n.date).toISOString().slice(0,10) !== n.date || b.attended !== "yes") throw Error("Confirm a completed visit on a valid past or current date.");
    n.completed = true;
    n.specialty = txt(b.specialty, 100);
    n.mode = ["Virtual","In person"].includes(b.mode) ? b.mode : "";
    n.clinicians = b.clinician?.trim() ? [txt(b.clinician, 120)] : [];
    setVisitStory(db, n.id, b);
  }
  if (b.problem) {
    getNode(db, b.problem, "problem");
    db.edges.push(edge(b.problem, n.id, kind === "visit" ? "discussed at" : "described in", n.id));
  }
  if (b.encounter) {
    getNode(db, b.encounter, "visit");
    db.edges.push(edge(n.id, b.encounter, "discussed at", n.id));
  }
  if (b.outcome) n.outcome = txt(b.outcome, 80);
  if (b.feedback) n.feedback = txt(b.feedback, 150);
  db.nodes.push(n);
  return n;
}
function sections(db, id, value) {
  const valid = new Set(related(db, id).map((n) => n.id));
  if (!Array.isArray(value) || value.length !== 4) throw Error("A brief has four sections.");
  return value.map((v) => ({
    text: txt(v.text, 12000),
    refs: [...new Set(v.refs || [])].filter((k) => valid.has(k)),
  }));
}
function sharePage(s) {
  const sources = s.snapshot.records;
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Shared visit brief · throughline</title><link rel="icon" href="/mark.svg"><link rel="stylesheet" href="/share.css"><main><header><b><img src="/mark.svg" width="30" height="30" alt=""> throughline</b><span>Shared visit brief</span></header><p class="kicker">' +
    (s.snapshot.demo ? "Synthetic case · " : "") + "Patient-prepared brief</p><h1>" + escape(s.title) +
    "</h1><p>" + escape(s.snapshot.patient) + " · Prepared " + escape(s.created.slice(0, 10)) +
    " · Expires " + escape(s.expires.slice(0, 10)) + "</p>" +
    s.snapshot.sections.map((x) =>
      "<section><h2>" + escape(x.title) + "</h2><p>" + escape(x.text) + "</p>" + x.refs.map((id) =>
        '<a href="#r' + sources.findIndex((n) =>
          n.id === id
        ) + '">' + escape(
          sources.find((n) => n.id === id)?.title,
        ) + "</a>"
      ).join(" ") + "</section>"
    ).join("") + "<h2>Source material</h2>" +
    sources.map((n, i) =>
      '<article id="r' + i + '"><b>' + escape(n.title) + "</b><small>" +
      escape([n.date, n.author, n.sourceName].filter(Boolean).join(" · ")) + "</small><p>" + escape(n.text) +
      "</p></article>"
    ).join("") + "</main></html>";
}
const staticFiles = {
  "/wrapped.js": ["wrapped.js", "text/javascript"],
  "/art.js": ["art.js", "text/javascript"],
  "/wrapped.css": ["wrapped.css", "text/css"],
  "/vendor/d3.js": ["../node_modules/d3/dist/d3.min.js", "text/javascript"],
  "/history.js": ["history.js", "text/javascript"],
  "/": ["index.html", "text/html"],
  "/app.js": ["app.js", "text/javascript"],
  "/icons.js": ["icons.js", "text/javascript"],
  "/map.js": ["map.js", "text/javascript"],
  "/requests.js": ["requests.js", "text/javascript"],
  "/paper.js": ["paper.js", "text/javascript"],
  "/record.js": ["record.js", "text/javascript"],
  "/gather.js": ["gather.js", "text/javascript"],
  "/styles.css": ["styles.css", "text/css"],
  "/share.css": ["share.css", "text/css"],
  "/mark.svg": ["mark.svg", "image/svg+xml"],
  "/throughline.png": ["throughline.png", "image/png"],
};
async function handler(req, res, reader) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  );
  const send = (code, data, type = "application/json") => {
    res.writeHead(code, { "Content-Type": type + (type.startsWith("text/") ? "; charset=utf-8" : "") });
    res.end(type === "application/json" ? JSON.stringify(data) : data);
  };
  try {
    const url = new URL(req.url, "http://localhost"), p = url.pathname;
    if (p.startsWith("/s/")) {
      const h = hash(p.slice(3)),
        s = Object.values(profiles).flatMap((d) => d.shares).find((x) => x.hash === h);
      if (!s || s.revoked || Date.parse(s.expires) <= Date.now()) {
        return send(410, "This brief link has expired or was revoked.", "text/plain");
      }
      return send(200, sharePage(s), "text/html");
    }
    if (reader && p !== "/share.css" && p !== "/mark.svg") return send(404, "Not found", "text/plain");
    const host = req.headers.host || "";
    if (!reader && !["localhost:" + port, "127.0.0.1:" + port].includes(host)) {
      return send(403, "Open the private workspace on localhost.", "text/plain");
    }
    let sid = (req.headers.cookie || "").match(/(?:^|; )aster=([A-Za-z0-9_-]+)/)?.[1],
      session = sessions.get(sid);
    if (p === "/" && !session) {
      if (req.headers["sec-fetch-site"] === "cross-site") {
        return send(403, "Open throughline directly.", "text/plain");
      }
      sid = token();
      session = { profile: process.env.ASTER_PROFILE === "personal" ? "personal" : "demo" };
      sessions.set(sid, session);
      res.setHeader("Set-Cookie", "aster=" + sid + "; HttpOnly; SameSite=Lax; Path=/");
    }
    if (Object.hasOwn(staticFiles, p)) {
      return send(200, fs.readFileSync(path.join(root, "public", staticFiles[p][0])), staticFiles[p][1]);
    }
    if (!session) return send(401, { error: "Open the workspace to start a session." });
    const key = session.profile,
      db = profiles[key],
      origin = (req.socket.encrypted ? "https://" : "http://") + host;
    if (req.method === "GET") {
      if (p === "/api/state") return send(200, { ...state(db), gather: gather.status(sid + key) });
      if (p === "/api/brief") {
        return send(
          200,
          db.briefs[url.searchParams.get("id")] || generateBrief(db, url.searchParams.get("id")),
        );
      }
      if (p === "/api/source") {
        const n = getNode(db, url.searchParams.get("id"));
        return send(200, n.raw || projection(n));
      }
      if (p === "/api/scan") {
        const n = getNode(db, url.searchParams.get("id"), "scan");
        return send(200, fs.readFileSync(path.join(dir, n.id + ".scan")), n.mime);
      }
      if (p === "/api/attachment") {
        const n = getNode(db, url.searchParams.get("id")),
          a = n.attachments?.[Number(url.searchParams.get("index"))];
        if (!a?.available) throw Error("Document content unavailable.");
        const mime = a.contentType.split(";")[0];
        const inline = ["application/pdf", "text/plain", "text/html", "image/jpeg", "image/png"].includes(mime);
        if (!inline) res.setHeader("Content-Disposition", "attachment");
        // Source HTML is untrusted. Show it without scripts, outside requests, or access to this workspace.
        if (mime === "text/html") {
          res.setHeader("Content-Security-Policy",
            "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
        }
        return send(200, Buffer.from(a.data, "base64"), inline ? mime : "application/octet-stream");
      }
      if (p === "/api/imaging") return send(200, scans.review(url.searchParams.get("id"), sid + key, db));
      if (p === "/api/request-letter" || p === "/api/request-email") {
        const id = url.searchParams.get("id"), kind = url.searchParams.get("kind") || "request";
        if (p === "/api/request-letter") {
          const letter = await requests.letterFile(db, id, kind, letters);
          res.setHeader("Content-Disposition", "inline; filename*=UTF-8''" + encodeURIComponent(letter.name));
          return send(200, letter.bytes, "application/pdf");
        }
        res.setHeader("Content-Disposition", 'attachment; filename="Records request.eml"');
        return send(200, await requests.draft(db, id, kind, txt(url.searchParams.get("to"), 160), letters), "message/rfc822");
      }
      if (p === "/api/health-systems") {
        const platform = url.searchParams.get("platform");
        return send(200, directory.search(txt(url.searchParams.get("q"), 100), undefined, Infinity, Object.hasOwn(directory.platforms, platform) ? platform : ""));
      }
      if (p === "/api/preview") return send(200, smart.preview(url.searchParams.get("key"), sid + key));
      // Leave the portal's page before the import starts. Its logout redirect can interrupt a slow response.
      if (p === "/oauth/callback") {
        return send(200, '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="0;url=/oauth/import' +
          escape(url.search) + '"><title>Importing records · throughline</title><link rel="icon" href="/mark.svg"><link rel="stylesheet" href="/share.css"><main><h1>Importing your records</h1><p role="status">This can take a minute. Keep this page open.</p></main></html>', "text/html");
      }
      if (p === "/oauth/import") {
        const step = gather.arrived(sid + key, url.searchParams.get("state"));
        try {
          if (step && !step.fresh) {
            res.writeHead(303, { Location: "/?gather=1" });
            return res.end();
          }
          const k = await smart.receive(url.searchParams, sid + key);
          // In a run, the second portal onward imports on its own when it is clearly the same patient. Anything else waits for a check.
          // Cancelled while the portal was still answering. Save nothing.
          if (step && step.item.status !== "importing") {
            res.writeHead(303, { Location: "/" });
            return res.end();
          }
          const latest = structuredClone(profiles[key]), found = smart.preview(k, sid + key);
          // In test mode a different birth date is not refused, so the patient is asked instead.
          const otherBirthDate = process.env.SMART_ENV !== "sandbox" && latest.birthDate && found.dob && latest.birthDate !== found.dob;
          if (step && (latest.sources[found.source]?.patientId || otherBirthDate || gather.samePerson(latest, found))) {
            confirmImport(step.item, k, sid + key, latest);
            save(key, latest);
            res.writeHead(303, { Location: "/?gather=1" });
          } else {
            if (step) Object.assign(step.item, { status: "confirm", key: k });
            res.writeHead(303, { Location: "/?import=" + k });
          }
        } catch (e) {
          if (step) gather.failed(step.item, e);
          res.writeHead(303, { Location: step ? "/?gather=1" : "/?syncError=" + encodeURIComponent(e.message) });
        }
        return res.end();
      }
      return send(404, { error: "Not found" });
    }
    // Reads what a paper record says, to fill in its form. Nothing is saved here.
    if (p === "/api/paper-read" && req.method === "POST" && req.headers.origin === origin && req.headers["content-type"] === "application/octet-stream") {
      const pieces = [];
      let size = 0;
      for await (const piece of req) {
        size += piece.length;
        if (size > paperLimit) throw Error("Choose a file under 10 MB.");
        pieces.push(piece);
      }
      // Closing the form ends the work.
      const left = new AbortController();
      res.on("close", () => left.abort());
      const { found: { born, text, ...found } } = await wordsOf(Buffer.concat(pieces), { signal: left.signal });
      return send(200, { ...found, otherPerson: !!born && !!db.birthDate && born !== db.birthDate });
    }
    // One scan file or ZIP, sent as it is. It goes straight to disk, because a disc can hold gigabytes.
    if (p === "/api/imaging-file" && req.method === "POST" && req.headers.origin === origin && req.headers["content-type"] === "application/octet-stream") {
      return send(200, await scans.receive(url.searchParams.get("id"), sid + key, req));
    }
    if (
      req.method !== "POST" || req.headers.origin !== origin ||
      !req.headers["content-type"]?.startsWith("application/json")
    ) return send(403, { error: "Private workspace request required." });
    let total = 0;
    const parts = [];
    for await (const chunk of req) {
      total += chunk.length;
      if (total > 15 * 1024 * 1024) throw Error("File exceeds 10 MB.");
      parts.push(chunk);
    }
    const b = JSON.parse(Buffer.concat(parts).toString() || "{}");
    if (p === "/api/workspace") {
      session.profile = b.personal ? "personal" : "demo";
      return send(200, {});
    }
    if (p === "/api/connect") {
      if (db.demo) throw Error("Switch to your personal workspace to connect a live source.");
      if (!Object.hasOwn(db.sources, b.source)) throw Error("Add this health system before connecting it.");
      return send(200, { url: await smart.begin(b.source, sid + key, origin + "/oauth/callback", db.sources[b.source]) });
    }
    // One athenahealth sign-in lists every practice that holds the patient's chart. Each chart is filed under its practice.
    if (p === "/api/connect-athenahealth") {
      if (db.demo) throw Error("Switch to your personal workspace to connect a live source.");
      return send(200, { url: await smart.begin("athena", sid + key, origin + "/oauth/callback", smart.athenaLogin) });
    }
    if (p === "/api/gather-start") return send(200, gather.start(sid + key, db, b.sources) || {});
    if (p === "/api/gather-next") {
      return send(200, await gather.next(sid + key, (id) => smart.begin(id, sid + key, origin + "/oauth/callback", profiles[key].sources[id]),
        { skip: txt(b.skip, 100), waiting: (k) => { try { return !!smart.preview(k, sid + key); } catch { return false; } } }));
    }
    if (p === "/api/gather-stop" || p === "/api/gather-clear") return send(200, gather[p.slice(12)](sid + key) && {} || {});
    if (p === "/api/show-file") {
      const n = db.nodes.find((n) => n.id === b.id);
      if (!n) throw Error("This record is no longer here.");
      return send(200, await reveal(dir, key, n));
    }
    if (p === "/api/imaging-start") {
      if (db.demo) throw Error("Switch to your personal workspace to add your scans.");
      return send(200, { id: scans.begin(sid + key) });
    }
    if (p === "/api/imaging-cancel") return send(200, scans.cancel(b.id, sid + key) || {});
    if (p === "/api/request-find") {
      const request = !db.demo && requests.find(db, b.id);
      if (!request || db.sources[request.source]?.sandbox) throw Error("Choose a real hospital.");
      const website = txt(b.website, 300);
      if (website && !homePage(website)) throw Error("Enter the hospital’s website, such as www.example.org.");
      return send(200, lookFor(key, request, website) || {});
    }
    // Writing a PDF and sending an email take time. Finish those first, then save onto the latest workspace.
    let finish;
    if (p === "/api/request-send") finish = await requests.send(db, b, letters);
    if (p === "/api/request-fax") finish = await requests.sendFax(db, b, letters);
    if (p === "/api/request-fax-check") finish = await requests.checkFax(db, b);
    if (p === "/api/paper-text") {
      const n = getNode(db, b.id, "scan");
      if (n.fullText) return send(200, n.fullText);
      const { words } = await wordsOf(fs.readFileSync(path.join(dir, n.id + ".scan")));
      if (!words) return send(200, { text: "", problem: "unreadable" });
      finish = (latest) => getNode(latest, n.id, "scan").fullText = words;
    }
    if (p === "/api/request-create" || p === "/api/request-draft") {
      const draft = structuredClone(db), before = (draft.recordRequests || []).length, fromAgent = p === "/api/request-draft";
      const ids = fromAgent ? await requests.accept(draft, !db.demo && listDrafts(draftFolder).find(({ id }) => id === b.id), letters) : await requests.create(draft, b, letters);
      finish = (latest) => {
        (latest.recordRequests ||= []).push(...draft.recordRequests.slice(before));
        latest.contactDetails = draft.contactDetails;
        latest.savedSignature = draft.savedSignature;
        if (fromAgent) settleDraft(latest, ids[0]);
        return { ids };
      };
    }
    const next = structuredClone(profiles[key]);
    let result = {};
    if (finish) {
      result = finish(next) || {};
      if (p === "/api/request-send" || result.status === "sent") settleDraft(next, b.id);
    } else if (p === "/api/request-update") {
      const hospital = next.recordRequests?.find(({ id }) => id === b.id)?.hospital;
      requests.update(next, b, letters);
      settleDraft(next, b.id, hospital);
    } else if (p === "/api/request-details") requests.saveDetails(next, b, letters);
    else if (p === "/api/request-draft-remove") {
      if (next.demo) throw Error("Draft not found.");
      removeDraft(draftFolder, b.id);
    }
    else if (p === "/api/confirm") {
      const item = gather.awaiting(sid + key, b.key);
      let filed;
      try {
        filed = confirmImport(item, b.key, sid + key, next);
      } catch (error) {
        if (item) gather.failed(item, error);
        throw error;
      }
      result = { gather: !!item, ...filed };
    }
    else if (p === "/api/imaging-save") {
      const source = b.site && b.site !== "scan" && chooseSource(next, b);
      result = { ids: scans.save(b.id, sid + key, b.studies, next) };
      if (source) for (const n of next.nodes) if (result.ids.includes(n.id)) n.source = source;
      placeScans(next);
      dropEmptySources(next);
    }
    else if (p === "/api/record-move") {
      const n = getNode(next, b.id);
      if (!n.source || n.source === "journal") throw Error("Choose a medical record.");
      const placed = Object.hasOwn(next.sources, n.source), source = b.site === "none" && placed ? null : chooseSource(next, b);
      // A file with no hospital yet gets its first one.
      if (!placed) n.source = source;
      else linkRecord(next, n, source === n.source ? null : source, b.everyOrder === "yes");
      dropEmptySources(next);
    }
    else if (p === "/api/health-system") {
      if (next.demo) throw Error("Switch to your personal workspace to add a health system.");
      const chosen = directory.choose(b.id, b.name);
      const known = Object.entries(next.sources).find(([, source]) => source.issuer === chosen.issuer &&
        // Practice systems keep the name of a real clinic but never sign in to it.
        (source.platform || process.env.SMART_ENV !== "sandbox"));
      if (known) throw Error(known[1].name === chosen.name ? chosen.name + " is already in your list."
        : chosen.name + " uses the same sign-in as " + known[1].name + ", which is already in your list.");
      next.sources[b.id] = { ...chosen, mode: "Unconnected", lastSync: null };
      // Files already added under this name move to it.
      const own = Object.keys(next.sources).find((id) => next.sources[id].manual && sameHospital(next.sources[id].name, chosen.name));
      if (own) {
        for (const item of [...next.nodes, ...next.recordRequests || []]) if (item.source === own) item.source = b.id;
        moveLinks(next, own, b.id);
        delete next.sources[own];
      }
      result = { id: b.id };
    }
    else if (p === "/api/health-system-remove") {
      const source = Object.hasOwn(next.sources, b.id) && next.sources[b.id];
      if (!source?.platform) throw Error("Choose a health system you added.");
      if (source.lastSync || next.nodes.some((n) => n.source === b.id)) throw Error("This health system has imported records, so it stays in your list.");
      moveLinks(next, b.id);
      delete next.sources[b.id];
    }
    else if (p === "/api/integration") {
      const name = required(txt(b.name,100)).replace(/\s+/g," ");
      next.integrationRequests ||= [];
      if (!next.integrationRequests.some(r=>r.name.toLowerCase()===name.toLowerCase()))
        next.integrationRequests.push({name,date:today()});
    }
    else if (p === "/api/entries") result = makeEntry(next, b);
    else if (p === "/api/visit-story") {
      const visit = getNode(next, b.visitId, "visit");
      if (!Array.isArray(b.problems) || !Array.isArray(b.newProblems)) throw Error("Choose the problems for this visit.");
      const tags = new Set(b.problems.map(id => getNode(next, id, "problem").id));
      for (const title of b.newProblems.map(value => txt(value, 140)).filter(Boolean)) {
        const known = next.nodes.find(n => n.kind === "problem" && n.title.toLowerCase() === title.toLowerCase());
        tags.add((known || makeEntry(next, { kind: "problem", title, text: title, date: visit.date || today() })).id);
      }
      const isTag = e => e.label === "discussed at" && e.to === visit.id && next.nodes.some(n => n.id === e.from && n.kind === "problem");
      next.edges = next.edges.filter(e => !isTag(e) || tags.has(e.from));
      const tagged = new Set(next.edges.filter(isTag).map(e => e.from));
      for (const id of tags) if (!tagged.has(id)) {
        next.edges.push({ ...edge(id, visit.id, "discussed at", visit.id), enteredBy: next.patient, annotation: "Tagged on this visit" });
      }
      setVisitStory(next, visit.id, b);
      result = { problems: [...tags] };
    }
    else if (p === "/api/visit-placement") {
      const record = getNode(next, b.recordId);
      if (!canPlaceRecord(record)) throw Error("Choose a record to place under a visit.");
      if (typeof b.visitId !== "string") throw Error("Choose a visit.");
      next.visitPlacements ||= {};
      if (b.visitId) next.visitPlacements[record.id] = visitPlacement(next, b.visitId);
      else delete next.visitPlacements[record.id];
    }
    else if (p === "/api/resolution") {
      const problem = getNode(next, b.id, "problem");
      if (b.date) {
        const end = date(b.date);
        if (new Date(end).toISOString().slice(0, 10) !== end || end < problem.date || end > today())
          throw Error("Choose a date between the first entry and today.");
        problem.resolvedOn = end;
      } else delete problem.resolvedOn;
    }
    else if (p === "/api/link") {
      const a = getNode(next, b.from), z = getNode(next, b.to);
      if (a.id === z.id) throw Error("Choose two different records.");
      const labels = [
        "discussed at",
        "described in",
        "my related record",
        "investigated",
        "tested for",
        "prescribed for",
        "effect considered",
        "I noticed this after",
      ];
      if (!labels.includes(b.label)) throw Error("Choose a relationship.");
      const reason = required(txt(b.reason));
      const ev = b.evidence ? getNode(next, b.evidence) : {
        id: randomUUID(),
        kind: "note",
        title: "Linked records",
        text: reason,
        date: today(),
        author: next.patient,
        source: "journal",
      };
      if (!ev.source) throw Error("Choose a dated source record.");
      const e = {
        ...edge(a.id, z.id, b.label, ev.id),
        enteredBy: next.patient,
        enteredAt: now(),
        annotation: reason,
      };
      if (next.edges.some((x) => x.id === e.id)) throw Error("These records are already linked.");
      if (!b.evidence) next.nodes.push(ev);
      next.edges.push(e);
    } else if (p === "/api/scan") {
      const bytes = Buffer.from(String(b.data || ""), "base64");
      const mime = bytes.subarray(0, 5).toString() === "%PDF-"
        ? "application/pdf"
        : bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        ? "image/png"
        : bytes.subarray(0, 3).toString("hex") === "ffd8ff"
        ? "image/jpeg"
        : "";
      if (!mime || bytes.length > 10 * 1024 * 1024) throw Error("Choose a PDF, PNG, or JPEG up to 10 MB.");
      const source = b.site ? chooseSource(next, b) : "paper";
      const n = {
        id: randomUUID(),
        kind: "scan",
        source,
        author: txt(b.practice, 120) || required(next.sources[source]?.name),
        date: date(b.date),
        text: txt(b.text) || "Original scanned document.",
        title: required(txt(b.title, 140)),
        mime,
        importedAt: new Date().toISOString(),
      };
      // Read when the file was chosen. If that had not finished, it is read when the record is opened.
      const words = readPapers.get(paperKey(bytes));
      if (words) n.fullText = words;
      if (b.problem) {
        getNode(next, b.problem, "problem");
        next.edges.push(edge(b.problem, n.id, "documented in", n.id));
      }
      fs.writeFileSync(path.join(dir, n.id + ".scan"), bytes, { mode: 0o600 });
      next.nodes.push(n);
      result = { id: n.id };
    } else if (p === "/api/drafts") {
      if (!b.consent) throw Error("Consent is required before creating a draft.");
      const transcript =
        "Patient: I felt dizzy when I stood up this morning.\nClinician: What would you like to cover today?\nPatient: I want to review my blood pressure readings and the dose I took.";
      const draft = {
        id: randomUUID(),
        transcript,
        text: transcript.split("\n").filter((x) => x.startsWith("Patient: ")).map((x) => x.slice(9)).join(
          "\n",
        ),
        created: now(),
        consent: true,
      };
      next.drafts.push(draft);
      result = draft;
    } else if (p === "/api/draft-action") {
      const d = next.drafts.find((d) => d.id === b.id);
      if (!d) throw Error("Draft no longer exists.");
      if (b.action === "save") d.text = required(txt(b.text));
      else {
        if (b.action === "approve") {
          result = makeEntry(next, {
            ...b,
            kind: "note",
            title: "Approved synthetic visit note",
            date: today(),
          });
        } else if (b.action !== "discard") throw Error("Unknown draft action.");
        next.drafts = next.drafts.filter((x) => x !== d);
      }
    } else if (p === "/api/brief") {
      getNode(next, b.problem, "problem");
      next.briefs[b.problem] = sections(next, b.problem, b.sections);
    } else if (p === "/api/share") {
      const n = getNode(next, b.problem, "problem"), ss = sections(next, n.id, b.sections);
      const selected = ss.map((x, i) => ({ ...x, title: sectionTitles[i], include: b.included?.includes(i) }))
        .filter((x) => x.include && x.text);
      if (!selected.length) throw Error("Select at least one section.");
      const allowed = new Set(b.records || []);
      selected.forEach((x) => x.refs = x.refs.filter((i) => allowed.has(i)));
      const records = related(next, n.id).filter((r) => allowed.has(r.id)).map((r) => ({
        ...projection(r),
        sourceName: next.sources[r.source]?.name ||
          ({ journal: "Patient journal", paper: "Imported files", imaging: "Imported files" }[r.source]),
      }));
      const secret = token(), days = Number(b.days);
      if (![1, 7, 30].includes(days)) throw Error("Choose a valid expiry.");
      const created = Date.now();
      const s = {
        id: randomUUID(),
        title: n.title,
        created: new Date(created).toISOString(),
        expires: new Date(created + days * 86400000).toISOString(),
        hash: hash(secret),
        revoked: false,
        snapshot: { patient: next.patient, demo: next.demo, sections: selected, records },
      };
      next.shares.push(s);
      result = {
        url: (process.env.SHARE_BASE_URL || ("http://" + host.split(":")[0] + ":" + readerPort)).replace(
          /\/$/,
          "",
        ) + "/s/" + secret,
        expires: s.expires,
      };
    } else if (p === "/api/revoke") {
      const s = next.shares.find((s) => s.id === b.id);
      if (!s) throw Error("Link not found.");
      s.revoked = true;
    } else return send(404, { error: "Not found" });
    save(key, next);
    // A new letter needs somewhere to go, so the lookup starts right away.
    if (p === "/api/request-create" || p === "/api/request-draft") for (const id of result.ids) {
      const request = requests.find(next, id);
      if (!next.sources[request.source]?.sandbox) lookFor(key, request);
    }
    return send(200, result);
  } catch (e) {
    return send(400, { error: e instanceof SyntaxError ? "Invalid request." : e.message });
  }
}
const tls = process.env.ASTER_TLS_CERT && process.env.ASTER_TLS_KEY;
const ownerHandler = (req, res) => handler(req, res, false);
const privateServer = (handle) => tls
  ? https.createServer({
    cert: fs.readFileSync(process.env.ASTER_TLS_CERT),
    key: fs.readFileSync(process.env.ASTER_TLS_KEY),
  }, handle)
  : http.createServer(handle);
const ownerServer = privateServer(ownerHandler);
// A disc drive can take longer than the usual five minutes to hand over a large file.
ownerServer.requestTimeout = 60 * 60 * 1000;
ownerServer.listen(
  port,
  "127.0.0.1",
  () => console.log("throughline workspace: " + (tls ? "https" : "http") + "://localhost:" + port),
);
privateServer(viewerHandler(["localhost:" + viewerPort, "127.0.0.1:" + viewerPort], (req, name) => {
  const session = sessions.get((req.headers.cookie || "").match(/(?:^|; )aster=([A-Za-z0-9_-]+)/)?.[1]);
  const [uid, file] = name.replace(/\.json$/, "").split("/");
  const node = session && profiles[session.profile].nodes.find((n) => n.imaging?.uid === uid);
  if (!node) return;
  if (!file) return { body: imaging.viewerList(scanFolder, node) };
  const original = path.join(imaging.studyFolder(scanFolder, node), path.basename(file));
  return /^[0-9a-f]{24}\.dcm$/.test(file) && fs.existsSync(original) ? { file: original } : undefined;
})).listen(viewerPort, "127.0.0.1", () => console.log("Scan viewer: " + (tls ? "https" : "http") + "://localhost:" + viewerPort));
http.createServer((req, res) => handler(req, res, true)).listen(
  readerPort,
  "127.0.0.1",
  () => console.log("Share reader: http://localhost:" + readerPort),
);
