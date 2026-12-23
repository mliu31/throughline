// What the app does with the records themselves: reads a paper or a scan once, finds a record or the visit it belongs to,
// files what the patient adds under the place it came from, and takes in what a portal sent.
import { createHash } from "node:crypto";
import * as imaging from "../adapters/imaging.mjs";
import { paperLimit, readPaper, tooLarge } from "../adapters/paper.mjs";
import * as smart from "../adapters/smart.mjs";
import { required, today, txt } from "../http/input.mjs";
import * as gather from "./gather.mjs";
import { onRecord, whoseText } from "./identity.mjs";
import { otherFile } from "./kept-file.mjs";
import { linkedSources } from "./links.mjs";
import { sourceNamed } from "./model.mjs";

export default (app) => {
  const { files, profiles } = app, save = (key, db) => app.save(key, db);
  const paper = (n) => "paper/" + n.id;
  // A saved scan or paper record never changes, so each is read once.
  const readOnce = new Map();
  const once = (id, read) => {
    if (!readOnce.has(id)) { try { readOnce.set(id, read()); } catch { readOnce.set(id, {}); } }
    return readOnce.get(id);
  };
  const scanOf = (n) => once(n.id, () => imaging.scanOf(files, n));
  // The patient's name and birth date as their hospitals have them. A vendor's test records belong to a made-up patient.
  function identityOf(db) {
    const mine = db.nodes.filter((n) => db.sources[n.source] && !db.sources[n.source].sandbox), signedIn = Object.values(db.sources).filter((source) => source.lastSync);
    const seen = mine.flatMap((n) => {
      const who = n.imaging?.folder ? scanOf(n) : n.fullText?.text ? once(n.id + n.fullText.text.length, () => whoseText(n.fullText.text, today())) : undefined;
      return who ? [{ hospital: db.sources[n.source].name, name: who.name, birthDate: who.birthDate }] : [];
    });
    if (signedIn.length && !signedIn.some((source) => source.sandbox)) seen.push({ hospital: signedIn[0].name, name: db.patient, birthDate: db.birthDate });
    return onRecord(seen);
  }
  // What a paper record says, kept with it. It stays apart from the patient's own excerpt, so it never goes into a shared link.
  const readPapers = new Map(), paperKey = (bytes) => createHash("sha256").update(bytes).digest("hex");
  // A file the patient saved before, found by its fingerprint. New records keep theirs; an older one is worked out once, from its file.
  const fileKeys = new Map();
  function fileKeyOf(n) {
    if (n.kind !== "scan") return "";
    let known = n.fileKey || fileKeys.get(n.id);
    if (!known) {
      try { known = paperKey(files.read(paper(n))); } catch { return ""; }
      fileKeys.set(n.id, known);
    }
    return known;
  }
  function savedFile(db, key) {
    for (const n of db.nodes) {
      if (!key || fileKeyOf(n) !== key) continue;
      const visit = db.nodes.find((v) => v.kind === "visit" && v.paper === n.id);
      return { title: visit?.title || n.title, date: visit?.date || n.date, importedAt: n.importedAt || "" };
    }
    return null;
  }
  async function wordsOf(bytes, options) {
    const found = await readPaper(bytes, new Date().toLocaleDateString("en-CA"), options), { problem, text = "", scanned = false, pages = 0, read = 0 } = found;
    // A file that timed out or broke may open next time. One that is locked or has no words will not.
    if (problem === "unreadable" || problem === "kept") return { found };
    const words = { text, scanned, pages, read, ...(problem && { problem }) };
    readPapers.set(paperKey(bytes), words);
    if (readPapers.size > 5) readPapers.delete(readPapers.keys().next().value);
    return { found, words };
  }
  // A file as sent by the form. Any kind is kept whole as it arrived. A PDF, PNG or JPEG is told by its first bytes, because those the app can read and show.
  function paperBytes(data) {
    const bytes = Buffer.from(String(data || ""), "base64");
    if (!bytes.length) throw Error("This file is empty.");
    if (bytes.length > paperLimit) throw Error(tooLarge);
    const mime = bytes.subarray(0, 5).toString() === "%PDF-" ? "application/pdf"
      : bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" ? "image/png"
      : bytes.subarray(0, 3).toString("hex") === "ffd8ff" ? "image/jpeg" : otherFile;
    return { data: bytes, mime };
  }
  function getNode(db, id, kind) {
    const n = db.nodes.find((n) => n.id === id && (!kind || [kind].flat().includes(n.kind)));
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
  function confirmImport(item, importKey, owner, db) {
    const before = item && db.nodes.filter((n) => n.source === item.id).length;
    const filed = smart.confirm(importKey, owner, db);
    imaging.linkScans(db);
    if (item) gather.imported(item, before, db);
    return filed;
  }
  // Papers whose words were not finished when they were saved, read one at a time with far longer than a person would wait, so what a
  // paper says never depends on how busy the computer was.
  const givenUp = new Set();
  let rereading = false;
  function readTheRest(key) {
    const n = !rereading && !profiles[key].demo && profiles[key].nodes.find((n) => n.kind === "scan" && !n.fullText && !givenUp.has(n.id));
    if (!n) return;
    rereading = true;
    (async () => wordsOf(files.read(paper(n)), { wait: 180000, scanWait: 300000 }))().then(({ words }) => {
      const next = structuredClone(profiles[key]), saved = next.nodes.find(({ id }) => id === n.id);
      if (!words || !saved) return givenUp.add(n.id);
      saved.fullText = words;
      save(key, next);
    }).catch(() => givenUp.add(n.id)).finally(() => { rereading = false; readTheRest(key); });
  }
  return { paper, once, scanOf, identityOf, readPapers, paperKey, fileKeyOf, savedFile, wordsOf, paperBytes, getNode, visitPlacement, projection,
    chooseSource, dropEmptySources, confirmImport, readTheRest };
};
