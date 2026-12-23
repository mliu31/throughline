// The records offices of US hospitals: every Epic health system, and every website in the public lists of hospitals and
// health centers (websites.mjs). Each is read from the hospital's own website by finder.mjs. The list ships with the app,
// so most lookups need no search and nobody learns which hospital a patient asks about. Run `node server/adapters/hospitals/offices.mjs` to rebuild it.
import { fork } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { checkContact } from "../../requests/drafts.mjs";
import { listRows } from "./directory.mjs";
import { findContacts, fromPage, parsePage, readPage, sameOnPage, says, stateNames } from "./finder.mjs";
import { bare, homePage, listedSites, nameKey, websitesFor } from "./websites.mjs";

const folder = path.dirname(fileURLToPath(import.meta.url)), file = path.join(folder, "records-offices.json.gz");
const unpack = (from) => JSON.parse(gunzipSync(fs.readFileSync(from)).toString("utf8"));
let offices;
// Where a hospital is, from the same list the patient picked it from.
export function placeOf(name, issuer) {
  const key = nameKey(name), same = listRows().filter((row) => nameKey(row[2]) === key), row = same.find((item) => item[1] === issuer) || (same.length === 1 && !issuer ? same[0] : undefined);
  return row ? describe(row) : { states: [], cities: [], sites: [] };
}
const describe = ([, , , states, sites]) => ({ states: states ? states.split(", ") : [], cities: [...new Set(sites.map(([, where]) => where.split(", ")[0]).filter(Boolean))], sites: sites.map(([site]) => site) });

