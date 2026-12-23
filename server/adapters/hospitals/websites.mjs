// The website of each hospital and clinic, from three free public lists. The result ships with the app and is searched
// on this computer. Run `node server/adapters/hospitals/websites.mjs` to rebuild it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "hospital-websites.json.gz");
const lists = {
  // Homeland Infrastructure Foundation-Level Data, as FEMA shares it.
  hospitals: "https://services.arcgis.com/XG15cJAlne2vxtgt/arcgis/rest/services/Hospitals_RAPT/FeatureServer/6/query?f=json&where=1%3D1&returnGeometry=false&resultRecordCount=1000&outFields=NAME,ALT_NAME,STATE,WEBSITE&resultOffset=",
  // Federally funded health centers, from the Health Resources and Services Administration.
  centers: "https://data.hrsa.gov/DataDownload/DD_Files/Health_Center_Service_Delivery_and_LookAlike_Sites.csv",
  wikidata: "https://query.wikidata.org/sparql?query=" + encodeURIComponent(`SELECT DISTINCT ?l ?w WHERE {
    { ?i wdt:P31/wdt:P279* wd:Q16917 } UNION { ?i wdt:P31/wdt:P279* wd:Q4287745 } UNION { ?i wdt:P31/wdt:P279* wd:Q1774898 } UNION { ?i wdt:P452 wd:Q31207 } UNION { ?i wdt:P31 wd:Q11000047 }
    ?i wdt:P17 wd:Q30; wdt:P856 ?w; rdfs:label ?l. FILTER(LANG(?l)="en") }`),
};
const dropped = new Set(["the", "inc", "llc", "pllc", "pc", "pa", "ltd", "corp", "corporation", "and", "of", "at", "for"]);
export const nameKey = (name) => String(name || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’.]/g, "")
  .split(/[^a-z0-9]+/).filter((word) => word && !dropped.has(word)).join(" ");
const shared = /(^|\.)(facebook|linkedin|google|wixsite|yelp|wikipedia|twitter|instagram|healthgrades|va|archive)\.\w+$/;
export function homePage(value) {
  try {
    const text = String(value || "").trim(), url = new URL(/^https?:\/\//i.test(text) ? text : "https://" + text);
    const host = url.hostname.toLowerCase();
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) && !shared.test(host) ? host : "";
  } catch { return ""; }
}
export function csvRows(text) {
  const rows = [[]];
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    rows.at(-1).push(quoted === undefined ? plain : quoted.replace(/""/g, '"'));
    if (end !== ",") rows.push([]);
  }
  const [head, ...body] = rows.filter((row) => row.length > 1);
  return body.map((row) => Object.fromEntries(head.map((name, i) => [name, row[i]])));
}
export function combine(entries) {
  const seen = new Map();
  for (const [name, state, site] of entries) {
    const key = nameKey(name), host = homePage(site);
    if (key && host) seen.set([key, state, host].join("|"), [key, state, host]);
  }
  return [...seen.values()].sort((a, b) => a.join().localeCompare(b.join()));
}

// Words that many hospitals share. A name needs at least one other word before it can point at a website.
const common = new Set("health healthcare care medical medicine clinic clinics hospital hospitals center centers centre system systems services service network group associates physicians practice office main urgent primary family internal pediatrics community general regional memorial county city university state baptist methodist mercy saint st valley providence premier united advanced north south east west northside southside central american national first wellness home house department public international surgical surgery specialty orthopedic orthopaedic orthopaedics orthopedics womens mens childrens partners llp md do dr ip op outpatient inpatient location capital metro metropolitan heritage pacific atlantic coastal southern northern eastern western midwest alliance unity grace hope trinity sacred heart holy good samaritan life living new great lake river hills park 1 2 3".split(" "));
export const distinct = (key) => key.split(" ").some((word) => word.length > 1 && !common.has(word));
const ending = /( (health ?care|care|health|system|systems|services|network|group|associates|clinics?|hospitals?|medical|center|centers|llp|md))+$/;
// "Conemaugh Health System" is also "Conemaugh". A name left with only shared words keeps its ending.
export const coreName = (key) => { const core = key.replace(ending, ""); return distinct(core) ? core : key; };
const joined = (key) => key.replace(/ /g, "");

