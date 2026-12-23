// The history routes on the whole app: events handed out, an answer kept, and dates as the patient remembers them.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { once } from "node:events";
import { enter } from "../../tests/enter.mjs";
import { openStore } from "../adapters/store.mjs";
import { started, stopped } from "./app.test-help.mjs";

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

// Opens a store another program has open too, does one thing and closes it.
const inStore = (dir, work, options) => { const store = openStore(dir, options); try { return work(store); } finally { store.close(); } };

test("the app hands out events, keeps an answer, and accepts a date as the patient remembers it", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-events-"));
  const ports = await Promise.all([0, 0, 0].map(async () => { const probe = net.createServer(); probe.listen(0, "127.0.0.1"); await once(probe, "listening"); const { port } = probe.address(); probe.close(); await once(probe, "close"); return port; }));
  const owner = "http://localhost:" + ports[0];
  const child = spawn(process.execPath, ["server/server.mjs"], { env: { ...process.env, ASTER_DATA: dir, ASTER_PROFILE: "personal", PORT: String(ports[0]), SHARE_PORT: String(ports[1]), VIEWER_PORT: String(ports[2]),
    SHARE_BASE_URL: "", RECORDS_LOOKUP: "off", DIRECTORY_REFRESH: "off", JEFF_COMMAND: "" }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(async () => { await stopped(child); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  await started(child);
  const cookie = await enter(dir);
  const send = async (name, body) => { const r = await fetch(owner + "/api/" + name, { method: body ? "POST" : "GET", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: body && JSON.stringify(body) }); return { ok: r.ok, ...await r.json() }; };
  const knee = await send("entries", { kind: "problem", title: "Right Knee", text: "Right Knee", date: "Spring 2019" });
  assert.equal(knee.date, "2019-03-01");
  assert.ok((await send("entries", { kind: "note", title: "First time", text: "3/4/2020: hurt my right knee", date: "Summer 2020", problem: knee.id })).ok);
  assert.ok(!(await send("entries", { kind: "note", title: "x", text: "x", date: "Spring 2091" })).ok);
  assert.ok(!(await send("entries", { kind: "visit", title: "Clinic", date: "Spring 2019" })).ok, "a visit still needs its day");
  const visit = await send("entries", { kind: "visit", title: "North Clinic", date: "2020-03-09", problem: knee.id });
  const first = await send("events"), seen = first.events.find((e) => e.kind === "visit");
  assert.deepEqual(first.events.map((e) => [e.kind, e.shown]), [["injury", "Mar 4, 2020"], ["visit", "Mar 9, 2020"]]);
  assert.ok(first.links.every((l) => l.problem === knee.id && l.status === "confirmed") && first.links.length === 2);
  assert.ok(seen.records.includes(visit.id));
  assert.ok((await send("answer", { kind: "helped", evidence: seen.evidence[0].id, value: "little" })).ok);
  assert.ok(!(await send("answer", { kind: "helped", evidence: "made-up", value: "little" })).ok);
  const after = await send("events");
  assert.equal(after.events.find((e) => e.kind === "visit").helped, "little");
  assert.deepEqual(after.events.map((e) => e.id), first.events.map((e) => e.id));
  // The kind of care is the patient's to name, in their own words, and an empty answer takes it back.
  assert.ok((await send("answer", { kind: "specialty", evidence: seen.evidence[0].id, value: "  Sports  Medicine " })).ok);
  assert.equal((await send("events")).events.find((e) => e.kind === "visit").specialty, "Sports Medicine");
  assert.ok(!(await send("answer", { kind: "specialty", evidence: seen.evidence[0].id, value: "x".repeat(61) })).ok);
  assert.ok((await send("answer", { kind: "specialty", evidence: seen.evidence[0].id, value: "" })).ok);
  assert.equal((await send("events")).events.find((e) => e.kind === "visit").specialty, undefined);
  // A paper saved before its words were read is read afterward, and only then counts as having none.
  const letter = await send("scan", { data: (await textPdf([[72, 100, "Date of Injury: 4/2/2021"]])).toString("base64"), title: "Letter", date: "2021-05-01", site: "new", siteName: "North Clinic", problem: knee.id });
  let chart = await send("events");
  assert.equal(chart.left.find(({ why }) => why === "Not read yet") !== undefined, true);
  for (let i = 0; i < 60 && !chart.events.some((e) => e.start === "2021-04-02"); i++) { await new Promise((done) => setTimeout(done, 200)); chart = await send("events"); }
  assert.deepEqual(chart.events.find((e) => e.start === "2021-04-02").records, chart.records.filter((r) => r.nodes.includes(letter.id)).map((r) => r.id));
  const kept = inStore(dir, (store) => store.load("personal"));
  assert.equal(kept.answers.length, 1);
  assert.ok(!("events" in kept), "events are worked out, never saved");
});
