// What the patient's own records say their name and birth date are. A hospital turns down a request that does not match
// its files, so a letter is checked against them. Everything here is read on this computer, by fixed rules.
import { readDate, readName } from "./paper-details.mjs";
import { nameWords, sameNamed } from "../../shared/words.js";

// Printed records say it once at the top: "Name: Pat Q Sample | DOB: 1/2/1990".
export function whoseText(text, today) {
  const names = text.split(/\n|\||\t| {2,}/).map((part) => part.trim().match(/^(?:patient(?:'s)? (?:legal )?name|legal name|patient|name)\s*:\s*(.+)$/i)?.[1]).filter(Boolean)
    .map((value) => value.replace(/\b(dob|date of birth|birth ?date|age|mrn|mr#|sex|gender)\b.*$/i, "").trim())
    .map((value) => value.replace(/^([^,]+),\s*(.+)$/, "$2 $1")).map((value) => readName(/[a-z]/.test(value) ? value : proper(value))).filter((name) => nameWords(name).length > 1);
  const births = [...text.matchAll(/\b(?:date of birth|dob|birth ?date|d\.o\.b\.)\s*[:#]?\s*(?=([^\n|]{6,24}))/gi)].map(([, value]) => readDate(value, today)).filter(Boolean);
  return { name: names[0] || "", birthDate: new Set(births).size === 1 ? births[0] : "" };
}
const proper = (name) => /[a-z]/.test(name) ? name : name.toLowerCase().replace(/(^|[\s'’-])\p{L}/gu, (letter) => letter.toUpperCase());

// One hospital's typing mistake, or a relative's paper, must not outvote the rest. Each hospital has one say, and a tie says nothing.
// seen: [{ hospital, name, birthDate }], one for each record.
export function onRecord(seen) {
  const winner = (groups) => {
    const [first, second] = [...groups].sort((a, b) => b.hospitals.size - a.hospitals.size);
    return first && first.hospitals.size > (second?.hospitals.size || 0) ? first : undefined;
  };
  const grouped = (field, alike) => seen.filter((item) => item[field]).reduce((groups, item) => {
    const group = groups.find((other) => alike(other.values[0], item[field])) || (groups.push({ values: [], hospitals: new Set() }), groups.at(-1));
    group.values.push(item[field]);
    group.hospitals.add(item.hospital);
    return groups;
  }, []);
  const birth = winner(grouped("birthDate", (a, b) => a === b))?.values[0] || "";
  // A name on a record with another birth date belongs to someone else.
  const names = winner(grouped("name", (a, b) => sameNamed(a, b) || sameNamed(b, a)).filter((group) => seen.some((item) => group.values.includes(item.name) && (!item.birthDate || !birth || item.birthDate === birth))))?.values || [];
  // The fullest way any of them writes it.
  return { name: proper(names.sort((a, b) => nameWords(b).length - nameWords(a).length)[0] || ""), birthDate: birth };
}
