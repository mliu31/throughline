// Tests bringing in scan files: the originals are kept, and nothing is saved until the patient agrees.

import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { crc32, deflateRawSync } from "node:zlib";
import dcmjs from "dcmjs";
import * as imaging from "./imaging.mjs";
import { openStore } from "./store.mjs";
import { normalize, placeScans, seed } from "../records/model.mjs";

// Every store a test opens, here or in an app it starts, uses this key, so nothing is put in this computer's password store.
process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

// A store of its own for one test, closed and removed afterward.
async function tempStore(t, name = "store") {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-" + name + "-")), store = openStore(dir);
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  return { dir, store, files: store.files };
}
const fileNames = (files) => files.list("").map(({ name }) => name);

// A small but real DICOM file, written by the same library hospitals' tools use.
function scanFile(fields) {
  const { DicomDict, DicomMetaDictionary } = dcmjs.data;
  const file = new DicomDict(DicomMetaDictionary.denaturalizeDataset({ MediaStorageSOPClassUID: "1.2.840.10008.5.1.4.1.1.4", MediaStorageSOPInstanceUID: fields.SOPInstanceUID, TransferSyntaxUID: "1.2.840.10008.1.2.1", ImplementationClassUID: "1.2.3" }));
  file.dict = DicomMetaDictionary.denaturalizeDataset({ SOPClassUID: "1.2.840.10008.5.1.4.1.1.4", Modality: "MR", PatientName: "Sample^Pat", PatientBirthDate: "19900102", InstitutionName: "Northside Imaging",
    Rows: 2, Columns: 2, BitsAllocated: 8, BitsStored: 8, HighBit: 7, PixelRepresentation: 0, SamplesPerPixel: 1, PhotometricInterpretation: "MONOCHROME2", _vrMap: { PixelData: "OB" }, PixelData: new Uint8Array([1, 2, 3, 4]).buffer, ...fields });
  return Buffer.from(file.write());
}
function zipFile(entries, { encrypted = false } = {}) {
  const parts = [], directoryParts = [];
  let at = 0;
  for (const [name, data] of entries) {
    const title = Buffer.from(name), packed = deflateRawSync(data), fixed = Buffer.alloc(26);
    fixed.writeUInt16LE(20, 0); fixed.writeUInt16LE(encrypted ? 1 : 0, 2); fixed.writeUInt16LE(8, 4); fixed.writeUInt32LE(crc32(data), 10);
    fixed.writeUInt32LE(packed.length, 14); fixed.writeUInt32LE(data.length, 18); fixed.writeUInt16LE(title.length, 22);
    const local = Buffer.concat([Buffer.from("504b0304", "hex"), fixed, title, packed]), tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    directoryParts.push(Buffer.concat([Buffer.from("504b01021400", "hex"), fixed, tail, title]));
    parts.push(local);
    at += local.length;
  }
  const listing = Buffer.concat(directoryParts), end = Buffer.alloc(22);
  end.write("504b0506", "hex"); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(listing.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, listing, end]);
}

