// The records office of each Epic health system, read from its own website by finder.mjs. The list ships with the app,
// so most lookups need no search and nobody learns which hospital a patient asks about. Run `node offices.mjs` to rebuild it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { checkContact } from "./drafts.mjs";
import { findContacts, fromPage, parsePage, readPage, sameOnPage } from "./finder.mjs";
import { homePage, nameKey } from "./websites.mjs";

const folder = path.dirname(fileURLToPath(import.meta.url)), file = path.join(folder, "records-offices.json.gz");
const unpack = (from) => JSON.parse(gunzipSync(fs.readFileSync(from)).toString("utf8"));
let systems, offices;
// Where a hospital is, from the same list the patient picked it from.
export function placeOf(name, issuer) {
  systems ||= unpack(path.join(folder, "health-systems.json.gz")).rows;
  const key = nameKey(name), same = systems.filter((row) => nameKey(row[2]) === key), row = same.find((item) => item[1] === issuer) || (same.length === 1 && !issuer ? same[0] : undefined);
  return row ? describe(row) : { states: [], cities: [], sites: [] };
}
const describe = ([, , , states, sites]) => ({ states: states ? states.split(", ") : [], cities: [...new Set(sites.map(([, where]) => where.split(", ")[0]).filter(Boolean))], sites: sites.map(([site]) => site) });

export async function officeFor(name, { issuer = "", website = "", read = readPage, known, list } = {}) {
  const place = placeOf(name, issuer);
  if (!website) {
    offices ||= fs.existsSync(file) ? unpack(file).rows : [];
    const same = (list || offices).filter((row) => nameKey(row.name) === nameKey(name)), saved = same.find((row) => row.issuer === issuer) || (same.length === 1 && !issuer ? same[0] : undefined);
    if (saved) {
      // Read the page again, because an office can move. Anything no longer there is looked up afresh.
      const pages = new Map();
      for (const { page } of saved.contacts) if (!pages.has(page)) pages.set(page, await read(page).then(parsePage, () => null));
      const contacts = saved.contacts.map((contact) => fromPage(checkContact(contact)));
      if (contacts.length && contacts.every((contact) => pages.get(contact.page) && sameOnPage(contact, pages.get(contact.page)))) return { contacts, site: homePage(saved.page), page: saved.page, ...(saved.anyState ? { anyState: true } : {}) };
    }
  }
  return findContacts(name, { ...place, website, read, known });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rows = unpack(path.join(folder, "health-systems.json.gz")).rows.filter(([platform]) => platform === "epic"), found = [], reasons = {};
  let next = 0;
  await Promise.all(Array.from({ length: 16 }, async () => {
    while (next < rows.length) {
      const row = rows[next++], answer = await findContacts(row[2], describe(row)).catch(() => ({ contacts: [], reason: "error" }));
      reasons[answer.reason || "found"] = (reasons[answer.reason || "found"] || 0) + 1;
      if (answer.contacts.length) found.push({ name: row[2], issuer: row[1], page: answer.page, contacts: answer.contacts, ...(answer.anyState ? { anyState: true } : {}) });
      if (process.env.VERBOSE) console.log(JSON.stringify({ name: row[2], states: row[3], ...answer }));
    }
  }));
  if (found.length < 200) throw Error("Too few offices were found. The saved list was kept.");
  found.sort((a, b) => a.name.localeCompare(b.name) || a.issuer.localeCompare(b.issuer));
  fs.writeFileSync(file, gzipSync(JSON.stringify({ built: new Date().toISOString().slice(0, 10), rows: found }), { level: 9 }));
  console.log(rows.length + " health systems · " + Object.entries(reasons).map(([reason, count]) => reason + " " + count).join(" · "));
  process.exit();
}
