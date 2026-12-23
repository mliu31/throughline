// Tests opening real PDFs and pictures of paper records and reading what they say.

import test from "node:test";
import assert from "node:assert/strict";
import { paperLimit, readPaper } from "./paper.mjs";
import { findDetails, readDate, readName } from "../records/paper-details.mjs";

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
const onPaper = ({ date, who, where }) => [date, who, where].map((choices) => choices.map(({ value }) => value));

test("a text PDF fills in only what its own labels say", async () => {
  const today = "2026-12-13", read = async (pieces, options) => readPaper(await textPdf(pieces, options), today);
  const report = await read([[72, 60, "North Hospital Radiology"], [72, 100, "Patient: Sample Patient"], [320, 100, "Date of Birth: 01/02/1990"], [72, 116, "Referring Provider: Alex Wrong, MD"], [320, 116, "Date of Service: 04/02/2026 3:15 PM"],
    [72, 132, "Provider: Jordan O'Neil-Smith, MD"], [320, 132, "Facility: North Hospital"], [72, 148, "Printed: 12/01/2026"], [72, 190, "The provider discussed the result. The facility is open on the date given."]]);
  assert.deepEqual(onPaper(report), [["2026-04-02"], ["Jordan O'Neil-Smith, MD"], ["North Hospital"]]);
  const { box, ...date } = report.date[0];
  assert.deepEqual(date, { value: "2026-04-02", page: 1, line: "Date of Service: 04/02/2026 3:15 PM" }, "each detail says where it came from");
  // Where on the page, as parts of its width and height from the top left: this line is a little below the top, toward the middle.
  assert.ok(box.length === 4 && box[0] > 0.4 && box[2] > box[0] && box[1] > 0.1 && box[1] < 0.2 && box[3] > box[1], "and where on the page: " + box);
  assert.equal(report.born, "1990-01-02");
  const table = await read([[72, 100, "Visit Date"], [200, 100, "Provider"], [320, 100, "Facility"], [72, 116, "March 5, 2025"], [200, 116, "Dr. Lee"], [320, 116, "Lakeside Clinic"]]);
  assert.deepEqual(onPaper(table), [["2025-03-05"], ["Dr. Lee"], ["Lakeside Clinic"]]);
  const squeezed = await read([[72, 100, "DOS: 2026-01-09 Provider: Maria de la Cruz, NP Facility: East Family Practice MRN: 555"]]);
  assert.deepEqual(onPaper(squeezed), [["2026-01-09"], ["Maria de la Cruz, NP"], ["East Family Practice"]]);
  // Two visits are a choice for the patient. The same clinician written two ways is not.
  const two = await read([[72, 100, "Visit Date: 01/02/2025"], [72, 116, "Provider: Ann Example, MD"], [72, 150, "Visit Date: 02/03/2025"], [72, 166, "Provider: Ann Example MD"]]);
  assert.deepEqual(onPaper(two), [["2025-01-02", "2025-02-03"], ["Ann Example, MD"], []]);
  const letter = await read([[72, 100, "I saw this patient last spring, and the provider before me agreed."], [72, 130, "Warmly, J. Person"]]);
  assert.deepEqual(onPaper(letter), [[], [], []], "a letter with no labels stays blank");
  const empty = await read([[72, 100, "Provider:"], [200, 100, "Room: 12"], [72, 116, "Facility: N/A"], [72, 132, "Date of Service: 13/45/2026"], [72, 148, "Primary Care Provider: Pat Other, MD"]]);
  assert.deepEqual(onPaper(empty), [[], [], []], "an empty or impossible value stays blank");
});

test("paper rules refuse dates and names that cannot be right, and files that cannot be read", async () => {
  const day = (value) => readDate(value, "2026-12-13");
  assert.deepEqual(["4/2/2026", "04-02-26", "2026-04-02T10:00", "Thursday, April 2, 2026", "2 Apr 2026", "Apr 2nd, 2026", "4/2/89"].map(day), [...Array(6).fill("2026-04-02"), "1989-04-02"]);
  assert.deepEqual(["2/30/2026", "12/14/2026", "1/1/1800", "soon", "", "555-123-4567", "4/2"].map(day), Array(7).fill(""));
  assert.deepEqual(["Robin Reader, MD on 11/30/2026", "Dr. Lee", "LEE, ANN B, M.D.", "Lee", "see note below", "Visit 12"].map(readName), ["Robin Reader, MD", "Dr. Lee", "LEE, ANN B, M.D.", "", "", ""]);
  const line = (text) => ({ page: 1, y: 1, size: 10, cells: [{ x: 1, text }] });
  assert.deepEqual(findDetails([line("Date: 01/02/1990"), line("DOB: 01/02/1990")], "2026-12-13").date, [], "a birth date is never the record date");
  const problem = async (bytes, options) => (await readPaper(bytes, "2026-12-13", options)).problem;
  assert.equal(await problem(await textPdf([])), "wordless");
  assert.equal(await problem(await textPdf([[72, 100, "Provider: Secret Person"]], { userPassword: "x" })), "locked");
  assert.equal(await problem(Buffer.from("%PDF-1.4 nonsense")), "unreadable");
  assert.equal(await problem(Buffer.from("solid jaw")), "kept", "a kind with no reader is not a file that broke");
  assert.equal(await problem(Buffer.from("89504e470d0a1a0a", "hex")), "unreadable");
  const huge = Buffer.alloc(40);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(huge);
  huge.writeUInt32BE(60000, 16);
  huge.writeUInt32BE(60000, 20);
  assert.equal(await problem(huge), "unreadable", "a picture that claims to be enormous is not opened");
  const stopped = new AbortController(), slow = problem(await textPdf([[72, 100, "Provider: Slow Person"]]), { signal: stopped.signal });
  stopped.abort();
  assert.equal(await slow, "unreadable", "closing the form stops the reading");
  assert.equal(await problem(await textPdf([[72, 100, "Provider: Slow Person"]]), { wait: 1 }), "unreadable", "a file that takes too long is stopped");
  await assert.rejects(readPaper(Buffer.alloc(paperLimit + 1), "2026-12-13"), /100 MB/);
});

