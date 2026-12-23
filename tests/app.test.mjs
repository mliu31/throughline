// Drives the whole app as its owner would, from sign-in to a shared report that expires or is taken back.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import dcmjs from "dcmjs";
import { once } from "node:events";
import { enter } from "./enter.mjs";
import { normalize, ids, seed, vendors } from "../server/records/model.mjs";
import { sourceVisits } from "../shared/history.js";
import { writeDraft } from "../server/requests/drafts.mjs";
import { openStore } from "../server/adapters/store.mjs";
import { appointmentsIn } from "../web/src/areas/journal/year.ts";
import { sheetOf } from "../web/src/areas/report/sheet.ts";

// A server a test runs. One that quits before it is ready says why, instead of leaving the test waiting.
const started = (child) => new Promise((ready, failed) => { let said = ""; child.stderr.on("data", (text) => { said += text; }); child.stdout.once("data", ready); child.once("exit", (code) => failed(Error("The server quit with " + code + ". " + said))); });

// A small but real DICOM file, written by the same library hospitals' tools use.
function scanFile(fields) {
  const { DicomDict, DicomMetaDictionary } = dcmjs.data;
  const file = new DicomDict(DicomMetaDictionary.denaturalizeDataset({ MediaStorageSOPClassUID: "1.2.840.10008.5.1.4.1.1.4", MediaStorageSOPInstanceUID: fields.SOPInstanceUID, TransferSyntaxUID: "1.2.840.10008.1.2.1", ImplementationClassUID: "1.2.3" }));
  file.dict = DicomMetaDictionary.denaturalizeDataset({ SOPClassUID: "1.2.840.10008.5.1.4.1.1.4", Modality: "MR", PatientName: "Sample^Pat", PatientBirthDate: "19900102", InstitutionName: "Northside Imaging",
    Rows: 2, Columns: 2, BitsAllocated: 8, BitsStored: 8, HighBit: 7, PixelRepresentation: 0, SamplesPerPixel: 1, PhotometricInterpretation: "MONOCHROME2", _vrMap: { PixelData: "OB" }, PixelData: new Uint8Array([1, 2, 3, 4]).buffer, ...fields });
  return Buffer.from(file.write());
}

// A text PDF with each piece of text at its own place: [x, y, words].
async function textPdf(pieces, options = {}) {
  const { default: PDFDocument } = await import("pdfkit"), doc = new PDFDocument({ size: "LETTER", ...options }), chunks = [];
  const done = new Promise((resolve) => doc.on("data", (chunk) => chunks.push(chunk)).on("end", () => resolve(Buffer.concat(chunks))));
  doc.fontSize(10);
  for (const [x, y, words] of pieces) doc.text(words, x, y, { lineBreak: false });
  if (!pieces.length) doc.rect(50, 50, 200, 200).fill("#888");
  doc.end();
  return done;
}

// Every store a test opens, here or in an app it starts, uses this key, so nothing is put in this computer's password store.
process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

// Opens a store another program has open too, does one thing and closes it.
const inStore = (dir, work, options) => { const store = openStore(dir, options); try { return work(store); } finally { store.close(); } };

