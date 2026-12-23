// Original scans: the DICOM files a hospital hands over on a disc, in a folder, or in a ZIP.
// Every file is kept exactly as it arrived. Nothing here uses the network.
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import dcmjs from "dcmjs";
import yauzl from "yauzl";
import { readable } from "../records/model.mjs";
import { edge, reportType } from "../records/model.mjs";
import { scanPurpose } from "../records/scan-purpose.mjs";

dcmjs.log.setLevel("silent");
dcmjs.log.getLogger("validation.dcmjs").setLevel("silent");
const { DicomMessage, DicomMetaDictionary } = dcmjs.data;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const headerBytes = 4 * 1024 * 1024, largestFile = 2 * 1024 ** 3, largestImport = 100 * 1024 ** 3, idle = 60 * 60 * 1000;

const typeNames = { CT: "CT scan", MR: "MRI", US: "Ultrasound", CR: "X-ray", DX: "X-ray", RG: "X-ray", MG: "Mammogram", PT: "PET scan", NM: "Nuclear medicine scan",
  XA: "X-ray video", RF: "X-ray video", ES: "Endoscopy", IO: "Dental X-ray", PX: "Dental X-ray", BMD: "Bone density scan", ECG: "ECG", OP: "Eye photo", OPT: "Eye scan" };
const typeWords = { CT: /\bct\b|\bcta\b|tomograph/i, MR: /\bmr[ia]?\b|magnetic/i, US: /\bus\b|ultraso|\becho|doppler|sonogra/i, CR: /x-?ray|\bxr\b|radiograph|\bviews?\b/i,
  MG: /mammo|tomosynth|\bmg\b/i, PT: /\bpet\b/i, NM: /nuclear|scintigra|\bnm\b|spect\b|bone scan/i, XA: /angio|fluoro|\bxa\b/i, RF: /fluoro|swallow|\brf\b/i };
typeWords.DX = typeWords.RG = typeWords.CR;
// These travel with a scan and describe it. They are not pictures of the patient or the reason for the visit.
const supporting = new Set(["SR", "PR", "KO", "SEG", "RTSTRUCT", "RTPLAN", "RTDOSE", "REG", "DOC", "OT"]);