let cache;
const load = () => cache ||= JSON.parse(gunzipSync(fs.readFileSync(file)).toString("utf8")).rows.map(([key, state, host]) => ({ key, state, host, joined: joined(key) }));
export const bare = (host) => host.replace(/^www\./, "");
// Every website in the list, with the names it is listed under.
export function listedSites() {
  const sites = new Map();
  for (const { key, host } of load()) {
    if (!sites.has(bare(host))) sites.set(bare(host), new Set());
    sites.get(bare(host)).add(key);
  }
  return [...sites].map(([host, names]) => ({ host, names: [...names] }));
}
// Likely websites, best first: { host, sure, placed, exact }. exact means the list has this whole name. sure means this exact name is listed in the right state, and placed that a name like it is.
export function websitesFor(name, states = [], sites = [], known = load()) {
  const key = nameKey(name), whole = joined(key), core = joined(coreName(key)), votes = new Map();
  // "Premier Health" is a real name made of shared words. It only matches in full, and its website still has to say it.
  const plain = !distinct(key);
  const others = new Set(sites.map((site) => nameKey(site)).filter(distinct));
  for (const row of known) {
    const near = !row.state || !states.length || states.includes(row.state), exact = row.joined === whole;
    const score = !near ? 0 : exact ? 1000 : plain ? 0 : core.length > 4 && row.joined.startsWith(core) ? 10 : row.joined.length > 7 && row.key.includes(" ") && distinct(row.key) && whole.startsWith(row.joined) ? 10 : others.has(row.key) ? 1 : 0;
    if (!score) continue;
    const vote = votes.get(bare(row.host)) || { host: row.host, score: 0, sure: false, placed: false, exact: false };
    vote.score += score;
    vote.placed ||= score > 1 && !!row.state && states.includes(row.state);
    vote.exact ||= !plain && exact;
    vote.sure ||= !plain && exact && !!row.state && states.includes(row.state);
    votes.set(bare(row.host), vote);
  }
  return [...votes.values()].sort((a, b) => b.score - a.score || a.host.localeCompare(b.host)).slice(0, 3).map(({ host, sure, placed, exact }) => ({ host, sure, placed, ...(exact ? { exact } : {}) }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const get = async (url, type, tries = 3) => {
    const response = await fetch(url, { headers: { "User-Agent": "throughline-directory-build/1.0", Accept: type } });
    if (tries > 1 && (response.status === 429 || response.status >= 500)) {
      await new Promise((done) => setTimeout(done, Math.min(Number(response.headers.get("retry-after")) || 20, 120) * 1000));
      return get(url, type, tries - 1);
    }
    if (!response.ok) throw Error(new URL(url).hostname + " answered " + response.status + ". The saved list was kept.");
    return response;
  };
  const entries = [];
  for (let from = 0; ;) {
    const { features } = await (await get(lists.hospitals + from, "application/json")).json();
    if (!features?.length) break;
    from += features.length;
    for (const { attributes: a } of features) for (const name of [a.NAME, a.ALT_NAME]) if (name !== "NOT AVAILABLE") entries.push([name, a.STATE, a.WEBSITE]);
  }
  for (const row of csvRows(await (await get(lists.centers, "*/*")).text())) for (const name of [row["Site Name"], row["Health Center Name"]]) entries.push([name, row["Site State Abbreviation"], row["Site Web Address"]]);
  for (const row of csvRows(await (await get(lists.wikidata, "text/csv")).text())) entries.push([row.l, "", row.w]);
  const rows = combine(entries);
  if (rows.length < 15000) throw Error("The lists look incomplete. The saved list was kept.");
  fs.writeFileSync(file, gzipSync(JSON.stringify({ built: new Date().toISOString().slice(0, 10), rows }), { level: 9 }));
  console.log(rows.length + " names · " + new Set(rows.map(([, , host]) => bare(host))).size + " websites · " + (fs.statSync(file).size / 1e6).toFixed(2) + " MB");
}
