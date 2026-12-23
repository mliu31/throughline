// Finds a hospital's records office on its own website. Fixed rules only: the same pages always give the same answer.
// Each address is copied from a page that was read, and the patient sees that page's link.
import { lookup } from "node:dns/promises";
import net from "node:net";
import { checkContact, mergeContacts, site } from "../../requests/drafts.mjs";
import { bare, coreName, distinct, homePage, nameKey, websitesFor } from "./websites.mjs";

const privateHost = (address) => net.isIPv6(address) ? !/^[23]/.test(address) : /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|22[4-9]|2[3-5]\d)\./.test(address + ".");
export async function readPage(address, type = /text\/html/, hops = 4) {
  const url = new URL(address);
  if (url.protocol === "http:") url.protocol = "https:";
  if (url.protocol !== "https:" || url.port || net.isIP(url.hostname.replace(/[[\]]/g, "")) || (await lookup(url.hostname, { all: true })).some((found) => privateHost(found.address))) throw Error("Not a public page.");
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(12000), headers: { Accept: "text/html,application/xml", "User-Agent": "throughline/1.0 (personal health records app)" } });
  if (response.status >= 300 && response.status < 400 && hops) {
    const next = new URL(response.headers.get("location"), url);
    if (/(^|\.)(perfdrive|captcha-delivery|queue-it|datadome)\.\w+$/.test(next.hostname)) throw Object.assign(Error("The page could not be read."), { refused: true });
    return readPage(next, type, hops - 1);
  }
  if (!response.ok || !type.test(response.headers.get("content-type") || "")) {
    await response.body?.cancel();
    // A site can refuse programs. That is its choice, so throughline stops and the patient opens it instead.
    throw Object.assign(Error("The page could not be read."), { refused: [401, 403, 429, 503].includes(response.status) });
  }
  let html = "";
  const decoder = new TextDecoder();
  for await (const chunk of response.body) if ((html += decoder.decode(chunk, { stream: true })).length > 4e6) break;
  return { url: url.href, html };
}