const isDicom = (bytes) => bytes.length >= 132 && bytes.toString("latin1", 128, 132) === "DICM";
const isZip = (bytes) => bytes.length >= 4 && ["504b0304", "504b0506"].includes(bytes.toString("hex", 0, 4));
const text = (value) => {
  const first = Array.isArray(value) ? value[0] : value;
  return String(first?.Alphabetic ?? first ?? "").replace(/\0/g, "").trim();
};
function day(value) {
  const digits = text(value).replace(/[.\-]/g, "").slice(0, 8);
  const date = /^\d{8}$/.test(digits) ? digits.replace(/(....)(..)(..)/, "$1-$2-$3") : "";
  return date && !Number.isNaN(Date.parse(date)) ? date : "";
}
const personName = (value) => {
  const [family, given, middle] = text(value).split("^");
  return [given, middle, family].filter(Boolean).join(" ");
};
// Some ultrasounds store colors as a numbered table. The viewer needs the table to show them.
function colors(value) {
  const bytes = Array.isArray(value) ? value[0] : value;
  return bytes instanceof ArrayBuffer ? { InlineBinary: Buffer.from(bytes).toString("base64") }
    : ArrayBuffer.isView(bytes) ? { InlineBinary: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64") } : undefined;
}
// Plain values only. The picture itself and the maker's private fields stay in the original file.
function plain(value) {
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) return value;
  if (typeof value !== "object" || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return undefined;
  if (Array.isArray(value)) {
    const items = value.map(plain);
    return items.includes(undefined) ? undefined : items;
  }
  return Object.fromEntries(Object.entries(value).filter(([key]) => /^[A-Z]/.test(key) && key !== "PixelData")
    .map(([key, entry]) => [key, /PaletteColorLookupTableData$/.test(key) ? colors(entry) : plain(entry)]).filter(([, entry]) => entry !== undefined));
}
function parse(bytes) {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const file = DicomMessage.readFile(buffer, { untilTag: "7FE00010", includeUntilTagValue: false, ignoreErrors: true });
  return { ...plain(DicomMetaDictionary.naturalizeDataset(file.dict)),
    AvailableTransferSyntaxUID: text(DicomMetaDictionary.naturalizeDataset(file.meta).TransferSyntaxUID) };
}
export const headerOf = (bytes) => {
  // The description comes before the picture, so the start of the file is nearly always enough.
  try { const data = parse(bytes.subarray(0, headerBytes)); if (bytes.length <= headerBytes || text(data?.SOPInstanceUID)) return data; } catch (error) { if (bytes.length <= headerBytes) throw error; }
  return parse(bytes);
};
export function readHeader(file) {
  const size = fs.statSync(file).size, fd = fs.openSync(file, "r");
  try {
    const read = (length) => {
      const bytes = Buffer.alloc(length);
      return bytes.subarray(0, fs.readSync(fd, bytes, 0, length, 0));
    };
    // The description comes before the picture, so the start of the file is nearly always enough.
    let data;
    try {
      data = parse(read(Math.min(size, headerBytes)));
    } catch (error) {
      if (size <= headerBytes) throw error;
    }
    if (size > headerBytes && !text(data?.SOPInstanceUID)) data = parse(read(size));
    return data;
  } finally {
    fs.closeSync(fd);
  }
}

// Who a saved scan is of, and where it was taken.
export function scanOf(files, node) {
  const first = headerOf(files.read(files.list(studyPlace(node)).find(({ name }) => !name.endsWith("/scan.json")).name));
  return { name: personName(first.PatientName), birthDate: day(first.PatientBirthDate), address: text(first.InstitutionAddress) };
}

// One import waits in its own folder until the patient has looked it over.
// What is being brought in waits in `root` until then. What is kept goes into `files`.
export function imports(root, files) {
  const waiting = new Map(), prefix = ".waiting-";
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  for (const name of fs.readdirSync(root)) if (name.startsWith(prefix)) fs.rmSync(path.join(root, name), { recursive: true, force: true });
  const discard = (id) => {
    const item = waiting.get(id);
    waiting.delete(id);
    if (item) fs.rmSync(item.folder, { recursive: true, force: true });
  };
  function get(id, session) {
    const item = waiting.get(id);
    if (!item || item.session !== session) throw Error("This scan import has expired. Start again.");
    item.used = Date.now();
    return item;
  }
  function keep(item, file) {
    let data;
    try {
      data = readHeader(file);
    } catch { /* Counted below. */ }
    const study = text(data?.StudyInstanceUID), series = text(data?.SeriesInstanceUID), instance = text(data?.SOPInstanceUID);
    if (!study || !series || !instance) {
      fs.rmSync(file, { force: true });
      // A disc carries a contents page in the same format. It holds no scan.
      if (data?.FileSetID !== undefined || data?.DirectoryRecordSequence) return;
      item.unreadable++;
      return;
    }
    const entry = { file: hash(instance).slice(0, 24) + ".dcm", data };
    fs.renameSync(file, path.join(item.folder, entry.file));
    if (!item.studies.has(study)) item.studies.set(study, new Map());
    item.studies.get(study).set(instance, entry);
  }
  // Look at the first bytes before keeping anything, so a disc's viewer program is never copied.
  async function store(item, stream, depth = 0) {
    const file = path.join(item.folder, "part-" + randomUUID());
    let head = Buffer.alloc(0), size = 0, kind = "";
    const guard = new Transform({
      transform(chunk, _, done) {
        size += chunk.length;
        item.bytes += chunk.length;
        if (item.bytes > largestImport) return done(Error("This import is too large. Bring in fewer scans at a time."));
        if (kind) return kind === "other" ? done() : done(null, chunk);
        head = Buffer.concat([head, chunk]);
        if (head.length < 132) return done();
        kind = isDicom(head) ? "dicom" : isZip(head) ? "zip" : "other";
        done(null, kind === "other" ? undefined : head);
      },
      flush(done) {
        if (!kind) kind = isZip(head) ? "zip" : "other";
        done(null, kind === "zip" && head.length < 132 ? head : undefined);
      },
    });
    try {
      await pipeline(stream, guard, fs.createWriteStream(file, { mode: 0o600 }));
      if (kind === "dicom" && size <= largestFile) keep(item, file);
      else if (kind === "dicom") item.unreadable++;
      else if (kind === "zip" && depth < 2) await unzip(item, file, depth + 1);
      else item.skipped++;
    } catch (error) {
      if (error.code === "ENOSPC") throw Error("This computer has run out of space for these scans.");
      throw error;
    } finally {
      fs.rmSync(file, { force: true });
    }
  }
  async function unzip(item, file, depth) {
    const zip = await new Promise((resolve, reject) => yauzl.open(file, { lazyEntries: true, autoClose: false, decodeStrings: false }, (error, opened) =>
      error ? reject(Error("This ZIP could not be opened. It may be incomplete, so download it again.")) : resolve(opened)));
    try {
      await new Promise((resolve, reject) => {
        zip.on("error", () => reject(Error("This ZIP is damaged. Download it again.")));
        zip.on("end", resolve);
        // Names inside a ZIP are never used, so an odd one is no reason to refuse the scans.
        zip.on("entry", (entry) => {
          if (entry.fileName.at(-1) === 47 || !entry.uncompressedSize) return zip.readEntry();
          if (entry.isEncrypted()) return reject(Error("This ZIP has a password. Open it on your computer, then choose the folder instead."));
          zip.openReadStream(entry, (error, stream) => {
            if (error) return reject(Error("This ZIP is damaged. Download it again."));
            store(item, stream, depth).then(() => zip.readEntry(), reject);
          });
        });
        zip.readEntry();
      });
    } finally {
      zip.close();
    }
  }
  return {
    begin(session) {
      for (const [id, item] of waiting) if (item.session === session || Date.now() - item.used > idle) discard(id);
      const id = randomUUID(), folder = path.join(root, prefix + id);
      fs.mkdirSync(folder, { mode: 0o700 });
      waiting.set(id, { session, folder, studies: new Map(), bytes: 0, skipped: 0, unreadable: 0, used: Date.now() });
      return id;
    },
    async receive(id, session, stream) {
      const item = get(id, session);
      await store(item, stream);
      return { studies: item.studies.size, images: [...item.studies.values()].reduce((sum, study) => sum + study.size, 0) };
    },
    review(id, session, db) {
      const item = get(id, session);
      const studies = [...item.studies].map(([uid, files]) => {
        const study = describe(uid, [...files.values()]), { report, certain } = matchReport(db, study);
        const saved = db.nodes.find((n) => n.id === nodeId(uid));
        const linked = saved && db.edges.find((e) => e.from === saved.id && e.label === imagesFor)?.to;
        return { ...study, saved: !!saved, report: linked || report || "", certain: !linked && certain, choices: reportChoices(db, study),
          otherPerson: !!(db.birthDate && study.birthDate && db.birthDate !== study.birthDate) };
      }).sort((a, b) => b.date.localeCompare(a.date));
      return { studies, skipped: item.skipped, unreadable: item.unreadable };
    },
    save(id, session, chosen, db) {
      const item = get(id, session);
      if (!Array.isArray(chosen) || !chosen.length) throw Error("Choose at least one scan to save.");
      const picks = chosen.map(({ uid, report }) => {
        if (!item.studies.has(uid)) throw Error("Choose a scan from this import.");
        if (report && !db.nodes.some((n) => n.id === report && reportType(n.raw))) throw Error("Choose a report from this workspace.");
        return { uid, report };
      });
      for (const { uid, report } of picks) saveStudy(files, item, uid, report, db);
      discard(id);
      return picks.map(({ uid }) => nodeId(uid));
    },
    cancel(id, session) {
      get(id, session);
      discard(id);
    },
  };
}

export const imagesFor = "images for";
const nodeId = (uid) => "imaging/" + uid;
const isPicture = ({ data }) => data.Rows > 0 && data.Columns > 0 && !["SEG", "RTDOSE"].includes(text(data.Modality));
function describe(uid, files) {
  const pictures = files.filter(isPicture), first = (pictures[0] || files[0]).data, series = new Map();
  for (const { data } of pictures) {
    const id = text(data.SeriesInstanceUID);
    if (!series.has(id)) series.set(id, { type: text(data.Modality), name: text(data.SeriesDescription), number: Number(data.SeriesNumber) || 0, images: 0 });
    series.get(id).images += Number(data.NumberOfFrames) || 1;
  }
  const kinds = [...new Set(files.map(({ data }) => text(data.Modality)).filter(Boolean))];
  const main = kinds.filter((kind) => !supporting.has(kind)), types = main.length ? main : kinds;
  const names = [...new Set(types.map((type) => typeNames[type] || "Scan"))];
  const body = text(first.BodyPartExamined).toLowerCase(), images = [...series.values()].reduce((sum, item) => sum + item.images, 0);
  return {
    uid, types, images,
    accession: text(first.AccessionNumber),
    title: text(first.StudyDescription) || names.join(" and ") + (body ? " · " + body : ""),
    type: names.join(" and "),
    date: day(first.StudyDate) || day(first.SeriesDate) || day(first.AcquisitionDate) || day(first.ContentDate),
    place: text(first.InstitutionName),
    orderedBy: readable(personName(first.RequestingPhysician) || personName(first.ReferringPhysicianName)),
    patient: personName(first.PatientName),
    birthDate: day(first.PatientBirthDate),
    series: [...series.values()].sort((a, b) => a.number - b.number),
    files: files.length,
  };
}
const apart = (a, b) => a && b ? Math.abs(Date.parse(a) - Date.parse(b)) / 86400000 : Infinity;
const imagingReports = (db) => db.nodes.filter((n) => reportType(n.raw) === "imaging");
const numbers = (raw) => (raw?.identifier || []).map((item) => String(item.value || "").replace(/^urn:oid:/, "").trim().toLowerCase()).filter(Boolean);
export function matchReport(db, study) {
  const reports = imagingReports(db), nodes = new Map(db.nodes.map((n) => [n.id, n]));
  const uid = study.uid.toLowerCase(), accession = study.accession.toLowerCase();
  // The scan's own number is unique everywhere, so it settles the match alone.
  const exact = reports.filter((n) => numbers(n.raw).includes(uid) || (n.raw.imagingStudy || []).some((item) => numbers({ identifier: [item.identifier || {}] }).includes(uid)));
  if (exact.length === 1) return { report: exact[0].id, certain: true };
  // Two hospitals can use the same order number, so the dates must agree too.
  const ordered = accession.length < 4 ? [] : reports.filter((n) => apart(n.date, study.date) <= 7 && [n.raw, ...(n.raw.basedOn || []).map(({ reference }) =>
    nodes.get(n.id.split("/")[0] + "/" + reference)?.raw)].some((raw) => numbers(raw).includes(accession)));
  if (ordered.length === 1) return { report: ordered[0].id, certain: true };
  const alike = reports.filter((n) => n.date === study.date && study.types.some((type) => typeWords[type]?.test(n.title)));
  return alike.length === 1 ? { report: alike[0].id, certain: false } : {};
}
const reportChoices = (db, study) => imagingReports(db).map((n) => ({ id: n.id, title: n.title, date: n.date, apart: apart(n.date, study.date) }))
  .sort((a, b) => a.apart - b.apart || b.date.localeCompare(a.date)).slice(0, 40).map(({ apart: _, ...choice }) => choice);

const safeName = (value) => value.replace(/[^\p{L}\p{N} ._-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 50).replace(/[. ]+$/, "");
export const studyPlace = (node) => "imaging/" + path.basename(node.imaging.folder) + "/";
const readIndex = (files, place) => files.has(place + "scan.json") ? JSON.parse(files.read(place + "scan.json").toString("utf8")) : [];
function saveStudy(files, item, uid, report, db) {
  const id = nodeId(uid), existing = db.nodes.find((n) => n.id === id), incoming = [...item.studies.get(uid).values()];
  const early = describe(uid, incoming);
  // A name a person can read, so the files are useful without this app.
  const folderName = existing?.imaging.folder || [early.date, safeName(early.title), hash(uid).slice(0, 8)].filter(Boolean).join(" ");
  const place = studyPlace({ imaging: { folder: folderName } });
  // A second disc can hold the rest of a scan. Add to what is already here.
  const kept = new Map(readIndex(files, place).map((entry) => [entry.file, entry]));
  for (const entry of incoming) {
    files.write(place + entry.file, fs.readFileSync(path.join(item.folder, entry.file)));
    kept.set(entry.file, entry);
  }
  files.write(place + "scan.json", Buffer.from(JSON.stringify([...kept.values()])));
  const study = describe(uid, [...kept.values()]);
  const node = {
    id, kind: "imaging", source: existing?.source || "imaging",
    title: study.title, date: study.date,
    author: study.place || "Imported scan",
    text: [study.type, study.images && study.series.length + (study.series.length === 1 ? " set" : " sets"),
      study.images ? study.images + (study.images === 1 ? " image" : " images") : "No pictures in these files"].filter(Boolean).join(" · "),
    imaging: { uid, folder: folderName, accession: study.accession, orderedBy: study.orderedBy, types: study.types, images: study.images, files: study.files, series: study.series,
      ...(report ? {} : { noReport: true }) },
    importedAt: new Date().toISOString(),
  };
  if (existing) db.nodes[db.nodes.indexOf(existing)] = node;
  else db.nodes.push(node);
  db.edges = db.edges.filter((e) => !(e.from === id && e.label === imagesFor));
  if (report) db.edges.push(edge(id, report, imagesFor, id));
}
// Scans saved by an earlier version still have the doctor's name in their own files.
export function readOrders(files, db) {
  for (const n of db.nodes) if (n.imaging && n.imaging.orderedBy === undefined) {
    const kept = readIndex(files, studyPlace(n));
    if (kept.length) n.imaging.orderedBy = describe(n.imaging.uid, kept).orderedBy;
  }
}
// Reports can arrive after their scans. Join them only when a number proves it.
export function linkScans(db) {
  for (const n of db.nodes) {
    if (!n.imaging || db.edges.some((e) => e.from === n.id && e.label === imagesFor)) continue;
    const { report, certain } = matchReport(db, { ...n.imaging, date: n.date });
    if (!certain) continue;
    db.edges.push(edge(n.id, report, imagesFor, n.id));
    if (n.source === "imaging") n.source = db.nodes.find((r) => r.id === report).source;
    delete n.imaging.noReport;
  }
}
// What the viewer needs to lay out a scan. It fetches each original file only when it is shown.
export function viewerList(saved, node) {
  const files = readIndex(saved, studyPlace(node)).filter(isPicture)
    .sort((a, b) => (Number(a.data.InstanceNumber) || 0) - (Number(b.data.InstanceNumber) || 0)), series = new Map();
  for (const { file, data } of files) {
    const id = text(data.SeriesInstanceUID);
    if (!series.has(id)) series.set(id, { SeriesInstanceUID: id, SeriesNumber: Number(data.SeriesNumber) || 0, Modality: text(data.Modality),
      SeriesDescription: text(data.SeriesDescription), instances: [] });
    const url = "dicomweb:/scans/" + encodeURIComponent(node.imaging.uid) + "/" + file, frames = Number(data.NumberOfFrames) || 1;
    // A moving scan is one file with many frames. The viewer finds each frame by its own entry.
    for (let frame = 1; frame <= frames; frame++) {
      series.get(id).instances.push({ metadata: frame === 1 ? data : { SOPInstanceUID: data.SOPInstanceUID }, url: url + (frames > 1 ? "?frame=" + frame : "") });
    }
  }
  for (const set of series.values()) set.about = scanPurpose(files.filter(({ data }) => text(data.SeriesInstanceUID) === set.SeriesInstanceUID).map(({ data }) => data));
  const first = files[0]?.data || {};
  return { studies: [{
    StudyInstanceUID: node.imaging.uid, StudyDate: text(first.StudyDate), StudyTime: text(first.StudyTime), StudyDescription: node.title,
    AccessionNumber: node.imaging.accession, PatientName: personName(first.PatientName), PatientID: text(first.PatientID),
    Modalities: node.imaging.types.join("/"), NumInstances: node.imaging.images,
    series: [...series.values()].sort((a, b) => a.SeriesNumber - b.SeriesNumber),
  }] };
}