async function freePort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const p = server.address().port;
  await new Promise((r) => server.close(r));
  return p;
}
test("owner workflows, shared snapshot, expiration, revocation, and reader isolation", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "aster-test-")),
    port = await freePort(),
    reader = await freePort(),
    viewer = await freePort();
  const owner = "http://127.0.0.1:" + port;
  const initial = seed();
  initial.shares.push({
    id: "expired",
    hash: createHash("sha256").update("expired-fixture").digest("hex"),
    expires: "2000-01-01T00:00:00Z",
  });
  initial.nodes.push({
    id: "epic/DiagnosticReport/xray", kind: "test", source: "epic", title: "Chest X-ray", text: "Chest X-ray", date: "2026-05-14",
    attachments: [{ title: "Narrative", contentType: "text/html", available: true,
      data: Buffer.from("<p>No acute findings.</p>").toString("base64") }],
  });
  // A procedure holds one category, where other records hold a list.
  initial.nodes.push(normalize({ resourceType: "Procedure", id: "scope", category: { coding: [{ code: "387713003" }] }, code: { text: "Knee arthroscopy" } }, "epic"));
  await writeFile(path.join(dir, "demo.json"), JSON.stringify(initial));
  const child = spawn(process.execPath, ["server/server.mjs"], {
    env: {
      ...process.env,
      ASTER_DATA: dir,
      ASTER_PROFILE: "demo",
      PORT: String(port),
      SHARE_PORT: String(reader),
      VIEWER_PORT: String(viewer),
      SHARE_BASE_URL: "",
      RECORDS_LOOKUP: "off",
      DIRECTORY_REFRESH: "off",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    const done = once(child, "exit");
    child.kill();
    await done;
    await rm(dir, { recursive: true, force: true });
  });
  await started(child);
  let cookie = await enter(dir);
  assert.equal((await fetch("http://127.0.0.1:" + reader + "/s/expired-fixture")).status, 410);
  const send = async (p, b) => {
    const r = await fetch(owner + "/api/" + p, {
      method: b ? "POST" : "GET",
      headers: { cookie, origin: owner, "Content-Type": "application/json" },
      body: b ? JSON.stringify(b) : undefined,
    });
    assert.equal(r.status, 200, p);
    return r.json();
  };
  const report = await fetch(owner + "/api/attachment?index=0&id=" + encodeURIComponent("epic/DiagnosticReport/xray"), { headers: { cookie } });
  assert.equal(await report.text(), "<p>No acute findings.</p>");
  assert.match(report.headers.get("content-type"), /^text\/html/);
  assert.match(report.headers.get("content-security-policy"), /^sandbox; default-src 'none'/);
  const callback = await fetch(owner + "/oauth/callback?code=a%22b&state=unknown", { headers: { cookie } });
  const page = await callback.text();
  assert.equal(callback.status, 200);
  assert.match(page, /url=\/oauth\/import\?code=a%22b&amp;state=unknown"/);
  const imported = await fetch(owner + "/oauth/import?code=a&state=unknown", { headers: { cookie }, redirect: "manual" });
  assert.equal(imported.status, 303);
  assert.match(imported.headers.get("location"), /syncError=.*expired/);
  // A patient adds a hospital by its place in the shipped list, never by an address the browser sends.
  const post = (p, b) => fetch(owner + "/api/" + p, { method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: JSON.stringify(b) });
  await send("workspace", { open: "personal" });
  const [hospital] = await send("health-systems?q=UW%20Health");
  const listed = Object.keys((await send("state")).sources);
  await send("health-system", { id: hospital.id, name: hospital.name, issuer: "https://attacker.example" });
  const added = (await send("state")).sources[hospital.id];
  assert.deepEqual([added.name, added.issuer, added.lastSync], ["UW Health", vendors.epic.issuer, null]);
  for (const [p, b] of [["health-system", hospital], ["health-system", { id: "epic-0", name: "Nowhere" }], ["health-system-remove", { id: "__proto__" }], ["connect", { source: "epic-0" }]]) {
    assert.equal((await post(p, b)).status, 400, p);
  }
  await send("health-system-remove", { id: hospital.id });
  assert.deepEqual(Object.keys((await send("state")).sources), listed);
  // Reading a paper saves nothing. Another site cannot ask for it.
  const readable = (body, from = owner) => fetch(owner + "/api/paper-read", { method: "POST", headers: { cookie, origin: from, "Content-Type": "application/octet-stream" }, body });
  const beforeReading = (await send("state")).nodes.length, paperFound = await (await readable(await textPdf([[72, 100, "Date of Service: 04/02/2026"], [72, 116, "DOB: 05/05/1955"]]))).json();
  assert.deepEqual([paperFound.date[0].value, paperFound.born, (await send("state")).nodes.length], ["2026-04-02", undefined, beforeReading]);
  assert.equal((await readable("%PDF-1.4", "https://attacker.example")).status, 403);
  assert.equal((await readable(Buffer.alloc(100 * 1024 * 1024 + 1))).status, 413);
  // Scans go in as plain files and come back only through the viewer's own address, for the signed-in workspace.
  const upload = (id, body, from = owner) => fetch(owner + "/api/imaging-file?id=" + id, { method: "POST", headers: { cookie, origin: from, "Content-Type": "application/octet-stream" }, body });
  const { id: scanImport } = await send("imaging-start", {});
  const picture = scanFile({ StudyInstanceUID: "1.2.40", SeriesInstanceUID: "1.2.40.1", SOPInstanceUID: "1.2.40.1.1", StudyDate: "20260402" });
  assert.equal((await upload(scanImport, picture, "https://attacker.example")).status, 403);
  assert.equal((await upload(scanImport, picture)).status, 200);
  assert.equal((await send("imaging?id=" + scanImport)).studies.length, 1);
  await send("imaging-save", { id: scanImport, studies: [{ uid: "1.2.40", report: "" }] });
  // A file goes under the place it came from. A place with no files left goes away.
  const sourceOf = async (id) => { const { nodes, sources } = await send("state"); const n = nodes.find((item) => item.id === id); return sources[n.parent || n.source]?.name; };
  await send("record-move", { id: "imaging/1.2.40", site: "new", siteName: "Corner  Clinic" });
  assert.equal(await sourceOf("imaging/1.2.40"), "Corner Clinic");
  const paper = await send("scan", { data: Buffer.from("%PDF-1.4").toString("base64"), title: "Letter", date: "2026-11-01", site: "new", siteName: "corner clinic" });
  const withFiles = await send("state"), own = withFiles.nodes.find((n) => n.id === paper.id).source;
  assert.equal(own, withFiles.nodes.find((n) => n.id === "imaging/1.2.40").parent, "one name is one source");
  assert.equal(withFiles.configured[own], false);
  await assert.rejects(send("record-move", { id: paper.id, site: "constructor" }));
  await send("record-move", { id: paper.id, site: "new", siteName: "UW Health" });
  assert.equal(Object.keys((await send("state")).sources).length, listed.length + 3, "where it was done, and both places named");
  // Adding the real hospital later takes over the files kept under its name.
  await send("health-system", { id: hospital.id, name: hospital.name });
  const joined = await send("state");
  assert.ok(Object.hasOwn(joined.sources, hospital.id) && Object.values(joined.sources).filter(({ name }) => name === "UW Health").length === 1);
  assert.equal(joined.nodes.find((n) => n.id === paper.id).parent, hospital.id);
  await send("record-move", { id: paper.id, site: "none" });
  assert.equal((await send("state")).nodes.find((n) => n.id === paper.id).parent, undefined);
  // A paper record becomes a visit, with the page kept under it.
  const paperVisit = await send("paper-visit", { data: Buffer.from("%PDF-1.4 knee").toString("base64"), fileName: "knee.pdf", title: "Harbor Knee Clinic", date: "2026-03-04", clinician: "Ann Lee, MD", diagnosis: "Meniscus tear" });
  const afterVisit = await send("state"), kept = afterVisit.nodes.find((n) => n.id === paperVisit.paper);
  assert.deepEqual([paperVisit.kind, paperVisit.clinicians, kept.kind, kept.title, afterVisit.sources[kept.source].name, afterVisit.visitPlacements[kept.id].visitId, afterVisit.visitStories[paperVisit.id].diagnosis],
    ["visit", ["Ann Lee, MD"], "scan", "knee", "Harbor Knee Clinic", paperVisit.id, "Meniscus tear"]);
  const visitsBefore = afterVisit.nodes.length;
  assert.equal((await post("paper-visit", { data: "", title: "X", date: "2026-03-04" })).status, 400, "no file at all");
  assert.equal((await post("paper-visit", { data: Buffer.from("%PDF-1.4").toString("base64"), title: "X", date: "2999-01-01" })).status, 400, "only a visit that has happened");
  assert.equal((await send("state")).nodes.length, visitsBefore, "a refused paper visit saves nothing");
  // A file of any other kind is kept whole under its visit, read as nothing, and handed back as a file to save.
  const solid = Buffer.from("solid jaw\nendsolid jaw"), unread = await (await readable(solid)).json();
  assert.deepEqual([unread.problem, unread.saved], ["kept", null]);
  const jawVisit = await send("paper-visit", { data: solid.toString("base64"), fileName: "upper jaw.STL", title: "Harbor Dental", date: "2026-03-05" });
  const jaw = (await send("state")).nodes.find((n) => n.id === jawVisit.paper), handed = await fetch(owner + "/api/scan?id=" + jaw.id, { headers: { cookie } });
  assert.deepEqual([jaw.title, jaw.ending, jaw.mime, jaw.fullText, handed.headers.get("content-type"), handed.headers.get("content-disposition"), Buffer.from(await handed.arrayBuffer()).equals(solid)],
    ["upper jaw", "stl", "application/octet-stream", undefined, "application/octet-stream", "attachment; filename*=UTF-8''upper%20jaw.stl", true]);
  assert.equal((await (await readable(solid)).json()).saved?.title, "Harbor Dental", "the same file is spotted, whatever kind it is");
  // Reading the same file again says where it was saved, but still reads it.
  const again = await (await readable(Buffer.from("%PDF-1.4 knee"))).json();
  assert.deepEqual([again.saved?.title, again.saved?.date], ["Harbor Knee Clinic", "2026-03-04"], "the same file is spotted");
  assert.equal((await (await readable(Buffer.from("%PDF-1.4 elbow"))).json()).saved, null, "a different file is not");
  const scanViewer = "http://127.0.0.1:" + viewer, list = await fetch(scanViewer + "/scans/1.2.40.json", { headers: { cookie } });
  assert.match(list.headers.get("content-security-policy"), /connect-src 'self' data: blob:;/);
  const { url: pictureUrl } = (await list.json()).studies[0].series[0].instances[0];
  assert.match(await (await fetch(scanViewer + "/app-config.js")).text(), /window\.config = [\s\S]*plane-bar/);
  const address = scanViewer + pictureUrl.replace("dicomweb:", "");
  assert.deepEqual(Buffer.from(await (await fetch(address, { headers: { cookie } })).arrayBuffer()), picture);
  assert.equal((await fetch(address)).status, 404, "no session, no scan");
  assert.equal((await fetch(scanViewer + "/scans/1.2.40/..%2fscan.json", { headers: { cookie } })).status, 404);
  assert.equal((await fetch(scanViewer + "/scans/1.2.40.json", { method: "POST", headers: { cookie } })).status, 405);
  const { ids: [letterId] } = await send("request-create", { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St", phone: "555-0100", email: "pat@example.com", others: ["Lakeside"], scans: true, typedSignature: true });
  const letter = await fetch(owner + "/api/request-letter?id=" + letterId, { headers: { cookie } });
  assert.deepEqual([letter.status, letter.headers.get("content-type")], [200, "application/pdf"]);
  assert.match(await (await fetch(owner + "/api/request-email?id=" + letterId + "&to=records%40lakeside.example", { headers: { cookie } })).text(), /^To: records@lakeside\.example\r?$/m);
  await send("request-update", { id: letterId, action: "sent", method: "fax", date: new Date().toLocaleDateString("en-CA") });
  const tracked = await send("state");
  assert.ok(tracked.recordRequests[0].due > tracked.recordRequests[0].created);
  assert.ok(!JSON.stringify(tracked).includes("MAIL_PASSWORD"));
  assert.notEqual((await fetch(owner + "/api/request-letter?id=" + letterId)).status, 200, "no session, no letter");
  // An agent's draft waits for the patient's details, becomes one signed letter, and is still not sent.
  const drafted = (hospital, to) => inStore(dir, ({ files }) => writeDraft(files, { hospital, method: "fax", to, page: "https://riverside.example/records" }, "2026-12-13"));
  const { id: draftId } = drafted("Riverside", "(555) 010-0199");
  assert.deepEqual((await send("state")).agentDrafts.map((d) => d.hospital), ["Riverside"]);
  const me = { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St", phone: "555-0100", email: "pat@example.com", scans: true, chart: true, others: ["Riverside"] };
  assert.equal((await post("request-create", me)).status, 400, "no signature yet");
  const { ids: [fromDraft] } = await send("request-create", { ...me, typedSignature: true });
  assert.equal((await post("request-create", { ...me, others: ["Lakeview"] })).status, 400, "every request is signed again");
  const reviewed = async () => { const now = await send("state"); return { drafts: now.agentDrafts.length, request: now.recordRequests.find((r) => r.id === fromDraft) }; };
  let { drafts, request: riverside } = await reviewed();
  assert.deepEqual([drafts, riverside.hospital, riverside.sent, riverside.contacts[0].to], [0, "Riverside", [], "(555) 010-0199"]);
  // A later draft only updates where to send the letter, and goes away once the patient sends it.
  drafted("riverside", "(555) 010-0200");
  ({ drafts, request: riverside } = await reviewed());
  assert.deepEqual([drafts, riverside.contacts[0].to], [0, "(555) 010-0200"]);
  await send("request-update", { id: fromDraft, action: "sent", method: "fax", date: new Date().toLocaleDateString("en-CA"), to: "(555) 010-0200" });
  assert.deepEqual(inStore(dir, ({ files }) => files.list("draft/")), []);
  assert.equal((await reviewed()).request.contacts[0].to, "(555) 010-0200");
  const { id: unwanted } = drafted("Hillside", "(555) 010-0300");
  await send("request-draft-remove", { id: unwanted });
  assert.equal((await send("state")).agentDrafts.length, 0);
  await send("workspace", { open: "demo" });
  assert.deepEqual((await send("state")).recordRequests, []);
  assert.notEqual((await fetch(owner + "/api/request-letter?id=" + letterId, { headers: { cookie } })).status, 200, "the sample workspace cannot open personal letters");
  assert.equal((await post("request-create", { others: ["Lakeside"] })).status, 400);
  assert.equal((await fetch(address, { headers: { cookie } })).status, 404, "the sample workspace cannot open personal scans");
  assert.equal((await post("imaging-start", {})).status, 400);
  assert.equal((await post("health-system", hospital)).status, 400, "sample records stay separate");
  const workspace=await send("state")
  assert.deepEqual(workspace.nodes.find(n => n.title === "Knee arthroscopy").searches, ["Procedure · 387713003"]);
  assert.equal(appointmentsIn(await send("events"),workspace.nodes,2026).length,2,"the sample's appointments are counted")
  const original = await send("source?id=" + encodeURIComponent(ids.bp));
  await send("visit-placement", { recordId: ids.bp, visitId: ids.review });
  const placed = await send("state");
  assert.equal(sourceVisits(placed, "epic").visits[0].records.some(record => record.id === ids.bp), false);
  assert.ok(sourceVisits(placed, "athena").visits[0].records.some(record => record.id === ids.bp && record.placedByPatient));
  const saved = inStore(dir, (store) => store.load("demo"));
  assert.equal(saved.visitPlacements[ids.bp].visitId, ids.review);
  assert.deepEqual(await send("source?id=" + encodeURIComponent(ids.bp)), original);
  const invalidPlacement = await fetch(owner + "/api/visit-placement", {
    method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" },
    body: JSON.stringify({ recordId: ids.bp, visitId: "unknown-visit" }),
  });
  assert.equal(invalidPlacement.status, 400);
  assert.equal((await post("visit-placement", { recordId: ids.bp, visitId: "event:unknown" })).status, 400);
  await send("visit-placement", { recordId: ids.bp, visitId: "" });
  assert.ok(sourceVisits(await send("state"), "epic").visits[0].records.some(record => record.id === ids.bp && !record.placedByPatient));
  const tag = (visitId, body) => send("visit-tag", { visitId, on: true, ...body });
  await tag(ids.cardio, { problem: "dizzy" });
  const { problem: backPain } = await tag(ids.cardio, { title: "Back pain" });
  await send("visit-story", { visitId: ids.cardio, diagnosis: " Maybe a strain " });
  for (const e of (await send("state")).edges.filter(e => e.label === "discussed at" && e.to === ids.review)) await tag(ids.review, { problem: e.from, on: false });
  await tag(ids.review, { title: "back PAIN" });
  const tagged = await send("state");
  const tagsOn = visitId => tagged.edges.filter(e => e.label === "discussed at" && e.to === visitId).map(e => e.from).sort();
  assert.deepEqual(tagsOn(ids.cardio), [backPain, "dizzy"].sort());
  assert.deepEqual(tagsOn(ids.review), [backPain]);
  assert.deepEqual(tagged.visitStories, { [ids.cardio]: { diagnosis: "Maybe a strain" } });
  await tag(ids.cardio, { problem: backPain, on: false });
  await tag(ids.review, { problem: backPain, on: false });
  await tag(ids.review, { problem: "dizzy" });
  await send("visit-story", { visitId: ids.cardio });
  const untagged = await send("state");
  assert.deepEqual([untagged.visitStories, untagged.edges.filter(e => e.label === "discussed at" && e.from === backPain)], [{}, []]);
  const badTag = await fetch(owner + "/api/visit-tag", {
    method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" },
    body: JSON.stringify({ visitId: ids.cardio, problem: ids.bp, on: true }),
  });
  assert.equal(badTag.status, 400);
  // A yes to a suggestion is the same tag, once. A no is kept for that visit and makes no problem.
  const answer = (title, yes) => send("suggestion", { visitId: ids.cardio, title, yes });
  await answer("Knee problem", true);
  await answer("knee PROBLEM", true);
  await answer("Asthma", false);
  const answered = await send("state"), knees = answered.nodes.filter(n => n.kind === "problem" && /^knee problem$/i.test(n.title));
  assert.equal(knees.length, 1);
  assert.equal(answered.edges.filter(e => e.label === "discussed at" && e.from === knees[0].id && e.to === ids.cardio).length, 1);
  assert.ok(answered.edges.some(e => e.label === "discussed at" && e.from === "dizzy" && e.to === ids.cardio), "other tags stay");
  assert.deepEqual(answered.notProblems, { [ids.cardio]: ["Back pain", "Asthma"], [ids.review]: ["Back pain"] }, "a tag taken off is a no as well");
  assert.ok(!answered.nodes.some(n => n.kind === "problem" && n.title === "Asthma"));
  assert.deepEqual([answered.suggestions, answered.suggesting], [{}, false], "the made-up patient gets no suggestions");
  await send("integration",{name:"Jane"})
  await send("integration",{name:" jane "})
  assert.equal((await send("state")).integrationRequests.length,1)
  await send("entries",{kind:"visit",date:"2026-05-14",specialty:"Physical therapy",attended:"yes",title:"Gym PT",text:"Follow-up"})
  assert.equal(appointmentsIn(await send("events"),(await send("state")).nodes,2026).length,3,"a visit the patient adds is counted")
  const entry = await send("entries", {
    kind: "problem",
    title: "Unexplained ringing",
    date: "2026-11-01",
    text: "Ringing in one ear.",
  });
  const journal = await send("entries", {
    kind: "note",
    title: "Before the visit",
    text: "Still present",
    date: "2026-11-02",
    problem: entry.id,
    feedback: "PRIVATE-FEEDBACK",
    outcome: "Unchanged",
  });
  await send("resolution", { id: entry.id, date: "2026-11-03" });
  assert.equal((await send("state")).nodes.find(n => n.id === entry.id).resolvedOn, "2026-11-03");
  await send("resolution", { id: entry.id, date: "" });
  assert.equal((await send("state")).nodes.find(n => n.id === entry.id).resolvedOn, undefined);
  await send("link", {
    from: journal.id,
    to: ids.cardio,
    label: "discussed at",
    reason: "My later encounter.",
  });
  const draft = await send("drafts", { consent: true });
  await send("draft-action", {
    id: draft.id,
    action: "approve",
    text: "Edited synthetic note",
    problem: entry.id,
  });
  const paperFile = await textPdf([[72, 100, "Provider: Jordan Smith, MD"], [72, 140, "WHOLEPAGE words about the patient."]]);
  const { id: paperId } = await send("scan", {
    data: paperFile.toString("base64"),
    practice: "Paper practice",
    title: "Scan",
    date: "2026-11-01",
    problem: entry.id,
    text: "Paper excerpt",
  });
  const state = await send("state");
  assert.equal(state.drafts.length, 0);
  assert.equal(state.nodes.filter((n) => n.kind === "scan").length, 1);
  // Added before its words were read, as older ones were, so it is read when it is first opened, and then kept.
  const wordsKept = async () => (await send("state")).nodes.find((n) => n.id === paperId).fullText;
  assert.equal(await wordsKept(), undefined);
  const paperWords = await send("paper-text", { id: paperId });
  assert.deepEqual(paperWords, { text: "Provider: Jordan Smith, MD\n\nWHOLEPAGE words about the patient.", scanned: false, pages: 1, read: 1 });
  assert.deepEqual(await wordsKept(), paperWords);
  // A file read while the form was open keeps its words as it is saved.
  const followUp = await textPdf([[72, 100, "Visit Date: 01/02/2025 and more"]]);
  await (await readable(followUp)).json();
  const second = await send("scan", { data: followUp.toString("base64"), title: "Second", date: "2025-01-02", practice: "Paper practice" });
  assert.equal((await send("state")).nodes.find((n) => n.id === second.id).fullText.text, "Visit Date: 01/02/2025 and more");
  assert.equal((await fetch(owner + "/api/paper-text", { method: "POST", headers: { cookie, origin: "https://attacker.example", "Content-Type": "application/json" }, body: JSON.stringify({ id: paperId }) })).status, 403);
  const agent = (name, args) => JSON.parse(JSON.parse(spawnSync(process.execPath, ["mcp.mjs"], { encoding: "utf8", env: { ...process.env, ASTER_PROFILE: "demo", ASTER_DATA: dir },
    input: [["initialize", {}], ["tools/call", { name, arguments: args }]].map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params })).join("\n") + "\n" }).stdout.trim().split("\n")[1]).result.content[0].text);
  assert.deepEqual(agent("search_records", { query: "wholepage" }).records.map(({ id }) => id), [paperId]);
  assert.match(agent("get_record", { id: paperId }).fullText.text, /WHOLEPAGE/);
  // A report is made from the events the app shows, by the same code the page uses. The link holds that and nothing else.
  const events = await send("events"), made = (id) => { const sheet = sheetOf(events, id); return { title: sheet.title, name: state.patient, prepared: "Nov 3, 2026", parts: sheet.parts.map(({ title, rows }) => ({ title, rows, more: "" })) }; };
  const dizzy = made("dizzy"), attempt = (p, body) => fetch(owner + "/api/" + p, { method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assert.doesNotMatch(JSON.stringify(dizzy), /WHOLEPAGE|PRIVATE-FEEDBACK/);
  const snap = await send("share", { problem: "dizzy", days: 1, report: { ...dizzy, why: "Why <script>alert(1)</script>", questions: ["What now?"], private: "PRIVATE-FEEDBACK" } });
  const issued = (await send("state")).shares.find((s) => s.problem === "dizzy");
  assert.equal(Date.parse(snap.expires) - Date.parse(issued.created), 86400000);
  assert.deepEqual([issued.hash, issued.snapshot], [undefined, undefined], "the page never gets the secret part back");
  const html = await (await fetch(snap.url)).text();
  assert.match(html, /May\s20,\s2026<\/span><span><b>[^<]*<\/b>.*Dr\. Lena Patel, Campbell Clinic/);
  assert.match(html, /<h2>My Questions<\/h2><ul><li>What now\?/);
  assert.match(html, /Why &lt;script&gt;/);
  assert.doesNotMatch(html, /PRIVATE-FEEDBACK|WHOLEPAGE|<script|In Short/);
  assert.equal((await fetch(new URL("/api/state", snap.url))).status, 404);
  // A part the patient left out is not in the link, and a link stays as it was made.
  const part = await send("share", { problem: "dizzy", days: 7, report: { ...dizzy, why: "Still dizzy", parts: dizzy.parts.filter(({ title }) => title !== "Visits") } });
  assert.doesNotMatch(await (await fetch(part.url)).text(), /Visits|Lena Patel/);
  assert.equal(await (await fetch(snap.url)).text(), html);
  assert.deepEqual(await Promise.all([{ problem: "dizzy", days: 3, report: dizzy }, { problem: "nobody", days: 1, report: dizzy }, { problem: "dizzy", days: 1, report: { title: "Dizziness" } }].map(async (body) => (await attempt("share", body)).status)), [400, 400, 400]);
  await send("revoke", { id: issued.id });
  assert.equal((await fetch(snap.url)).status, 410);
  assert.equal((await fetch(part.url)).status, 200);
  // What the patient writes is kept for one problem, and goes with it when a problem the records name becomes theirs.
  await send("report-words", { problem: "dizzy", words: { doctor: "Dr. Ana Ruiz\n", why: "Line one\nLine two", extra: "no" } });
  assert.deepEqual((await send("state")).reportWords, { dizzy: { doctor: "Dr. Ana Ruiz", why: "Line one\nLine two", short: "", questions: "" } });
  assert.equal((await attempt("report-words", { problem: ids.bp, words: {} })).status, 400);
  const named = events.problems.find((problem) => problem.found);
  assert.ok(named, "the made-up records name a problem");
  await send("report-words", { problem: named.id, words: { questions: "Is it the new dose?" } });
  const { problem: taken } = await send("found-problem", { id: named.id, yes: true }), moved = (await send("state")).reportWords;
  assert.deepEqual([moved[taken].questions, named.id in moved, moved.dizzy.doctor], ["Is it the new dose?", false, "Dr. Ana Ruiz"]);
  await send("workspace", { open: "personal" });
  assert.equal((await send("state")).nodes.filter((n) => n.source && ![paper.id, "imaging/1.2.40", paperVisit.id, paperVisit.paper, jawVisit.id, jawVisit.paper].includes(n.id)).length, 0);
});
