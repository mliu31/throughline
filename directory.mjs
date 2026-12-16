// Every health system a patient can connect. The list ships with the app and is searched on this computer,
// so nobody else learns which hospital a patient looks for. Run `npm run directory` to rebuild it.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { gunzipSync, gzipSync } from "node:zlib";

const name = "health-systems.json.gz", shipped = path.join(path.dirname(fileURLToPath(import.meta.url)), name);
// A newer list downloaded in the background, kept in the workspace folder. The list that ships with the app stays as it is.
let fresh = "";
// Each vendor must publish these lists under the federal certification rules.
const lists = {
  epic: "https://open.epic.com/Endpoints/Brands",
  athena: "https://service-base-urls.api.fhir.athena.io/athena-fhir-service-base-urls.json",
};
export const platforms = { epic: "Epic", athena: "athenahealth" };

// One sign-in server is one connection, even when several organizations share it.
export const connectionId = (platform, issuer) =>
  platform + "-" + createHash("sha256").update(issuer).digest("hex").slice(0, 14);

const words = (value) => String(value || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
const small = new Set(["and", "of", "the", "for", "at", "in"]);
const initials = /^(llc|pllc|pc|pa|md|do|ent|obgyn|ob|gyn|usa|uw|ii|iii|iv|(?!(?:st|mt|ft|dr)$)[bcdfghjklmnpqrstvwxz]{2,4})$/i;
export function readable(name) {
  const clean = String(name || "").replace(/\s+/g, " ").trim();
  // A short name in capitals, such as UCSF, is already right.
  if (clean !== clean.toUpperCase() || /^[A-Z]{2,5}$/.test(clean)) return clean;
  return clean.replace(/[A-Z][A-Z']*/g, (word, at) => initials.test(word) ? word
    : at && small.has(word.toLowerCase()) ? word.toLowerCase() : word[0] + word.slice(1).toLowerCase());
}
// athenahealth lists a practice's locations and no name for the practice itself. Use the longest run of words
// that most of its locations share, such as "Campbell Clinic" in "Campbell Clinic Oxford".
export function sharedName(names) {
  if (names.length === 1) return names[0];
  const counts = new Map();
  for (const name of names) {
    const parts = name.split(/\s+/), runs = new Set();
    for (let from = 0; from < parts.length; from++) {
      for (let to = from + 1; to <= Math.min(parts.length, from + 8); to++) runs.add(parts.slice(from, to).join(" "));
    }
    for (const run of runs) counts.set(run, (counts.get(run) || 0) + 1);
  }
  const common = [...counts].filter(([run, count]) => count > names.length / 2 && words(run).length > 1 && words(run).some((word) => word.length > 3 && !small.has(word)))
    .sort((a, b) => b[0].length - a[0].length)[0];
  return common ? common[0].replace(/^[\s\-–,&]+|[\s\-–,&]+$/g, "") : names[0];
}
const place = (address) => [readable(address?.city), address?.state].filter(Boolean).join(", ");

export function epicRows(bundle) {
  const resources = new Map(bundle.entry.map(({ fullUrl, resource }) => [fullUrl, resource]));
  const rows = new Map();
  for (const [url, r] of resources) {
    if (r.resourceType !== "Organization" || r.partOf) continue;
    const issuer = (r.endpoint || []).map((e) => resources.get(e.reference)).find((e) => e?.status === "active")?.address;
    if (!issuer?.startsWith("https://")) continue;
    // Insurers publish here too. They hold claims, not charts.
    const types = (r.type || []).flatMap((t) => (t.coding || []).map((c) => c.code));
    if (types.length && !types.includes("prov")) continue;
    const states = [...new Set((r.address || []).map((a) => a.state).filter(Boolean))].join(", ");
    rows.set(url, ["epic", issuer.replace(/\/+$/, ""), r.name.trim(), states, (r.alias || []).map((name) => [readable(name), ""])]);
  }
  for (const r of resources.values()) {
    if (r.resourceType === "Organization" && r.partOf) rows.get(r.partOf.reference)?.[4].push([readable(r.name), place(r.address?.[0])]);
  }
  return [...rows.values()];
}
export function athenaRows(bundle) {
  const endpoints = new Map(), practices = new Map();
  for (const { resource: r } of bundle.entry) {
    // Each practice also lists the shared server. Only its own address limits a sign-in to that practice.
    if (r.resourceType === "Endpoint" && r.status === "active" && /^https:\/\/[^/]+\/\d+\/brand\/\d+\//.test(r.address)) {
      endpoints.set("Endpoint/" + r.id, r.address.replace(/\/+$/, ""));
    }
  }
  for (const { resource: r } of bundle.entry) {
    if (r.resourceType !== "Organization") continue;
    for (const { reference } of r.endpoint || []) {
      const issuer = endpoints.get(reference);
      if (!issuer) continue;
      if (!practices.has(issuer)) practices.set(issuer, []);
      practices.get(issuer).push([String(r.name).replace(/\s+/g, " ").trim(), place(r.address?.[0]), r.address?.[0]?.state || ""]);
    }
  }
  return [...practices].map(([issuer, sites]) => ["athena", issuer, readable(sharedName(sites.map(([name]) => name))),
    [...new Set(sites.map(([, , state]) => state).filter(Boolean))].join(", "), sites.map(([name, where]) => [readable(name), where])]);
}

let saved, cache;
const unpack = (from) => JSON.parse(gunzipSync(fs.readFileSync(from)).toString("utf8"));
// The newest of the shipped list and the downloaded one.
const current = () => saved ||= [shipped, fresh].filter((from) => from && fs.existsSync(from)).map(unpack).sort((a, b) => b.built.localeCompare(a.built))[0];
export const listRows = () => current().rows;
const readRows = listRows;
function load() {
  cache ||= index(readRows());
  return cache;
}
export function index(rows) {
  return rows.map(([platform, issuer, name, states, sites]) => {
    const seen = new Set();
    const places = sites.filter(([site, where]) => !seen.has(site + where) && seen.add(site + where));
    const key = " " + words(name).join(" "), siteKeys = places.map(([site, where]) => " " + words(site + " " + where).join(" "));
    // Every word of the row in one string. A row missing a typed word anywhere is skipped before its locations are checked.
    return { platform, issuer, name, states, sites: places, key, siteKeys, all: key + siteKeys.join("") };
  });
}
// Each typed word must start a word in the name, or in one location's name and city.
// A platform narrows the search to the places on it.
export function search(query, rows = load(), limit = 20, platform = "") {
  const typed = words(query);
  if (typed.join("").length < 2) return [];
  const fits = (text) => typed.every((word) => text.includes(" " + word));
  const phrase = " " + typed.join(" "), found = [];
  for (const row of rows) {
    if ((platform && row.platform !== platform) || !fits(row.all)) continue;
    const named = fits(row.key);
    let hits = 0, site = -1;
    // A name and its city can be split between the system and one of its locations.
    row.siteKeys.forEach((text, i) => {
      if (!fits(named ? text : row.key + text)) return;
      hits++;
      if (site < 0 || (text.startsWith(phrase) && !row.siteKeys[site].startsWith(phrase))) site = i;
    });
    if (!named && !hits) continue;
    const score = (row.key === phrase ? 8 : named && row.key.startsWith(phrase) ? 6 : named ? 4 : row.siteKeys[site].startsWith(phrase) ? 3 : 1);
    found.push({ row, score, site });
  }
  return found.sort((a, b) => b.score - a.score || b.row.sites.length - a.row.sites.length || a.row.name.localeCompare(b.row.name))
    .slice(0, limit).map(({ row, score, site }) => {
      const states = row.states.split(", "), match = score < 4 && row.sites.length > 1 && row.sites[site].filter(Boolean).join(" · ");
      return {
      id: connectionId(row.platform, row.issuer),
      name: row.name,
      vendor: platforms[row.platform],
      place: match ? "" : row.sites.length === 1 ? row.sites[0][1] || row.states
        : states.length > 4 ? states.slice(0, 3).join(", ") + " and " + (states.length - 3) + " more states" : row.states,
      locations: row.sites.length,
      ...(match ? { match } : {}),
      };
    });
}
const cityName = (where) => where.replace(/^[^,]+/, (city) => city === city.toUpperCase() ? city.toLowerCase().replace(/(^|[\s-])[a-z]/g, (c) => c.toUpperCase()) : city);
const mostCommon = (items) => {
  const counts = new Map();
  for (const item of items) counts.set(item, (counts.get(item) || 0) + 1);
  const [first, second] = [...counts].sort((a, b) => b[1] - a[1]);
  return first && first[1] !== second?.[1] ? first[0] : "";
};
// Where a patient goes in a health system: the city of the clinics they visited, or the one with the most locations.
// When two cities tie, it gets its states.
export function whereabouts({ issuer, name }, clinics = [], rows = readRows()) {
  // Indexing every row takes seconds. One is enough here.
  // A place the patient typed in has only a name. It must match one health system exactly.
  const typed = words(name).join(" "), sharing = issuer ? rows.filter((r) => r[1] === issuer) : rows.filter((r) => words(r[2]).join(" ") === typed);
  if (!issuer && sharing.length !== 1) return "";
  // Several health systems can share one sign-in. Then only the name tells them apart.
  const found = sharing.length > 1 ? sharing.find((r) => r[2] === name) : sharing[0];
  if (!found) return "";
  const [row] = index([found]);
  const sites = row.sites.filter(([, where]) => where).map(([name, where]) => ({ name: words(name).join(" "), where: cityName(where) }));
  const visited = clinics.flatMap((clinic) => {
    const cities = new Set(sites.filter(({ name }) => name === words(clinic).join(" ")).map(({ where }) => where));
    return cities.size === 1 ? [...cities] : [];
  });
  const most = mostCommon(visited);
  if (most) return most;
  const main = mostCommon(sites.map(({ where }) => where));
  if (main) return main;
  const states = row.states.split(", ").filter(Boolean);
  return states.length > 4 ? states.slice(0, 3).join(", ") + " and " + (states.length - 3) + " more states" : states.join(", ");
}
// athenahealth's shared sign-in names the practice in the patient ID. A practice can hold many brands and chart-sharing
// groups, each listed with its own address. The patient's brand and group pick one. Without them, only a practice with
// a single address is certain.
export function athenaPractice({ practice, brands = [], groups = [] }, rows = readRows()) {
  const known = (ids) => ids.filter((id) => id && id !== "0");
  const [brand, group] = [known(brands), known(groups)];
  const found = rows.flatMap((row) => {
    const [, at, b, c] = row[0] === "athena" && /^https:\/\/[^/]+\/(\d+)\/brand\/(\d+)\/csg\/(\d+)\/fhir\/r4$/.exec(row[1]) || [];
    return at === String(practice) ? [{ row, brand: b, group: c }] : [];
  });
  const fits = found.filter((item) => (!brand.length || brand.includes(item.brand)) && (!group.length || group.includes(item.group)));
  const pick = fits.length === 1 ? fits[0] : found.length === 1 ? found[0] : null;
  return pick && { name: pick.row[2], vendor: platforms.athena, platform: "athena", issuer: pick.row[1] };
}
// The browser names a choice. Only an address from the list is ever used.
export function choose(id, name, rows = load()) {
  const row = rows.find((r) => r.name === name && connectionId(r.platform, r.issuer) === id);
  if (!row) throw Error("Choose a health system from the list.");
  return { name: row.name, vendor: platforms[row.platform], platform: row.platform, issuer: row.issuer };
}

// Downloads both vendors' lists and writes them to one small file. A list that looks cut short keeps the old file.
export async function build(to, { get = fetch, files = [] } = {}) {
  const read = async (key, saved) => {
    if (saved) return JSON.parse(fs.readFileSync(saved, "utf8"));
    const response = await get(lists[key], { headers: { Accept: "application/json", "User-Agent": "throughline/1.0 (personal health records app)" }, signal: AbortSignal.timeout(10 * 60 * 1000) });
    if (!response.ok) throw Error(platforms[key] + " answered " + response.status + ".");
    return response.json();
  };
  const rows = [...epicRows(await read("epic", files[0])), ...athenaRows(await read("athena", files[1]))];
  for (const platform of Object.keys(platforms)) {
    if (rows.filter((row) => row[0] === platform).length < 500) throw Error("The " + platforms[platform] + " list looks incomplete. The saved list was kept.");
  }
  // Written whole, then swapped in, so a search never reads half a file.
  fs.writeFileSync(to + ".part", gzipSync(JSON.stringify({ built: new Date().toLocaleDateString("en-CA"), rows }), { level: 9 }));
  fs.renameSync(to + ".part", to);
  return { systems: rows.length, locations: rows.reduce((sum, row) => sum + row[4].length, 0) };
}
// Keeps the list no older than a week, in the background. The vendors' files are hundreds of megabytes,
// so a worker thread reads them and the app keeps answering. Only the whole lists are downloaded, so nobody
// learns which hospital a patient looks for.
export function keepFresh(folder, { days = 7, wait = 60 * 1000, every = 24 * 60 * 60 * 1000, update = (to) => inWorker(to) } = {}) {
  fresh = path.join(folder, name);
  saved = cache = undefined;
  let running = false;
  const check = async () => {
    const age = (Date.now() - Date.parse(current().built)) / 86400000;
    if (running || age < days) return false;
    running = true;
    try {
      const made = await update(fresh);
      saved = cache = undefined;
      // Index it now, not during the patient's next search.
      setImmediate(load);
      console.log("Health system list updated: " + made.systems + " health systems · " + made.locations + " locations.");
      return true;
    } catch (error) {
      // Tried again the next day. The list already here keeps working.
      console.error("The health system list was not updated. The saved one is still used.", error.message);
      return false;
    } finally {
      running = false;
    }
  };
  setTimeout(check, wait).unref();
  setInterval(check, every).unref();
  return check;
}
const inWorker = (to) => new Promise((resolve, reject) => {
  const worker = new Worker(new URL(import.meta.url), { workerData: { directoryTo: to } });
  worker.once("message", ({ made, error }) => made ? resolve(made) : reject(Error(error)));
  worker.once("error", reject);
  worker.once("exit", (code) => code && reject(Error("The update stopped.")));
});
if (!isMainThread && workerData?.directoryTo) {
  build(workerData.directoryTo).then((made) => parentPort.postMessage({ made }), (error) => parentPort.postMessage({ error: error.message }));
}

// A worker thread also sees this file as the one run, so only the main thread rebuilds the shipped list.
if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Pass two saved files to rebuild without downloading them again.
  const made = await build(shipped, { files: process.argv.slice(2, 4) });
  console.log(made.systems + " health systems · " + made.locations + " locations · " + (fs.statSync(shipped).size / 1e6).toFixed(1) + " MB");
}
