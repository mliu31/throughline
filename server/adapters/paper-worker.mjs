// Opens one PDF or photo in a process of its own and sends back its words, line by line, with their places on the page.
// PDF.js reads real text. A page that is only a picture goes to Tesseract, which runs here too. Nothing is sent anywhere.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { gunzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const pageLimit = 20, itemLimit = 40000, scanLimit = 8, scanTime = 80000, longSide = 2000, pixelLimit = 60e6, sparse = 500;
const home = path.dirname(require.resolve("pdfjs-dist/package.json")).replaceAll("\\", "/");

// A missing word can turn a sentence around, so a word that could not be read leaves a mark. One that was hard to read gets a smaller one.
const unclear = "[unclear]";
// Where a line sits on its page, as parts of the page's width and height from the top left, so the form can point to it.
function boxOf(parts, row, scanned, size) {
  if (!size) return undefined;
  const left = Math.min(...parts.map(({ x }) => x)), right = Math.max(...parts.map(({ x, end }) => end ?? x));
  const top = scanned ? -row.y - row.size : size.height - row.y - row.size, bottom = scanned ? -row.y : size.height - row.y + row.size * 0.25;
  return [left / size.width, top / size.height, right / size.width, bottom / size.height].map((n) => Math.round(Math.min(Math.max(n, 0), 1) * 10000) / 10000);
}
function linesOf(items, page, scanned, size) {
  const rows = [];
  for (const item of items) {
    const row = rows.findLast((each) => Math.abs(each.y - item.y) < Math.max(item.size, each.size) * 0.45);
    if (row) { row.items.push(item); row.size = Math.max(row.size, item.size); } else rows.push({ y: item.y, size: item.size, page, items: [item] });
  }
  return rows.sort((a, b) => b.y - a.y).map(({ items: parts, ...row }) => {
    const cells = [];
    for (const { text, x, end, shown = text } of parts.sort((a, b) => a.x - b.x)) {
      const last = cells.at(-1), gap = last ? x - last.end : 0;
      // A wide gap starts a new column. A small one is a space.
      if (!last || gap > row.size * 1.6) cells.push({ x, end, text, shown });
      else if (text === unclear && last.text.endsWith(unclear)) last.end = Math.max(last.end, end);
      else { const space = scanned || gap > row.size * 0.12 ? " " : ""; last.text += space + text; last.shown += space + shown; last.end = Math.max(last.end, end); }
    }
    // Three or more spaces in a row also mean a new column.
    const box = boxOf(parts, row, scanned, size), across = (from, to) => box && { box: [from / size.width, box[1], to / size.width, box[3]].map((n) => Math.round(Math.min(Math.max(n, 0), 1) * 10000) / 10000) };
    // A column split at a run of spaces gets its share of the width, by its letters.
    const split = (cell) => {
      const parts = cell.text.split(/(\s{3,})/), width = (cell.end - cell.x) / (cell.text.length || 1);
      let at = 0;
      return parts.flatMap((part, i) => {
        const from = at;
        at += part.length;
        const text = part.replace(/\s+/g, " ").trim();
        return i % 2 || !text ? [] : [{ x: cell.x + i / 2, text, ...across(cell.x + from * width, cell.x + at * width) }];
      });
    };
    return { ...row, ...(box && { box }), ...(scanned && { scanned, words: parts.map(({ text, sure }) => ({ text, sure })) }),
      cells: scanned ? cells.map(({ x, end, text, shown }) => ({ x, text, shown, ...across(x, end) })) : cells.flatMap(split) };
  });
}
function textItems(items) {
  return items.flatMap(({ str, transform: [a, b, , , x, y], width, height }) =>
    // Sideways text is a margin note or a watermark.
    !str?.trim() || Math.abs(b) > Math.abs(a) ? [] : [{ text: str, x, end: x + width, y, size: height || Math.abs(a) || 10 }]);
}

