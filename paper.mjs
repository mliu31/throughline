// Reads the date, clinician and place from a paper record: a PDF from a portal, a scan or a photo. Fixed rules choose them.
// A detail counts only when the page labels it. Two different answers are both returned, so the patient can choose.
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";

export const paperLimit = 10 * 1024 * 1024;
// Each group is tried in order. A later one is used only when the ones before it found nothing.
const labels = {
  date: [
    ["date of service", "service date", "date(s) of service", "dos", "visit date", "date of visit", "encounter date", "date of encounter", "appointment date", "exam date", "date of exam", "examination date", "study date", "date of study",
      "procedure date", "date of procedure", "surgery date", "date of surgery", "admission date", "date of admission", "admit date", "collection date", "date collected", "collected", "collected on", "specimen collected"],
    ["report date", "date of report", "reported", "letter date", "note date", "date of note"],
    ["date"],
  ],
  who: [
    ["provider", "provider name", "clinician", "rendering provider", "treating provider", "treating physician", "visit provider", "attending provider", "attending physician", "attending", "performing provider", "performing physician", "performed by",
      "physician", "physician name", "doctor", "surgeon", "therapist", "seen by", "author"],
    ["interpreting physician", "interpreting provider", "interpreted by", "reading physician", "read by", "radiologist", "pathologist", "dictated by", "electronically signed by", "signed by"],
    ["ordering provider", "ordering physician", "ordered by", "authorizing provider", "requesting provider", "requesting physician"],
  ],
  where: [
    ["facility", "facility name", "hospital", "hospital name", "clinic", "clinic name", "practice", "practice name", "performing facility", "service facility", "treating facility"],
    ["location", "service location", "visit location", "place of service", "performing lab", "performing laboratory", "laboratory"],
  ],
  born: [["date of birth", "dob", "birth date", "birthdate", "birthday", "patient dob"]],
};
// Labels that end a value or start something else. Nothing is read from them.
const others = ["patient", "patient name", "name", "mrn", "medical record number", "account", "account number", "age", "sex", "gender", "phone", "telephone", "tel", "fax", "address", "npi", "status", "time", "page", "room", "department", "specialty", "insurance",
  "referring provider", "referring physician", "referred by", "primary care provider", "primary care physician", "pcp", "billing provider", "reason for visit", "reason", "diagnosis", "exam", "examination", "procedure", "study", "visit type", "type",
  "print date", "printed", "printed on", "date printed", "received", "date received", "discharge date", "date of discharge", "accession", "accession number", "order number", "specimen", "email", "visit", "result", "test"];