test("a scan or photo fills in what it clearly says", async () => {
  const { createCanvas, GlobalFonts } = await import("@napi-rs/canvas"), { createRequire } = await import("node:module"), { default: PDFDocument } = await import("pdfkit");
  GlobalFonts.registerFromPath(createRequire(import.meta.url).resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf"), "Scan Test");
  const words = [[200, 300, "Patient: Sample Patient"], [950, 300, "Date of Birth: 01/02/1990"], [200, 350, "Referring Provider: Alex Wrong, MD"], [950, 350, "Date of Service: 04/02/2026"], [200, 400, "Provider: Jordan Smith, MD"], [950, 400, "Facility: North Hospital"],
    [200, 600, "The provider discussed the result with the patient. No fracture is seen."], [200, 650, "The joint spaces are kept. Soft tissues look normal. Follow up in six weeks."]];
  const picture = ({ lean = 0, turn = 0, shade = 0 } = {}) => {
    const flat = createCanvas(1700, 1700), draw = flat.getContext("2d");
    draw.fillStyle = "#fff";
    draw.fillRect(0, 0, 1700, 1700);
    draw.translate(850, 850);
    draw.rotate(lean + turn * Math.PI / 2);
    draw.translate(-850, -850);
    draw.fillStyle = "#222";
    draw.font = "26px 'Scan Test'";
    for (const [x, y, text] of words) draw.fillText(text, x, y);
    draw.resetTransform();
    const shadow = draw.createLinearGradient(0, 0, 1700, 1700);
    shadow.addColorStop(0, "rgba(40,30,20,0)");
    shadow.addColorStop(1, "rgba(40,30,20," + shade + ")");
    draw.fillStyle = shadow;
    draw.fillRect(0, 0, 1700, 1700);
    return flat.toBuffer("image/jpeg", 75);
  };
  const right = [["2026-04-02"], ["Jordan Smith, MD"], ["North Hospital"]], read = (bytes) => readPaper(bytes, "2026-12-13");
  const photo = await read(picture({ lean: 0.03, shade: 0.6 }));
  assert.deepEqual([onPaper(photo), photo.scanned, photo.date[0].scanned, photo.born], [right, true, true, "1990-01-02"], "crooked and in shadow");
  // Read in the wrong order, a turned page would pair labels with the wrong words.
  for (const turn of [1, 2]) assert.deepEqual(onPaper(await read(picture({ turn }))), right, "turned " + turn * 90 + " degrees");
  const doc = new PDFDocument({ size: "LETTER", margin: 0 }), chunks = [];
  const done = new Promise((resolve) => doc.on("data", (chunk) => chunks.push(chunk)).on("end", () => resolve(Buffer.concat(chunks))));
  doc.image(picture(), 0, 0, { width: 612 }).fontSize(7).text("Printed on 12/01/2026", 20, 770, { lineBreak: false });
  doc.end();
  assert.deepEqual(onPaper(await read(await done)), right, "a scanned PDF with a stamp of real text");
  // A page printed from a portal: the note is one picture, and only the header and the footer are real words.
  const printed = new PDFDocument({ size: "LETTER", margin: 0 }), parts = [];
  const whole = new Promise((resolve) => printed.on("data", (chunk) => parts.push(chunk)).on("end", () => resolve(Buffer.concat(parts))));
  printed.fontSize(7).text("Portal - Past Visit Details", 20, 12, { lineBreak: false }).text("https://portal.example.org/app/visits/past-details?visit=0000000000000000000000000000000000000000", 250, 12, { lineBreak: false });
  printed.image(picture(), 0, 60, { width: 612 }).text("1 of 1", 20, 775, { lineBreak: false }).text("Printed 12/01/2026, 9:10 PM", 480, 775, { lineBreak: false });
  printed.end();
  const page = await read(await whole);
  assert.deepEqual([onPaper(page), page.scanned], [right, true], "a note that is a picture under a header of real words");
  // A word that could not be read leaves a mark, because losing a "no" would turn the sentence around.
  assert.match((await read(picture())).text, /^Patient: Sample Patient {4}Date of Birth: 01\/02\/1990\n[^]*\n\nThe provider discussed the result with the patient\. No fracture is seen\.\n/);
  assert.deepEqual(findDetails([{ page: 1, y: 1, size: 10, scanned: true, cells: [{ x: 1, text: "Facility: [unclear] Hospital" }], words: [] }, { page: 1, y: 0, size: 10, scanned: true, cells: [{ x: 1, text: "Provider: [unclear] Smith, MD" }], words: [] }], "2026-12-13"), { date: [], who: [], where: [], specialty: [], complaint: [], diagnosis: [], treatment: [], mode: [], born: "" });
  // A word the reader was not sure of is marked, so the form asks instead of filling it in.
  const line = (sure) => ({ page: 1, y: 1, size: 10, scanned: true, cells: [{ x: 1, text: "Date of Service: 04/02/2026" }], words: [{ text: "Service:", sure: 95 }, { text: "04/02/2026", sure }] });
  assert.deepEqual([50, 95].map((sure) => findDetails([line(sure)], "2026-12-13").date[0].unsure), [true, undefined]);
});