let engine;
async function openEngine() {
  const core = await require("tesseract.js-core/tesseract-core-simd-lstm.wasm.js")({ print() {}, printErr() {} });
  core.FS.writeFile("./eng.traineddata", gunzipSync(fs.readFileSync(require.resolve("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"))));
  const api = new core.TessBaseAPI();
  if (api.Init(null, "eng", 1) === -1) throw Error("The words reader did not start.");
  api.SetVariable("tessedit_pageseg_mode", "3");
  return { core, api };
}
// A gray copy with its shadows evened out and its grain softened. Each small square is judged against its own brightest paper.
function cleaned(canvas, createCanvas) {
  const { width, height } = canvas, out = createCanvas(width, height), draw = out.getContext("2d"), square = 32;
  draw.filter = "blur(0.8px)";
  draw.drawImage(canvas, 0, 0);
  const picture = draw.getImageData(0, 0, width, height), { data } = picture, across = Math.ceil(width / square), down = Math.ceil(height / square), paper = new Float32Array(across * down);
  const gray = (at) => data[at] * 0.3 + data[at + 1] * 0.59 + data[at + 2] * 0.11;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const spot = (y / square | 0) * across + (x / square | 0);
    paper[spot] = Math.max(paper[spot], gray((y * width + x) * 4));
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    // Blend the four nearest squares, so their edges do not show.
    const u = Math.min(Math.max(x / square - 0.5, 0), across - 1), v = Math.min(Math.max(y / square - 0.5, 0), down - 1), i = u | 0, j = v | 0, right = Math.min(i + 1, across - 1), below = Math.min(j + 1, down - 1);
    const light = (paper[j * across + i] * (1 - u + i) + paper[j * across + right] * (u - i)) * (1 - v + j) + (paper[below * across + i] * (1 - u + i) + paper[below * across + right] * (u - i)) * (v - j);
    const at = (y * width + x) * 4;
    data[at] = data[at + 1] = data[at + 2] = Math.min(255, gray(at) / Math.max(light, 40) * 250);
  }
  draw.putImageData(picture, 0, 0);
  return out;
}
async function scanLines(photo, page) {
  const { createCanvas } = await import("@napi-rs/canvas"), canvas = cleaned(photo, createCanvas);
  const { core, api } = engine ||= await openEngine();
  const look = async (image) => {
    core.FS.writeFile("/input", await image.encode("png"));
    if (api.SetImageFile(1, 0) === 1) throw Error("The picture did not open.");
    api.FindLines();
    // A page laid down a little crooked is straightened first.
    const lean = api.GetGradient();
    if (Math.abs(lean) >= 0.005) api.SetImageFile(1, lean);
    api.Recognize(null);
    const items = [];
    let line, last, forward = 0, backward = 0;
    for (const row of api.GetTSVText(0).split("\n")) {
      const [level, , , , , , left, top, width, height, sure, ...text] = row.split("\t"), word = text.join(" ").trim();
      if (level === "4") [line, last] = [{ y: -(Number(top) + Number(height)), size: Number(height) }];
      if (level !== "5" || !word) continue;
      // Below this it is a guess. With no letters in it, it is a speck or a line.
      if (Number(sure) < 25) {
        if (/[\p{L}\d]/u.test(word) && Number(width) > line.size * 0.4) items.push({ text: unclear, x: Number(left), end: Number(left) + Number(width), y: line.y, size: line.size, sure: 0 });
        continue;
      }
      // The engine can read a turned page, but then its words run down or backward, and labels meet the wrong values.
      if (word.length > 3) { if (Number(width) > Number(height)) forward++; else backward++; }
      if (last !== undefined) { if (Number(left) > last) forward++; else backward++; }
      last = Number(left);
      items.push({ text: word, ...(Number(sure) < 60 && { shown: word + " [?]" }), x: Number(left), end: Number(left) + Number(width), y: line.y, size: Math.min(line.size, Number(height) * 1.6), sure: Number(sure) });
    }
    // Long words say more than specks do.
    const letters = items.reduce((sum, { text }) => sum + (text === unclear ? 0 : text.length), 0);
    return { items, letters, score: backward * 4 > forward ? 0 : items.reduce((sum, { text, sure }) => sum + text.length * sure, 0) / (letters || 1) };
  };
  const turned = (quarter) => {
    const side = quarter % 2, out = createCanvas(side ? canvas.height : canvas.width, side ? canvas.width : canvas.height), draw = out.getContext("2d");
    draw.translate(out.width / 2, out.height / 2);
    draw.rotate(quarter * Math.PI / 2);
    draw.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    return out;
  };
  const began = Date.now();
  let best = { ...await look(canvas), quarter: 0 };
  const took = Date.now() - began;
  // A sideways or upside-down page reads as nonsense. Try it the other ways up.
  for (const quarter of [1, 3, 2]) {
    // A picture this slow is a texture, not a page. Only the first look counts, so a slow computer still tries every way up.
    if ((best.score >= 70 && best.letters >= 20) || took > 25000) break;
    process.send({ scan: true });
    const next = await look(turned(quarter));
    if (next.score * Math.min(next.letters, 200) > best.score * Math.min(best.letters, 200)) best = { ...next, quarter };
  }
  // A page read the other way up has its words in other places, so it cannot point to them.
  return best.score >= 45 ? linesOf(best.items, page, true, best.quarter ? undefined : canvas) : [];
}
// How big a picture says it is, before anything opens it.
function sizeOf(bytes) {
  if (bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  for (let at = 2; at + 9 < bytes.length;) {
    if (bytes[at] !== 0xff) { at++; continue; }
    const mark = bytes[at + 1];
    if (mark === 0xff) at++;
    else if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
    else at += mark === 0 || mark === 1 || (mark >= 0xd0 && mark <= 0xd9) ? 2 : 2 + bytes.readUInt16BE(at + 2);
  }
  return [0, 0];
}
async function readPhoto(bytes) {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas"), [w, h] = sizeOf(bytes);
  if (!w || !h || w * h > pixelLimit) return { problem: "unreadable" };
  const photo = await loadImage(bytes), scale = Math.min(3, longSide / Math.max(photo.width, photo.height));
  const canvas = createCanvas(Math.max(1, Math.round(photo.width * scale)), Math.max(1, Math.round(photo.height * scale))), draw = canvas.getContext("2d");
  draw.fillStyle = "#fff";
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.drawImage(photo, 0, 0, canvas.width, canvas.height);
  return { lines: await scanLines(canvas, 1), pages: 1, read: 1 };
}
// How much of the page its pictures cover. Each one is drawn into a square of one unit, stretched by the matrix in force when it is drawn.
function pictureCover({ fnArray, argsArray }, OPS, { width, height }) {
  const paints = [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject], held = [];
  const by = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  let now = [1, 0, 0, 1, 0, 0], any = false, area = 0;
  fnArray.forEach((op, at) => {
    const args = argsArray[at];
    if (op === OPS.save || op === OPS.paintFormXObjectBegin) held.push(now);
    if (op === OPS.restore || op === OPS.paintFormXObjectEnd) now = held.pop() || now;
    else if (op === OPS.transform || (op === OPS.paintFormXObjectBegin && args?.[0])) now = by(now, op === OPS.transform ? args : args[0]);
    else if (paints.includes(op)) { any = true; area += Math.abs(now[0] * now[3] - now[1] * now[2]); }
  });
  return { any, cover: area / (width * height || 1) };
}
async function readPdf(bytes) {
  const { getDocument, OPS, VerbosityLevel } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, enableXfa: false, useSystemFonts: false, useWorkerFetch: false, stopAtErrors: false, verbosity: VerbosityLevel.ERRORS, maxImageSize: pixelLimit,
    cMapUrl: home + "/cmaps/", cMapPacked: true, standardFontDataUrl: home + "/standard_fonts/", wasmUrl: home + "/wasm/", iccUrl: home + "/iccs/" }).promise;
  const lines = [], started = Date.now();
  let items = 0, scans = 0, read = 0;
  for (let number = 1; number <= Math.min(doc.numPages, pageLimit) && items < itemLimit; number++) {
    const page = await doc.getPage(number), content = await page.getTextContent({ includeMarkedContent: false }), found = textItems(content.items);
    const letters = found.reduce((sum, { text }) => sum + text.trim().length, 0);
    items += content.items.length;
    // A scan has no words of its own, or only a stamp such as the date it was printed. A page printed from a portal can also
    // hold its whole note as one picture, under a header and a footer of real words.
    const drawn = letters < sparse ? pictureCover(await page.getOperatorList(), OPS, page.getViewport({ scale: 1 })) : { any: false, cover: 0 };
    const pictures = drawn.any && (letters < 100 || drawn.cover >= 0.5), spent = scans === scanLimit || Date.now() - started > scanTime;
    let seen = [];
    // With no time left for another picture, a page with no words of its own ends the reading. One with a few keeps them.
    if (pictures && spent && letters < 100) break;
    if (pictures && !spent) {
      scans++;
      process.send({ scan: true });
      const { createCanvas } = await import("@napi-rs/canvas"), size = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: Math.min(6, longSide / Math.max(size.width, size.height)) });
      const canvas = createCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
      await page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport, background: "#fff" }).promise;
      seen = await scanLines(canvas, number);
    }
    // The picture is the page as it is seen, its own words included, so it is kept when it read more than they say.
    const sawLetters = seen.reduce((sum, line) => sum + line.cells.reduce((n, { text }) => n + text.length, 0), 0);
    lines.push(...(sawLetters > letters ? seen : linesOf(found, number, false, page.getViewport({ scale: 1 }))));
    page.cleanup();
    read = number;
  }
  return { lines, pages: doc.numPages, read };
}
process.once("message", async (message) => {
  let answer;
  try {
    const bytes = Buffer.from(message);
    if (bytes.subarray(0, 5).toString() === "%PDF-") answer = await readPdf(bytes);
    else { process.send({ scan: true }); answer = await readPhoto(bytes); }
  } catch (error) {
    answer = { problem: error?.name === "PasswordException" ? "locked" : "unreadable" };
  }
  process.send(answer, () => process.exit());
});