const known = new Map(others.map((name) => [name, null]));
for (const [field, groups] of Object.entries(labels)) groups.forEach((names, group) => names.forEach((name) => known.set(name, { field, group, name })));
const pattern = [...known.keys()].sort((a, b) => b.length - a.length).map((name) => name.replace(/[()]/g, "\\$&").replace(/ /g, "\\s+")).join("|");
const inline = new RegExp("(?<![\\p{L}\\d])(" + pattern + ")\\s*[:：]\\s*", "giu"), alone = new RegExp("^(" + pattern + ")\\s*[:：]?$", "iu");
// These read as a label without a colon, because the value after them is checked closely.
const bare = new RegExp("^(" + [...labels.date[0].filter((name) => name.includes(" ")), "electronically signed by", "interpreted by", "ordered by", "performed by", "dictated by"].join("|").replace(/[()]/g, "\\$&").replace(/ /g, "\\s+") + ")\\s+(?=\\S)", "iu");
// "Referring Provider:" is not "Provider:". Words like these before a label change what it means.
const changes = /(?:^|[\s(])(?:referring|referred|primary|care|billing|insurance|ordering|previous|prior|next|old|mailing|home|birth|print|printed|discharge|other|secondary|consulting|supervising|emergency|patient|patient's|receiving|sending|last|first|due|follow-up|followup|expiration|effective|start|end|signature|of|your|the|no|non)\s*$/i;
const clean = (value) => String(value || "").replace(/\p{C}/gu, " ").replace(/\s+/g, " ").trim();
const meaning = (word) => known.get(clean(word).toLowerCase());

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const monthWord = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const shapes = [
  [/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/, ([, y, m, d]) => [y, m, d]],
  [/^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/, ([, m, , d, y]) => [y, m, d]],
  [new RegExp("^" + monthWord + "\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)", "i"), ([, m, d, y]) => [y, months.indexOf(m.slice(0, 3).toLowerCase()) + 1, d]],
  [new RegExp("^(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+" + monthWord + "\\.?,?[\\s-]+(\\d{4})(?!\\d)", "i"), ([, d, m, y]) => [y, months.indexOf(m.slice(0, 3).toLowerCase()) + 1, d]],
];
// US dates put the month first. One that cannot be a real past day is refused.
export function readDate(value, today) {
  const words = clean(value).replace(/^(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\.?,?\s+/i, "");
  for (const [shape, order] of shapes) {
    const match = shape.exec(words);
    if (!match) continue;
    let [y, m, d] = order(match).map(Number);
    if (y < 100) y += y <= Number(today.slice(2, 4)) ? 2000 : 1900;
    const day = [String(y), String(m).padStart(2, "0"), String(d).padStart(2, "0")].join("-"), real = new Date(day + "T00:00:00Z");
    return !Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === day && day >= "1900-01-01" && day <= today ? day : "";
  }
  return "";
}
const degrees = /^(?:md|do|np|pa|pa-?c|rn|aprn|arnp|fnp|fnp-?c|fnp-?bc|cnp|crnp|crna|cnm|dpt|pt|ot|otr|phd|psyd|dds|dmd|dpm|od|dc|lcsw|lpc|pharmd|mbbs|facs|facc|faap|facog|mph|ms|bsn|msn|jr|sr|ii|iii|iv)$/i;
// A person's name, with their title and degrees. It stops at the first word that is neither.
export function readName(value) {
  const words = clean(value).replace(/\(.*$/, "").split(" "), name = [];
  let plain = 0;
  for (const word of words) {
    const bareWord = word.replace(/[.,;]/g, "");
    if (/^dr$/i.test(bareWord) && !name.length || degrees.test(bareWord)) name.push(word);
    else if (plain < 5 && /^\p{Lu}[\p{L}'’-]*[.,]?$/u.test(word) && !name.some((each) => degrees.test(each.replace(/[.,;]/g, "")))) {
      name.push(word);
      plain++;
    } else if (plain && /^(?:de|la|del|van|von|der|den|di|da|bin|al|el)$/.test(word)) name.push(word);
    else break;
  }
  const found = name.join(" ").replace(/[,;]+$/, "");
  return plain >= 2 || (plain === 1 && /^dr/i.test(found)) ? found : "";
}
function readPlace(value) {
  const place = clean(value).replace(/[,;]+$/, "").slice(0, 100);
  return /\p{L}{3}/u.test(place) && !place.includes("[unclear]") && !/^\d/.test(place) && !/^(?:n\/?a|none|unknown|see below|same)$/i.test(place) ? place : "";
}

// A scanned value counts as hard to read when any of its first words was a guess.
const hardToRead = (value, words) => value.split(" ").slice(0, 4).some((part) => words.some(({ text, sure }) => text === part && sure < 75 && /[\p{L}\d]/u.test(text)));
// The label and value pairs on the page. A value sits beside its label, or under it as in a table.
function pairs(lines) {
  const found = [], add = (title, value, line, from = line) => {
    const label = meaning(title);
    if (label && clean(value)) found.push({ ...label, title: clean(title), value: clean(value), page: line.page, ...(from.scanned && { scanned: true, unsure: hardToRead(clean(value), from.words) }) });
  };
  lines.forEach((line, at) => {
    const titles = line.cells.map((cell) => alone.exec(cell.text)), header = titles.filter((title) => title && !/[:：]$/.test(title[0])).length > 1;
    line.cells.forEach((cell, i) => {
      if (titles[i]) {
        const label = titles[i][1], beside = line.cells[i + 1], colon = /[:：]$/.test(cell.text);
        if (!meaning(label)) return;
        if (beside && !titles[i + 1] && !header && !new RegExp(inline.source, "iu").test(beside.text)) return add(label, beside.text, line);
        const next = lines[at + 1], under = next?.page === line.page && line.y - next.y < line.size * 3.5 &&
          next.cells.find((each) => Math.abs(each.x - cell.x) < line.size * 1.5);
        // A label with a colon and something else beside it was simply left empty.
        if (under && !(colon && beside && !header && !titles[i + 1]) && !alone.test(under.text) && !new RegExp(inline.source, "iu").test(under.text)) add(label, under.text, line, next);
        return;
      }
      const marks = [...cell.text.matchAll(inline)];
      marks.forEach((mark, k) => {
        if (changes.test(cell.text.slice(0, mark.index))) return;
        const rest = cell.text.slice(mark.index + mark[0].length, marks[k + 1]?.index);
        add(mark[1], rest || (k === marks.length - 1 && !titles[i + 1] ? line.cells[i + 1]?.text : ""), line);
      });
      const plain = !marks.some((mark) => !mark.index) && bare.exec(cell.text);
      if (plain) add(plain[1], cell.text.slice(plain[0].length, marks[0]?.index), line);
    });
  });
  return found;
}
const sameText = (value) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const plainName = (value) => sameText(value).split(" ").filter((word) => word !== "dr" && word.length > 1 && !degrees.test(word)).sort().join(" ");
export function findDetails(lines, today) {
  const all = pairs(lines), days = (items) => [...new Set(items.map(({ value }) => readDate(value, today)).filter(Boolean))];
  const births = all.filter(({ field }) => field === "born"), born = days(births), clear = days(births.filter(({ unsure }) => !unsure));
  const read = { date: (value) => { const day = readDate(value, today); return born.includes(day) ? "" : day; }, who: readName, where: readPlace };
  const same = { date: (value) => value, who: plainName, where: sameText };
  const pick = (field) => {
    for (let group = 0; group < labels[field].length; group++) {
      const choices = new Map();
      for (const item of all) {
        if (item.field !== field || item.group !== group) continue;
        const value = read[field](item.value), key = value && same[field](value);
        if (key && (!choices.has(key) || (choices.get(key).unsure && !item.unsure))) choices.set(key, { value, page: item.page, line: (item.title + ": " + item.value).slice(0, 140), ...(item.scanned && { scanned: true }), ...(item.unsure && { unsure: true }) });
      }
      if (choices.size) return [...choices.values()].slice(0, 5);
    }
    return [];
  };
  return { date: pick("date"), who: pick("who"), where: pick("where"), born: clear.length === 1 ? clear[0] : "" };
}

// The file came from outside, so it is opened in a separate process with a time limit. If that one crashes, the app does not.
function openPaper(bytes, { wait = 20000, scanWait = 45000, signal } = {}) {
  return new Promise((resolve) => {
    const child = fork(fileURLToPath(new URL("./paper-worker.mjs", import.meta.url)), { execArgv: ["--max-old-space-size=700"], env: { SystemRoot: process.env.SystemRoot || "" }, serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
    const finish = (answer) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      child.kill("SIGKILL");
      resolve(answer);
    }, stop = () => finish({ problem: "unreadable" });
    let timer = setTimeout(stop, wait);
    signal?.addEventListener("abort", stop);
    child.on("message", (answer) => {
      if (!answer.scan) return finish(answer);
      // Each picture gets its own time, because it takes longer.
      clearTimeout(timer);
      timer = setTimeout(stop, scanWait);
    }).on("error", stop).on("exit", stop);
    child.send(bytes, () => {});
    if (signal?.aborted) stop();
  });
}
// The words as the page has them, line by line. A gap marks a new column, and an empty line marks a space on the page or a new page.
const textLimit = 200000;
function fullText(lines) {
  return lines.map((line, at) => {
    const last = lines[at - 1], apart = last && (last.page !== line.page || last.y - line.y > Math.max(last.size, line.size) * 2.2);
    return (apart ? "\n" : "") + line.cells.map(({ text, shown = text }) => clean(shown)).join("    ");
  }).join("\n").slice(0, textLimit);
}
export async function readPaper(bytes, today, options) {
  if (bytes.length > paperLimit) throw Error("Choose a file under 10 MB.");
  if (bytes.subarray(0, 5).toString() !== "%PDF-" && !["89504e47", "ffd8ff"].some((start) => bytes.toString("hex", 0, 4).startsWith(start))) return { problem: "unreadable" };
  const { problem, lines, pages, read } = await openPaper(bytes, options);
  if (problem) return { problem };
  if (lines.reduce((sum, line) => sum + line.cells.reduce((n, cell) => n + cell.text.length, 0), 0) < 20) return { problem: "wordless" };
  return { ...findDetails(lines, today), pages, read, scanned: lines.some(({ scanned }) => scanned), text: fullText(lines) };
}