test("scans keep their original files, join their own reports, and stay out until the patient agrees", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "throughline-scans-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const report = (id, title, date, extra) => normalize({ resourceType: "DiagnosticReport", id, code: { text: title }, effectiveDateTime: date, category: [{ coding: [{ code: "RAD" }] }], ...extra }, "north", "epic-north");
  const db = seed(true);
  db.birthDate = "1990-01-02";
  db.nodes.push(report("knee", "MRI Knee", "2026-04-02", { identifier: [{ value: "ACC-1001" }] }), report("spine", "MRI Spine", "2026-05-02"), report("hand", "XR Hand", "2026-05-02"),
    report("reused", "MRI Brain", "2020-01-01", { identifier: [{ value: "ACC-1001" }] }));
  const knee = [1, 2].map((n) => scanFile({ StudyInstanceUID: "1.2.10", SeriesInstanceUID: "1.2.10.1", SOPInstanceUID: "1.2.10.1." + n, InstanceNumber: 3 - n, StudyDescription: "MRI KNEE: left/right", StudyDate: "20260402", AccessionNumber: "ACC-1001" }));
  const spine = scanFile({ StudyInstanceUID: "1.2.20", SeriesInstanceUID: "1.2.20.1", SOPInstanceUID: "1.2.20.1.1", InstanceNumber: 1, NumberOfFrames: 3, StudyDescription: "Spine", StudyDate: "20260502" });
  const stranger = scanFile({ StudyInstanceUID: "1.2.30", SeriesInstanceUID: "1.2.30.1", SOPInstanceUID: "1.2.30.1.1", StudyDate: "20250101", PatientBirthDate: "19550505", PatientName: "Other^Person" });
  const { files } = await tempStore(t, "scan-files"), scans = imaging.imports(root, files), send = (id, data, who = "me") => scans.receive(id, who, Readable.from([data.subarray(0, 50), data.subarray(50)]));
  const id = scans.begin("me");
  await send(id, zipFile([["../../escape.dcm", knee[0]], ["viewer.exe", Buffer.alloc(5000, 7)], ["more/inner.zip", zipFile([["spine", spine]])], ["torn", Buffer.concat([Buffer.alloc(128), Buffer.from("DICM"), Buffer.alloc(60, 9)])]]));
  await send(id, stranger);
  await assert.rejects(send(id, spine, "someone-else"), /expired/);
  const review = scans.review(id, "me", db);
  assert.deepEqual(review.studies.map(({ title, report: match, certain, otherPerson, images }) => [title, match, certain, otherPerson, images]), [
    ["Spine", "epic-north/DiagnosticReport/spine", false, false, 3],
    ["MRI KNEE: left/right", "epic-north/DiagnosticReport/knee", true, false, 1],
    ["MRI", "", undefined, true, 1],
  ]);
  assert.deepEqual([review.skipped, review.unreadable], [1, 1]);
  assert.equal(db.nodes.filter((n) => n.kind === "imaging").length, 0);
  assert.throws(() => scans.save(id, "me", [{ uid: "1.2.10", report: "dizzy" }], db), /report/);
  scans.save(id, "me", [{ uid: "1.2.10", report: "epic-north/DiagnosticReport/knee" }, { uid: "1.2.20", report: "" }], db);
  // The scan nobody picked is gone, and so is the waiting folder.
  assert.deepEqual(readdirSync(root), []);
  const saved = [...new Set(fileNames(files).map((name) => name.split("/")[1]))].sort();
  assert.equal(saved.length, 2);
  assert.match(saved[0], /^2026-04-02 MRI KNEE left right [0-9a-f]{8}$/);
  const node = db.nodes.find((n) => n.id === "imaging/1.2.10");
  assert.deepEqual([node.date, node.author, node.text], ["2026-04-02", "Northside Imaging", "MRI · 1 set · 1 image"]);
  const original = fileNames(files).find((name) => name.startsWith("imaging/" + saved[0]) && name.endsWith(".dcm"));
  assert.deepEqual(files.read(original), knee[0], "the original is kept byte for byte");

  // A second disc adds the images the first one left out.
  const again = scans.begin("me");
  await send(again, knee[0]);
  await send(again, knee[1]);
  assert.deepEqual(scans.review(again, "me", db).studies.map((study) => [study.saved, study.report]), [[true, "epic-north/DiagnosticReport/knee"]]);
  scans.save(again, "me", [{ uid: "1.2.10", report: "epic-north/DiagnosticReport/knee" }], db);
  assert.equal(db.nodes.filter((n) => n.kind === "imaging").length, 2);
  assert.equal(db.edges.filter((e) => e.label === imaging.imagesFor).length, 1);
  const [study] = imaging.viewerList(files, db.nodes.find((n) => n.id === "imaging/1.2.10")).studies;
  assert.deepEqual(study.series[0].instances.map(({ metadata }) => metadata.InstanceNumber), [1, 2]);
  assert.ok(!JSON.stringify(study).includes("PixelData"));
  // Every frame of a moving scan has its own entry, and the first carries the description.
  const [loop] = imaging.viewerList(files, db.nodes.find((n) => n.id === "imaging/1.2.20")).studies;
  assert.deepEqual(loop.series[0].instances.map(({ url, metadata }) => [url.split("?")[1], metadata.Rows]), [["frame=1", 2], ["frame=2", undefined], ["frame=3", undefined]]);

  // With no report, a scan goes to the hospital it names. The clinic after the name does not make another one.
  const scan = (id, author) => ({ id, kind: "imaging", source: "imaging", author });
  const discs = { sources: { own: { name: "River Clinic" } }, edges: [], nodes: [scan("a", "UW HEALTH - LAKE STREET CLINIC"), scan("b", "UW Health"), scan("c", "RIVER CLINIC"),
    scan("d", "THE IMAGING CENTER AT CEDAR HOLLOW"), scan("e", "Imported scan")] };
  placeScans(discs);
  placeScans(discs);
  assert.deepEqual(discs.nodes.map((n) => discs.sources[n.source]?.name), ["UW Health", "UW Health", "River Clinic", "The Imaging Center at Cedar Hollow", undefined]);
  assert.equal(Object.keys(discs.sources).length, 3);

  // A later portal import brings the report. Only a matching number joins it without asking.
  imaging.linkScans(db);
  assert.equal(db.edges.filter((e) => e.label === imaging.imagesFor).length, 1, "a likely match is never joined alone");
  db.nodes.push(report("late", "MRI Spine again", "2026-06-01", { identifier: [{ value: "urn:oid:1.2.20" }] }));
  imaging.linkScans(db);
  assert.equal(db.edges.find((e) => e.from === "imaging/1.2.20")?.to, "epic-north/DiagnosticReport/late");
  assert.equal(db.nodes.find((n) => n.id === "imaging/1.2.20").source, db.nodes.find((n) => n.id === "epic-north/DiagnosticReport/late").source, "a scan joins the source of its report");

  const locked = scans.begin("me");
  await assert.rejects(send(locked, zipFile([["a", knee[0]]], { encrypted: true })), /password/);
  await assert.rejects(send(locked, Buffer.concat([Buffer.from("504b0304", "hex"), Buffer.alloc(300, 1)])), /ZIP/);
  scans.cancel(locked, "me");
  assert.ok(!readdirSync(root).some((name) => name.startsWith(".")));
});

// Pretend hospitals. Loaded into the app's own process, so the whole run is real except for the portals.