// What the patient's own records say about a hospital they only know by a short name. texts are its paper records, and
// addresses come from its scans. All of it is read on this computer, and only the hospital's website is opened.
const small = /^(of|the|and|at|for|in)$/i, aHospital = /\b(hospitals?|medical|clinics?|health|healthcare|center|care|institute|university)\b/i;
function spelledOut(name, texts) {
  if (!/^[A-Z]{3,7}$/.test(name)) return "";
  const votes = new Map();
  for (const line of texts.flatMap((text) => text.split("\n"))) {
    const words = [...line.matchAll(/[A-Za-z][\w'’]*/g)];
    for (let from = 0; from < words.length; from++) {
      let letter = 0, at = from;
      for (; at < words.length && letter < name.length; at++) {
        if (at > from && !/^[ &–-]+$/.test(line.slice(words[at - 1].index + words[at - 1][0].length, words[at].index))) break;
        if (words[at][0][0] === name[letter]) letter++;
        else if (!letter || !small.test(words[at][0])) break;
      }
      const phrase = letter === name.length ? line.slice(words[from].index, words[at - 1].index + words[at - 1][0].length) : "";
      if (aHospital.test(phrase)) votes.set(phrase, (votes.get(phrase) || 0) + 1);
    }
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
}
export function cluesFrom(name, { texts = [], addresses = [] } = {}) {
  const alias = spelledOut(name, texts), states = new Set(), cities = new Set();
  const beside = texts.flatMap((text) => [name, alias].filter(Boolean).flatMap((known) => text.split(known).slice(1).map((after) => after.slice(0, 160))));
  for (const [, city, state] of [...addresses, ...beside].flatMap((text) => [...text.matchAll(/([A-Za-z][A-Za-z .'’-]*),\s*([A-Z]{2})(?:,\s*USA?)?[,\s]+\d{5}/g)])) if (stateNames[state]) {
    states.add(state);
    cities.add(city.trim().toLowerCase().replace(/(^|[ -])[a-z]/g, (letter) => letter.toUpperCase()));
  }
  return { alias, states: [...states], cities: [...cities] };
}
// A page that lists several offices: the one named for this hospital, or the only one where the patient was seen.
function pickHere(contact, names, { states, cities }) {
  const options = contact.options || [], only = (found) => found.length === 1 ? found[0] : undefined;
  const near = options.filter(({ quote }) => states.some((state) => new RegExp(", " + state + ",? \\d{5}").test(quote)));
  const here = only(options.filter(({ quote }) => names.some((name) => says(quote, nameKey(name))))) || only(near) || only(near.filter(({ quote }) => cities.some((city) => quote.toLowerCase().includes(city.toLowerCase() + ", "))));
  return here ? { ...contact, options: options.map((option) => option === here ? { ...option, here: true } : option) } : contact;
}

export async function officeFor(name, { clues = { alias: "", states: [], cities: [] }, ...options } = {}) {
  const answer = await lookUp(name, clues, options), names = [name, clues.alias].filter(Boolean);
  return { ...answer, contacts: answer.contacts.map((contact) => pickHere(contact, names, clues)) };
}
async function lookUp(name, { alias, states, cities }, { issuer = "", website = "", read = readPage, known, list } = {}) {
  const listed = placeOf(name, issuer), place = listed.states.length ? listed : { ...listed, states, cities };
  if (!website) {
    offices ||= fs.existsSync(file) ? unpack(file).rows : [];
    const rows = list || offices, same = rows.filter((row) => row.name && nameKey(row.name) === nameKey(name));
    // A public list ties this exact name to a website. Without a state to check it against, the patient is asked to.
    const sites = websitesFor(alias || name, place.states, place.sites, known), certain = sites.find((site) => site.sure) || (!place.states.length && sites.length === 1 && sites[0].exact ? sites[0] : undefined);
    const ofSite = certain && rows.find((row) => row.host === bare(certain.host));
    const saved = same.find((row) => row.issuer === issuer) || (same.length === 1 && !issuer ? same[0] : undefined) || (ofSite && { ...ofSite, ...(certain.sure || alias ? {} : { anyState: true }) });
    if (saved) {
      // Read the page again, because an office can move. Anything no longer there is looked up afresh.
      const pages = new Map();
      for (const { page } of saved.contacts) if (!pages.has(page)) pages.set(page, await read(page).then(parsePage, () => null));
      const contacts = saved.contacts.map((contact) => fromPage(checkContact(contact)));
      if (contacts.length && contacts.every((contact) => pages.get(contact.page) && sameOnPage(contact, pages.get(contact.page)))) return { contacts, site: homePage(saved.page), page: saved.page, ...(saved.anyState ? { anyState: true } : {}) };
    }
  }
  return findContacts(alias || name, { ...place, website, read, known, also: alias ? [name] : [] });
}

// Rebuilding reads thousands of websites, a few pages each and one at a time for each site. Several processes share the work,
// and each answer is kept in a folder as it comes, so a run that stops can go on: node server/adapters/hospitals/offices.mjs <folder>
const jobs = () => [
  ...listRows().filter(([platform]) => platform === "epic").map((row) => ({ id: row[1] + "|" + row[2], name: row[2], issuer: row[1], options: describe(row) })),
  ...listedSites().map(({ host, names }) => ({ id: host, host, name: names[0], options: { website: host, also: names.slice(1, 8) } })),
];
async function work(part, parts, log) {
  const done = new Set(fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line).id) : []);
  const mine = jobs().filter(({ id }, i) => i % parts === part && !done.has(id));
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let job; (job = mine.shift());) {
      const { id, name, issuer, host, options } = job, answer = await findContacts(name, options).catch(() => ({ contacts: [], reason: "error" }));
      fs.appendFileSync(log, JSON.stringify({ id, ...(host ? { host } : { name, issuer }), reason: answer.reason || "found", page: answer.page, contacts: answer.contacts, ...(answer.anyState ? { anyState: true } : {}) }) + "\n");
    }
  }));
}
async function build(folder) {
  fs.mkdirSync(folder, { recursive: true });
  // A new count would deal the sites out differently, so a run that goes on keeps the count it started with.
  const begun = fs.readdirSync(folder).map((name) => Number(name.match(/-of-(\d+)\.jsonl$/)?.[1])).find(Boolean);
  const parts = begun || Math.max(1, Math.min(4, os.availableParallelism() >> 1, Math.floor(os.freemem() / 8e8))), logs = Array.from({ length: parts }, (_, i) => path.join(folder, "offices-" + i + "-of-" + parts + ".jsonl"));
  await Promise.all(logs.map((log, i) => new Promise((done, fail) => fork(fileURLToPath(import.meta.url), ["part", i, parts, log], { env: { ...process.env, UV_THREADPOOL_SIZE: "32" } })
    .on("exit", (code) => code ? fail(Error("Part " + i + " stopped. Run it again to go on.")) : done()))));
  const answers = logs.flatMap((log) => fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))), reasons = {};
  for (const { reason } of answers) reasons[reason] = (reasons[reason] || 0) + 1;
  const same = (a, b) => a.host ? a.host === b.host : a.name === b.name && a.issuer === b.issuer;
  const found = answers.filter(({ contacts }) => contacts.length).map(({ id, reason, ...row }) => row);
  // A website that could not be read today keeps what was found before. It is read again before it is used anyway.
  const missed = answers.filter(({ reason }) => reason !== "found" && reason !== "none"), before = fs.existsSync(file) ? unpack(file).rows : [];
  const rows = [...found, ...before.filter((row) => missed.some((answer) => same(answer, row)))];
  if (rows.length < before.length * .8) throw Error("Too few offices were found. The saved list was kept.");
  const order = (row) => row.host || row.name + row.issuer;
  rows.sort((a, b) => order(a).localeCompare(order(b)));
  fs.writeFileSync(file, gzipSync(JSON.stringify({ built: new Date().toISOString().slice(0, 10), rows }), { level: 9 }));
  console.log(answers.length + " health systems and websites, " + rows.length + " records offices. " + JSON.stringify(reasons));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, part, parts, log] = process.argv.slice(2);
  // A stalled connection alone does not keep a program running, so its time limit would never come.
  setInterval(() => {}, 1000);
  if (mode === "part") await work(Number(part), Number(parts), log);
  else await build(mode || path.join(os.tmpdir(), "throughline-offices"));
  process.exit();
}
