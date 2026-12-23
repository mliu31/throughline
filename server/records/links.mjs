// A record's source is where it was done. It can show under another hospital instead, its parent: an imaging center takes
// the pictures, and the clinic that ordered them keeps the card. The patient moves one scan, and the ordering doctor
// brings the rest.
import { roles } from "../../shared/history.js";

const letters = /^(md|do|np|pa|pac|rn|dnp|aprn|fnp|phd|mbbs|dpm|dc|pt|od|facs|jr|sr|ii|iii|iv|dr|prof)$/;
// "Marcus Daniel Biggers", "Biggers, Marcus" and "Marcus Biggers, MD" are one person.
export function doctorKey(name) {
  if (!name || roles.test(name.trim())) return "";
  const parts = name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f.'’]/g, "").split(",")
    .map((part) => part.split(/[^a-z-]+/).filter((word) => word && !letters.test(word))).filter((part) => part.length);
  const words = parts.length > 1 ? [...parts[1], ...parts[0]] : parts[0] || [];
  return words.length > 1 && words[0].length > 1 ? words[0] + " " + words.at(-1) : "";
}
export function orderedBy(n, nodes) {
  if (n.imaging) return n.imaging.orderedBy || "";
  const orders = [n.raw, ...(n.raw?.basedOn || []).map(({ reference }) => nodes.get(n.id.split("/")[0] + "/" + String(reference).split("/").slice(-2).join("/"))?.raw)];
  return orders.find((raw) => doctorKey(raw?.requester?.display))?.requester.display || "";
}
// What the patient chose comes first, then what they chose for the doctor, then the one hospital whose visits name the doctor.
export function links(db) {
  const nodes = new Map(db.nodes.map((n) => [n.id, n])), seenAt = new Map(), found = new Map();
  for (const n of db.nodes) if (n.raw?.resourceType === "Encounter") for (const { individual } of n.raw.participant || []) {
    const key = doctorKey(individual?.display);
    if (key) seenAt.set(key, (seenAt.get(key) || new Set()).add(n.source));
  }
  for (const n of db.nodes) {
    if (!n.source || n.source === "journal") continue;
    const doctor = orderedBy(n, nodes), key = doctorKey(doctor), places = seenAt.get(key);
    // Only a place with no portal of its own follows the doctor. What a portal sent stays there unless the patient moves it.
    const own = db.sources[n.source]?.manual;
    const pick = [db.recordLinks?.[n.id], own && key ? db.doctorLinks?.[key] : undefined, own && places?.size === 1 ? [...places][0] : undefined].find((choice) => choice !== undefined);
    const parent = pick && pick !== n.source && Object.hasOwn(db.sources, pick) ? pick : "";
    if (doctor || parent) found.set(n.id, { ...(doctor ? { orderedBy: doctor } : {}), ...(parent ? { parent } : {}) });
  }
  return found;
}
// No hospital is a choice too. It stops the doctor from bringing the link back.
export function linkRecord(db, n, source, everyOrder) {
  const key = doctorKey(orderedBy(n, new Map(db.nodes.map((item) => [item.id, item]))));
  if (everyOrder && key && db.sources[n.source]?.manual) {
    (db.doctorLinks ||= {})[key] = source;
    if (db.recordLinks) delete db.recordLinks[n.id];
  } else (db.recordLinks ||= {})[n.id] = source;
}
export const linkedSources = (db) => new Set([...Object.values(db.recordLinks || {}), ...Object.values(db.doctorLinks || {})]);
export function moveLinks(db, from, to) {
  for (const list of [db.recordLinks || {}, db.doctorLinks || {}]) for (const [key, source] of Object.entries(list)) {
    if (source !== from) continue;
    if (to) list[key] = to; else delete list[key];
  }
}
