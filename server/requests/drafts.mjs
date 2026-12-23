// Drafts an agent prepares. They wait apart from the records, so the agent never writes the patient's records,
// and nothing in this file can send. The patient reviews, signs and sends each one in the app.
import { createHash } from "node:crypto";

export const draftMethods = ["email", "fax", "online form"];
export const emailAddress = /^[^\s@<>(),;:"\\[\]]+@[^\s@<>(),;:"\\[\]]+\.[^\s@<>(),;:"\\[\]]+$/;
const line = (value, max) => String(value || "").replace(/\p{C}/gu, " ").replace(/\s+/g, " ").trim().slice(0, max);
export const sameHospital = (a, b) => line(a, 120).toLowerCase() === line(b, 120).toLowerCase();
const idFor = (hospital) => createHash("sha256").update(hospital.toLowerCase()).digest("hex").slice(0, 24);
export const site = (host) => host.toLowerCase().split(".").slice(-2).join(".");

function webPage(value, what) {
  let url;
  try { url = new URL(String(value || "")); } catch { /* Reported below. */ }
  if (url?.protocol !== "https:" || url.username || url.password || !url.hostname.includes(".") || url.href.length > 500) throw Error("Give the full https address of " + what + ".");
  return url;
}
export function checkContact(b) {
  if (!b.method && !b.to && !b.page) return;
  if (!draftMethods.includes(b.method)) throw Error("method must be one of: " + draftMethods.join(", ") + ".");
  const page = webPage(b.page, "the page on the hospital’s website where you found this");
  let to = line(b.to, 500), host = "";
  if (b.method === "email") {
    if (!emailAddress.test(to) || to.length > 160) throw Error("to must be one email address.");
    host = to.split("@")[1];
  } else if (b.method === "fax") {
    const digits = to.replace(/\D/g, "").length;
    if (!/^\+?[\d() .-]{10,25}$/.test(to) || digits < 10 || digits > 15) throw Error("to must be one fax number with its area code.");
  } else {
    const form = webPage(to, "the hospital’s form");
    to = form.href;
    host = form.hostname;
  }
  // A different site can be fine, because many hospitals hire a records company. The patient is told to check.
  const options = (Array.isArray(b.options) ? b.options : []).slice(0, 40).map((option) => ({ to: line(option?.to, 160), quote: line(option?.quote, 240), ...(option?.here ? { here: true } : {}) }))
    .filter((option) => b.method === "email" ? emailAddress.test(option.to) : /^\(\d{3}\) \d{3}-\d{4}$/.test(option.to));
  return { method: b.method, to, page: page.href, quote: line(b.quote, 240), ...(line(b.note, 120) ? { note: line(b.note, 120) } : {}), ...(host && site(host) !== site(page.hostname) ? { otherSite: true } : {}), ...(options.length > 1 ? { options } : {}) };
}
// One address for each method. A later one replaces an earlier one.
export const mergeContacts = (...lists) => {
  const all = lists.flat().filter(Boolean);
  return draftMethods.flatMap((method) => all.findLast((contact) => contact.method === method) || []);
};
export function checkDraft(b) {
  const hospital = line(b.hospital, 120), contacts = mergeContacts((Array.isArray(b.contacts) ? b.contacts : [b]).slice(0, 10).map(checkContact));
  if (!hospital) throw Error("Name the hospital.");
  const wants = { scans: b.scans !== false, chart: b.chart !== false };
  if (!wants.scans && !wants.chart) throw Error("Ask for scans, the chart, or both.");
  return { hospital, wants, contacts };
}

const isId = (id) => /^[0-9a-f]{24}$/.test(id || "");
export function listDrafts(files) {
  const names = files.list("draft/").map(({ name }) => name.slice(6)).filter((name) => name.endsWith(".json") && isId(name.slice(0, -5)));
  return names.flatMap((name) => {
    try {
      const { created, ...b } = JSON.parse(files.read("draft/" + name).toString("utf8"));
      // Checked again here, because any program on this computer could have written the file.
      const draft = checkDraft({ ...b, ...b.wants, contacts: b.contacts || [] });
      return idFor(draft.hospital) === name.slice(0, -5) ? [{ id: name.slice(0, -5), created: line(created, 10), ...draft }] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => a.hospital.localeCompare(b.hospital));
}
export function writeDraft(files, b, day) {
  const id = idFor(line(b.hospital, 120)), name = "draft/" + id + ".json", earlier = listDrafts(files).find((draft) => draft.id === id);
  // Another method for the same hospital joins the draft, so the patient can choose between them.
  const draft = checkDraft({ ...earlier?.wants, ...Object.fromEntries(Object.entries(b).filter(([, value]) => value !== undefined)) });
  draft.contacts = mergeContacts(earlier?.contacts, draft.contacts);
  if (!files.has(name) && listDrafts(files).length >= 30) throw Error("There are already 30 drafts waiting. The patient needs to review some first.");
  files.write(name, Buffer.from(JSON.stringify({ created: day, ...draft })));
  return { id, ...draft };
}
// The only files an agent's tools can write: one draft at a time, which writeDraft checks before it is written. Any other name is refused.
export function draftsOnly(files) {
  const mine = (name) => {
    if (!/^draft\/[0-9a-f]{24}\.json$/.test(name)) throw Error("Only drafts can be written here.");
    return name;
  };
  return { list: () => files.list("draft/"), read: (name) => files.read(mine(name)), has: (name) => files.has(mine(name)), write: (name, data) => files.write(mine(name), data) };
}
export function removeDraft(files, id) {
  if (!isId(id)) throw Error("Draft not found.");
  files.remove("draft/" + id + ".json");
}

// Imaging reports that have no pictures here yet.
export function reportsWithoutScans(db, source) {
  const covered = new Set(db.edges.filter((e) => e.label === "images for").map((e) => e.to));
  return db.nodes.filter((n) => n.source === source && n.raw?.resourceType === "DiagnosticReport" && !covered.has(n.id) &&
    [n.raw.category].flat().flatMap((group) => (group?.coding || []).flatMap((c) => [c.code, c.display])).some((value) => /^(rad|radiology|imaging|echo|echocardiography)$/i.test(value)))
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}