const named = { amp: "&", nbsp: " ", quot: '"', apos: "'", lt: "<", gt: ">", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'" };
const decode = (text) => text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code) => {
  if (code[0] !== "#") return named[code.toLowerCase()] ?? whole;
  const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
  return point > 0 && point < 0x110000 ? String.fromCodePoint(point) : " ";
});
const words = (html) => decode(decode(html.replace(/<[^>]*>/g, " ")).replace(/<[^>]*>/g, " ")).replace(/[\s\u00a0\u200b]+/g, " ").trim();
const attribute = (tag, name) => decode((tag.match(new RegExp("\\s" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i")) || []).slice(1).find((value) => value !== undefined) || "").trim();
// The boxes a visitor would fill in, not counting a search or sign-up box.
const countFields = (html) => Math.max(0, ...[...html.matchAll(/<form\b[\s\S]*?<\/form>/gi)].map(([part]) => (part.match(/<(textarea|select|input\b(?![^>]*type=["']?(hidden|submit|button|search|image|reset)))\b/gi) || []).length));
export function parsePage({ url, html }) {
  const clean = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    // Some sites scramble an email address until a script runs.
    .replace(/<(a|span)\b[^>]*data-cfemail="([0-9a-f]+)"[^>]*>[\s\S]*?<\/\1>/gi, (_, tag, hex) => {
      const bytes = Buffer.from(hex, "hex");
      return " " + String.fromCharCode(...bytes.subarray(1).map((byte) => byte ^ bytes[0])) + " ";
    });
  const links = [];
  const shown = clean.replace(/(<a\b[^>]*>)([\s\S]*?)<\/a\s*>/gi, (_, tag, inner) => {
    const href = attribute(tag, "href"), text = words(inner) || attribute(tag, "aria-label") || attribute(tag, "title");
    if (/^mailto:/i.test(href)) {
      let to = href.slice(7).split("?")[0];
      try { to = decodeURIComponent(to); } catch { /* Keep it as written. */ }
      return " " + text + (text.toLowerCase().includes(to.toLowerCase()) ? " " : " " + to + " ");
    }
    try {
      const target = new URL(href, url);
      if (/^https?:$/.test(target.protocol) && href && !href.startsWith("#")) { target.hash = ""; links.push({ url: target.href, text }); }
    } catch { /* Not a link. */ }
    return " " + inner + " ";
  });
  const heading = words((clean.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || ""), title = words((clean.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
  const owner = [...clean.matchAll(/<meta\b[^>]*>/gi)].filter(([tag]) => /og:site_name|application-name/i.test(tag)).map(([tag]) => attribute(tag, "content")).join(" ");
  const body = shown.replace(/<title\b[\s\S]*?<\/title>/i, " ").replace(/<img\b[^>]*>/gi, (tag) => " " + attribute(tag, "alt") + " ");
  return { url, title, heading, owner, text: words(body), links, raw: html.slice(0, 1e6), fields: countFields(clean) };
}

const records = /\b(medical|health|patient) records?\b|\brelease of (medical |health |patient )?(information|records?)\b|\bhealth information (management|services)\b|\brecords? (request|release)s?\b|\brequest (for )?(your |my |a copy of |copies of )*(medical |health )?records?\b/i;
const pathWords = (url) => { try { return decodeURIComponent(new URL(url).pathname).replace(/[-_/.+]+/g, " "); } catch { return ""; } };
const unrelated = /\b(academics?|degree|school|amend\w*|exchange|third party|correction|retention|career|job|news|blog|stories|employee|volunteer|donat\w*|research|event|classes|vendor|student|bill|billing|pay|financial|provider directory|find a doctor)s?\b/i;
const onTheWay = /^(for )?(our )?patients?( (and|&) (visitors?|famil(y|ies)|guests?|caregivers?))?$|^patients? (resources|information|care|services|guide|forms|support|tools|center|education)|^(for patients|resources|forms|visitors|contact( us)?|about us|patient portal|privacy)/i;
function worth(link) {
  const path = pathWords(link.url);
  if (/\.(pdf|docx?|jpe?g|png|zip|ics)$/i.test(new URL(link.url).pathname)) return 0;
  const score = (records.test(link.text) ? 10 : 0) + (records.test(path) ? 8 : 0);
  // The English page comes before its translations.
  if (score && /^\/(\w\w\/)?(es|zh|vi|ko|ru|ar|fr|ht)(-\w+)?\//i.test(new URL(link.url).pathname)) return 1;
  if (score) return score - (unrelated.test(link.text + " " + path) ? 7 : 0);
  return onTheWay.test(link.text.trim()) && link.text.length < 40 ? (/patient|form|resource/i.test(link.text) ? 3 : 1) : 0;
}
// Large hospitals keep separate records offices for parts such as hospice. The main office comes first.
const oneDepartment = (page) => /\b(locations?|hospice|home health|home care|dental|imaging|radiology|physical therapy|behavioral|foundation|mychart|add medical|faqs?)\b/i.test(pathWords(page.url));
const partOfHospital = /\b(hospice|home health|home care|dental|foundation|behavioral)\b/i;
// A company that sells software to hospitals is not a hospital.
const forOthers = (page) => /\b(book|request|schedule|get) a demo\b/i.test(page.text) || /\b(public records?|academics?|degrees?|school|curriculum|amend\w*|exchange|third party|for (physicians|providers|clinicians|(health ?care )?professionals)|careers?|jobs?|news)\b/i.test(pathWords(page.url) + " " + page.heading);
const isRecordsPage = (page) => !forOthers(page) && (records.test(page.heading) || records.test(page.title.split(/[|–—]| - /)[0]) || records.test(pathWords(page.url)));

const quoteAt = (text, from, to) => {
  const start = text.indexOf(" ", Math.max(0, from - 60)), end = text.lastIndexOf(" ", Math.min(text.length, to + 20));
  return text.slice(from <= 60 ? 0 : start + 1, end > to ? end : to).trim();
};
const phone = /(?<![\d-])(?:\+?1[\s.-]{0,2})?\(?([2-9]\d{2})\)?[\s.–-]{0,3}(\d{3})[\s.–-]{0,3}(\d{4})(?!\d)/g;
const providers = /\b(health ?care professionals?|providers?|physicians?) (may|can|should|must)\b|\b(if you are a|for) (health ?care )?(provider|physician)s?\b|\b(provider|physician)s?( offices?| requests?| use)? only\b|\bfor (referring|health ?care) (provider|physician)s?\b/i;
// The notice every clinic must print lists the government's own complaint offices.
const government = /civil rights|U\.? ?S\.? Department|department of (agriculture|health and human)|USDA|Washington,? D\.?C\.? ?20|ombudsman|discriminat|grievance/i;
const otherOffice = /\b(billing|pharmacy|appointments?|scheduling|referrals?|human resources|marketing|admissions?|financial|insurance|disability|fmla|media|attorneys?|subpoenas?|continu(ation|ity) of care|continuing care|imaging|radiology|data ?integrity|amend\w*)\b/i;
// The hospital or address printed before a number, without the other numbers around it.
function placeBefore(text, from, at) {
  const near = text.slice(Math.max(from, at - 320), at).replace(phone, " ").replace(/[^\s@]+@[^\s@]+/g, " ")
    .replace(/\b(phone|telephone|tel|fax|facsimile|e-?mail|number|ext\.? ?\d*|hours( of operation)?|monday|tuesday|wednesday|thursday|friday|a\.?m\.?|p\.?m\.?|closed|holidays|\d{1,2}:\d\d|or|to)\b[:.#]*/gi, " ").replace(/\s+([,.:;|–-]\s*)+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  return near.length < 91 ? near : near.slice(near.indexOf(" ", near.length - 90) + 1);
}
// Some pages print the address after the number instead: "Springfield Fax: 555-555-0100, 1 Main St Springfield, IL 62701".
const placeAfter = (text, end, next = text.length) => text.slice(end, Math.min(next, end + 260)).match(/^.*?, [A-Z]{2},? \d{5}/)?.[0].trim();
const hasAddress = /, [A-Z]{2},? \d{5}/;
function best(found, what) {
  const good = found.filter((item) => item.score > 0).sort((a, b) => b.score - a.score || a.at - b.at), top = good[0];
  if (!top) return;
  // A page can list an office for each location. The patient picks from them.
  const own = good.filter((item) => !item.providers), first = own.reduce((early, item) => !early || item.at < early.at ? item : early, undefined);
  const below = own.length > 1 && own.every((item) => item.after) && !hasAddress.test(first.place);
  const options = [...new Map(own.map((item) => [item.same, { to: item.to, quote: (below ? item.after : item.place) || item.quote }]).reverse()).values()].reverse().slice(0, 40), others = { size: options.length };
  const note = top.providers ? "The website lists this for providers, not patients." : others.size > 1 ? "This page lists " + others.size + " " + what + ". Pick the one for your location." : "";
  return { to: top.to, quote: top.quote, note, count: others.size, options, score: top.score - (top.providers ? 5 : 0) };
}
export function emailOn({ text }) {
  return best([...text.matchAll(/[a-z0-9][a-z0-9._%+'-]*@[a-z0-9-]+(\.[a-z0-9-]+)+/gi)].map((match, i, all) => {
    const local = match[0].split("@")[0].toLowerCase(), before = text.slice(Math.max(0, match.index - 160), match.index);
    const named = /record|release|medrec|healthinfo|(^|[._-])(him|roi|hims)([._-]|$)|^(him|roi)|(him|roi)$/.test(local);
    const wrong = /billing|market|career|media|^hr$|jobs|web|foundation|privacy|compliance|support|donat|feedback|noreply|press|subpoena|integrity|amend|^status|customer|^info$|epicc?are|carelink/.test(local);
    const near = before.slice(-110);
    return { to: match[0], same: match[0].toLowerCase(), at: match.index, providers: providers.test(near), place: placeBefore(text, i ? all[i - 1].index + all[i - 1][0].length : 0, match.index), after: placeAfter(text, match.index + match[0].length, all[i + 1]?.index), quote: quoteAt(text, match.index, match.index + match[0].length),
      score: government.test(before) ? 0 : (named ? 4 : 0) + (records.test(near) ? 2 : 0) - (wrong ? 9 : 0) - (otherOffice.test(before.slice(-60)) && !named ? 4 : 0) };
  }), "email addresses");
}
// Where the previous fax number ended. A phone number in between belongs to the same office.
const faxEnd = (text, numbers, i) => {
  for (let k = i - 1; k >= 0; k--) if (/\b(fax|facsimile)\b[^a-z]*(number)?[^a-z]*$/i.test(text.slice(Math.max(0, numbers[k].index - 25), numbers[k].index))) return numbers[k].index + numbers[k][0].length;
  return 0;
};
export function faxOn({ text }) {
  const numbers = [...text.matchAll(phone)];
  return best(numbers.flatMap((match, i) => {
    const last = i ? numbers[i - 1].index + numbers[i - 1][0].length : 0, end = match.index + match[0].length;
    // The word must belong to this number, not to the one before it or after it.
    const before = text.slice(Math.max(last, match.index - 70), match.index), after = text.slice(end, end + 12);
    const label = before.match(/\b(fax|facsimile)\b(?!.*\b(phone|call|tel|telephone|voice|office|toll)\b)/i);
    // In a table, the heading "Fax" can sit before another column's phone number.
    if (label && (before.length - label.index > 55 || /\b(address|e-?mail|location|hours)\b/i.test(before.slice(label.index)))) return [];
    if (!label && !/^\s*[([-]?\s*(fax|f)\b\s*[)\]]/i.test(after)) return [];
    // "(608) 555-0100 (fax) (608) 555-0101" labels the first number only.
    if (label && i && /^\s*[([]\s*(fax|f)\b\s*[)\]]/i.test(text.slice(last, last + 12)) && before.trim().length < 8) return [];
    const near = text.slice(Math.max(0, match.index - 220), match.index);
    return [{ to: "(" + match[1] + ") " + match[2] + "-" + match[3], same: match[1] + match[2] + match[3], at: match.index, providers: providers.test(near.slice(-120)), place: placeBefore(text, faxEnd(text, numbers, i), match.index), after: placeAfter(text, end, numbers[i + 1]?.index), quote: quoteAt(text, match.index, end),
      score: government.test(near) || !/record|request|release|form\b|authori[sz]ation|send|submit|\bHIM\b/i.test(near + text.slice(end, end + 60)) ? 0 : 2 + (records.test(near) ? 3 : 0) - (otherOffice.test(near.slice(-70)) ? 6 : 0) }];
  }), "fax numbers");
}
// Companies hospitals hire to take records requests online.
const recordsCompany = /(^|\.)(swellbox|verisma|mrocorp|mroportal|vrcnetwork|datavant|cioxhealth|chartrequest|sharecare|medicopy|bactesroi|scanstat|healthmark-group|roilink|recordquest|morganrecords|rrsmedical|medicalrecords|jotform|formstack|docusign)\.\w+$/;
// Anyone can make any form with these, so the link itself has to be about records.
const formBuilder = /(^|\.)(jotform|formstack|docusign)\.\w+$/;
// "Request medical records by completing the form below": the form is on the page itself, even when a script draws it.
const formHere = /\brequest\b.{0,40}\brecords?\b.{0,60}\b(complet|fill|submit|us)\w*( (out|in))? (the|this|our)( [\w-]+){0,4} form (below|on this page)\b|\b(complet|fill|submit|us)\w*( (out|in))? (the|this|our)( [\w-]+){0,4} form (below|on this page) to request\b.{0,40}\brecords?\b/i;
const printed = ({ links }) => links.some((link) => /\.(pdf|docx?)$/i.test(new URL(link.url).pathname) && (records.test(link.text) || /authori[sz]ation|release/i.test(link.text)));
const asksHere = (page) => page.text.match(formHere) && !printed(page);
export function formOn(page) {
  const { links, url, text, fields, heading, title } = page;
  if (fields > 6 && /request|authori[sz]ation/i.test(heading + title)) return { to: url, quote: heading || title, note: "", score: 5 };
  if (asksHere(page)) return { to: url, quote: text.match(formHere)[0], note: "", score: 5 };
  const found = links.map((link, at) => {
    const target = new URL(link.url), company = recordsCompany.test(target.hostname), about = link.text + " " + pathWords(link.url);
    const asks = /\b(request|submit|order|start)\b/i.test(link.text), online = /\b(online|electronic\w*|portal|e-?request|web form|request form)\b/i.test(link.text);
    const usable = target.protocol === "https:" && !/\.(pdf|docx?)$/i.test(target.pathname) && link.url.split("#")[0] !== url.split("#")[0] && !/\b(login|sign in|log in|mychart|disability|fmla|forms portal|name change|amend\w*|restrict\w*|correct\w*|third.party|app|communications?|accounting|proxy|pay|payments?|invoice|except|donations?|public records?|privacy|terms of|agreement|download|patient portal|access your|radiology|imaging)\b/i.test(link.text) &&
      // The hospital's own page or a records company's request page, not that company's home page or bill payment.
      (company ? !/^pay/.test(target.hostname) && (target.pathname.length > 1 || target.hostname.replace(/^www\./, "").split(".").length > 2) : site(target.hostname) === site(new URL(url).hostname));
    return { to: link.url, same: link.url, at, quote: link.text, score: !usable ? 0 : company && (records.test(about) || ((asks || online) && !formBuilder.test(target.hostname))) ? 6 : company && !formBuilder.test(target.hostname) && !otherOffice.test(link.text) ? 4 : records.test(link.text) && online && (asks || /\b(form|authori[sz]ation|release)\b/i.test(link.text)) ? 3 : 0 };
  });
  const top = best(found, "forms");
  if (!top) return;
  // Several forms for several locations. Show the page that lists them.
  if (top.count > 1) return { ...top, to: url, note: "This page lists " + top.count + " forms. Pick the one for your location.", quote: top.quote || quoteAt(text, 0, 60) };
  return top;
}
// The hospital's own page gave this address, so it is fine for it to belong to a records company.
export const fromPage = ({ otherSite, ...contact }) => contact;
export function contactsOn(page) {
  return [["email", emailOn(page)], ["fax", faxOn(page)], ["online form", formOn(page)]].flatMap(([method, item]) => {
    if (!item) return [];
    try { return [{ ...fromPage(checkContact({ method, to: item.to, page: page.url, quote: item.quote, note: item.note, options: method === "online form" ? [] : item.options })), score: item.score - (oneDepartment(page) ? 4 : 0) }]; } catch { return []; }
  });
}

// Does this website say it belongs to this hospital? A wrong website would send the letter to the wrong place.
// Its title or owner must be the name, give or take an ending such as "Health System". Spaces do not matter, so
// "Honor Health" matches "HonorHealth", and "Tower Health" does not match "Tower Behavioral Health".
const solid = (key) => key.replace(/ /g, "");
export const says = (text, key) => {
  const parts = nameKey(text).split(" "), wanted = solid(key);
  return parts.some((_, from) => { let run = ""; for (let i = from; i < parts.length && run.length < wanted.length; i++) run += parts[i]; return run === wanted; });
};
export function belongsTo(page, name, anywhere = false, cities = [], listed = false) {
  const key = nameKey(name), core = solid(coreName(key));
  // "Brooklyn Health" could be any hospital in Brooklyn, so a name made from a place must match in full.
  const place = [...cities, ...Object.values(stateNames)].some((city) => solid(nameKey(city)) === core);
  // "Summit Oaks Hospital | Summit, New Jersey" names a town after the hospital. The town is not its name.
  const parts = [page.title, page.owner, page.heading].flatMap((text) => text.replace(townInTitle, "$1").replace(/^\s*(welcome to|home)\b/i, "").split(/\s[-–—:•·]\s|[|:•·,]/))
    // "Trinity Health Of New England" is one region of Trinity Health, with its own records office.
    .filter((part) => { const region = part.match(/\bof (?:the )?([A-Z][\w']+)/i); return !region || key.includes(nameKey(region[1])); }).map(nameKey).filter(Boolean);
  // On a website from the hospital list, "Duke Health" is "Duke University Health System".
  const loose = (part) => coreName(nameKey(part.replace(/\buniversity\b/g, "health")));
  return parts.some((part) => solid(part) === solid(key) || (listed && !place && distinct(loose(key)) && loose(part) === loose(key)) || (!place && solid(coreName(part)) === core) || (!place && key.includes(" ") && says(part, key))) || (anywhere && says(page.text.slice(0, 200000), key));
}
export const stateNames = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "Washington, DC", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming" };
const townInTitle = new RegExp("(^|[|–—:•·]|\\s-\\s)[^|–—:•·,]{2,40},\\s*(" + Object.entries(stateNames).flat().join("|") + ")\\b\\.?", "g");
// The page must also name one of the hospital's states or cities, because many hospitals share a name.
export function inPlace(page, states, cities) {
  const text = page.text + " " + page.title;
  // A list of every state, as in a form, says nothing about where the hospital is.
  const listed = Object.values(stateNames).filter((state) => text.includes(state)).length > 8;
  // Its own addresses settle it. A namesake in another state can still mention a city or state of this one.
  const addresses = [...text.matchAll(/\b([A-Z]{2})\.?,? \d{5}\b/g)].map(([, state]) => state).filter((state) => stateNames[state]);
  if (addresses.length) return addresses.some((state) => states.includes(state));
  // "Pat Sample, MD" is a doctor, not a place in Maryland.
  const degrees = ["MD", "PA", "MA"], cityNames = cities.filter((city) => city.length > 3 && (text.includes(city) || page.raw.includes(city + ", ")));
  return states.some((state) => (!degrees.includes(state) && new RegExp(", " + state + "\\b").test(text)) || (!listed && stateNames[state] && text.includes(stateNames[state]))) ||
    // A system in hundreds of cities shares some of their names with other places.
    cityNames.length > cities.length / 30;
}
// Addresses a hospital would likely have, from its name. Each one still has to say the hospital's name and state.
export function guesses(name) {
  const key = nameKey(name), names = [...new Set([key, coreName(key)])].filter(distinct).map((part) => part.replace(/ /g, "")).filter((part) => part.length > 6 && part.length < 41);
  return names.flatMap((part) => [part + ".org", part + ".com"]);
}

// A web developer's test copy of a hospital's website can be out of date.
const testCopy = /(^|\.)(wpengine|wpenginepowered|pantheonsite|azurewebsites|netlify|vercel|herokuapp)\.\w+$|(^|[.-])(staging|stage|stg|dev|test)[.-]/;
// Returns { contacts, site, page, reason }. reason: "site" no website known, "refused" it does not let programs read it, "none" nothing found.
// also: other names the patient's records use for the same hospital.
export async function findContacts(hospital, { states = [], cities = [], sites = [], website = "", also = [], read = readPage, known } = {}) {
  // Some lists add the state to the name, as in "MetroHealth OH".
  const full = hospital.trim(), tail = full.split(" ").at(-1);
  if (states.includes(tail) && full.includes(" ")) hospital = full.slice(0, -tail.length).trim();
  const open = async (address) => { try { return parsePage(await read(address)); } catch (error) { return { refused: error.refused }; } };
  const typed = website && homePage(website), listed = website ? [] : websitesFor(hospital, states, sites, known);
  const candidates = website ? typed ? [{ host: typed, typed: true }] : [] : [...listed, ...guesses(hospital).filter((guess) => !listed.some(({ host: other }) => bare(other) === guess)).map((guess) => ({ host: guess, guess: true }))];
  const belongs = (page, ...rest) => [hospital, ...also].some((name) => belongsTo(page, name, ...rest));
  let home, host = "", refused = false, moved = false;
  for (const candidate of candidates) {
    let page = await open("https://" + candidate.host + "/");
    if (!page.url && !page.refused && !candidate.host.startsWith("www.")) page = await open("https://www." + candidate.host + "/");
    if (page.refused && !candidate.guess && !refused) { host = candidate.host; refused = true; }
    if (!page.url || testCopy.test(new URL(page.url).hostname)) continue;
    const proven = candidate.typed || (candidate.sure && belongs(page, true)) || (belongs(page, false, cities, !candidate.guess) && (candidate.placed ? true : states.length ? inPlace(page, states, cities) : !candidate.guess));
    if (!proven) continue;
    home = page; host = new URL(page.url).hostname; refused = false;
    moved = site(host) !== site(candidate.host);
    break;
  }
  if (!home) return { contacts: [], site: host, reason: refused ? "refused" : "site" };
  const own = site(host), seen = new Set(), queue = new Map(), found = [];
  const add = (link) => {
    const address = link.url.replace(/^http:/, "https:"), score = worth(link);
    if (score && site(new URL(address).hostname) === own && !seen.has(address) && score > (queue.get(address) || 0)) queue.set(address, score);
  };
  const visit = (page) => {
    seen.add(page.url);
    page.links.forEach(add);
    if ((isRecordsPage(page) || (!forOthers(page) && asksHere(page))) && (!partOfHospital.test(pathWords(page.url)) || partOfHospital.test(hospital))) found.push(page);
  };
  visit(home);
  let mapped = false;
  for (let reads = 0; reads < 12 && found.length < 4; reads++) {
    const next = [...queue].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]))[0];
    // Nothing on the pages so far points at the records office, so look in the website's own list of pages.
    if (!mapped && (!next || next[1] < 8) && !found.length && reads >= Math.min(3, queue.size)) {
      mapped = true;
      for (const address of await siteMap("https://" + host + "/sitemap.xml", read, own)) add({ url: address, text: "" });
      continue;
    }
    if (!next || (found.length && next[1] < 8)) break;
    queue.delete(next[0]);
    seen.add(next[0]);
    const page = await open(next[0]);
    if (page.url && !found.some((other) => other.url === page.url)) visit(page);
  }
  // A hospital that was bought may send visitors to its parent company, whose pages cover other hospitals too.
  const all = found.filter((page) => !moved || belongs(page, true) || says(page.text, coreName(nameKey(hospital)))).flatMap((page) => contactsOn(page)).sort((a, b) => a.score - b.score);
  const contacts = mergeContacts(all).map(({ score, ...contact }) => {
    if (contact.method === "online form" || /providers/.test(contact.note || "")) return contact;
    // Two pages can give two numbers, such as one for scans. Offer both instead of choosing quietly.
    const options = [...new Map(all.filter((other) => other.method === contact.method && other.score > 0 && other.score > score - 4 && !/providers/.test(other.note || "")).reverse()
      .flatMap((other) => other.options || [{ to: other.to, quote: other.quote }]).map((option) => [option.to.toLowerCase(), option]).reverse()).values()].reverse().slice(0, 40);
    return options.length < 2 ? contact : { ...contact, options, note: "The website lists " + options.length + (contact.method === "fax" ? " fax numbers" : " email addresses") + ". Pick the one for your location." };
  });
  // One address beside a list of offices may belong to just one of them.
  if (contacts.some((contact) => contact.options?.length > 1)) for (const contact of contacts) if (contact.method !== "online form" && !(contact.options?.length > 1)) contact.note ||= "This website lists several offices. Open the page and check that this one covers your location.";
  return { contacts, site: host, // A website that uses both of the hospital's names is not a namesake.
    ...(states.length || website || (also.length && [hospital, ...also].every((name) => belongsTo(home, name, true))) ? {} : { anyState: true }), ...(found.length ? { page: contacts[0]?.page || found[0].url } : {}), ...(contacts.length ? {} : { reason: "none" }) };
}
async function siteMap(address, read, own) {
  const xml = /xml|text\/plain/, get = async (url) => { try { return [...(await read(url, xml)).html.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map(([, found]) => decode(found)); } catch { return []; } };
  let pages = await get(address);
  const maps = pages.filter((url) => /\.xml(\.gz)?($|\?)/i.test(url));
  if (maps.length) pages = (await Promise.all(maps.filter((url) => !/\.gz|post|news|blog|event|provider|doctor|physician|location|image|video|job/i.test(url)).slice(0, 6).map(get))).flat();
  return pages.filter((url) => { try { return records.test(pathWords(url)) && site(new URL(url).hostname) === own; } catch { return false; } }).sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, 8);
}
// Is this address still on the page?
export const sameOnPage = (contact, page) => contactsOn(page).some((now) => now.method === contact.method && [now, ...(now.options || [])].some(({ to }) => to === contact.to));
