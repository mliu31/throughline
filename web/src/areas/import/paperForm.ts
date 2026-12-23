import { fmt, line, today } from "../../lib/text.ts";
import { placeName } from "../../../../shared/words.js";
import type { RecordNode, State } from "../../lib/types.ts";
import { matchPlace, personOf, sameVisits, type Place } from "./matching.ts";

// The visit form's rules: what a paper record fills in, what it says about each box, and what is sent.
export type Field = "title" | "date" | "mode" | "clinician" | "specialty" | "complaint" | "diagnosis" | "treatment";
// Something the page said, and where on it (left, top, right, bottom, each from 0 to 1).
export interface Choice { value: string; page?: number; box?: [number, number, number, number]; unsure?: boolean; guess?: boolean }
export interface PageWords {
  where?: Choice[]; who?: Choice[]; date?: Choice[]; specialty?: Choice[]; mode?: Choice[]; complaint?: Choice[]; diagnosis?: Choice[]; treatment?: Choice[];
  pages?: number; read?: number; problem?: string; message?: string; otherPerson?: boolean; saved?: { title: string; date: string; importedAt: string } | null;
}
// "check" and "unsure" wait for the patient. Anything they typed or said is right no longer does.
export type Mark = "check" | "unsure" | "typed" | "ok";
export type VisitValues = Record<Field | "text", string> & { problem?: string };
export interface Draft { values: VisitValues; marks: Partial<Record<Field, Mark>> }
export type Found = Partial<Record<Field, Choice[]>>;

// What the page reader calls each box.
const readings = { title: "where", clinician: "who", date: "date", specialty: "specialty", mode: "mode", complaint: "complaint", diagnosis: "diagnosis", treatment: "treatment" } as const satisfies Record<Field, keyof PageWords>;
const nouns: Record<Field, string> = { date: "dates", clinician: "clinicians", title: "places", specialty: "specialties", mode: "ways", complaint: "reasons", diagnosis: "diagnoses", treatment: "plans" };

export const blank = (date: string, problem?: string): Draft => ({ marks: {},
  values: { title: "", date, mode: "", clinician: "", specialty: "", complaint: "", diagnosis: "", treatment: "", text: "", ...(problem !== undefined && { problem }) } });

// A visit made for a record: its day, when the record has one ("2018" is not a day), and where it came from.
export function beginning(record: RecordNode | undefined, from: Pick<State, "sources">, problem?: string): Draft {
  const day = record && !record.when && /^\d{4}-\d{2}-\d{2}/.exec(record.date || "")?.[0] || "", draft = blank(day, problem), place = record && from.sources[record.source]?.name;
  return place ? { ...draft, values: { ...draft.values, title: placeName(place) } } : draft;
}

// A whole day written in a file's name, such as "2025.03.04 scan" or "scan 03-04-2025". Only when the name holds one day,
// it is a real one and it is not still to come.
export function dateInName(name: string, now: string): string {
  const days = new Set<string>(), keep = (year: string, month: string, day: string) => {
    const iso = year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0"), real = new Date(iso + "T00:00:00Z");
    if (!Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === iso && iso <= now) days.add(iso);
  };
  for (const [, year, , month, day] of name.matchAll(/(?<!\d)((?:19|20)\d{2})([.\-_ ]?)(\d{2})\2(\d{2})(?!\d)/g)) keep(year!, month!, day!);
  for (const [, month, day, year] of name.matchAll(/(?<!\d)(\d{1,2})[.\-_](\d{1,2})[.\-_]((?:19|20)\d{2})(?!\d)/g)) keep(year!, month!, day!);
  return days.size === 1 ? [...days][0]! : "";
}
// What the page says, box by box. A file that could not be read says nothing, but its name may still give the day.
export function foundOn(answer: PageWords, places: Place[], name = "", now = today()): Found {
  const found: Found = {}, named = dateInName(name, now);
  if (answer.problem) return named ? { date: [{ value: named }] } : found;
  for (const [field, from] of Object.entries(readings) as [Field, (typeof readings)[Field]][]) if (answer[from]?.length) found[field] = answer[from];
  if (found.title) {
    // The place on the page becomes the place the patient already has, spelled their way.
    const seen = new Set<string>(), isKnown = (choice: Choice) => places.some(({ name }) => name === choice.value);
    const where = found.title.map((choice) => ({ ...choice, value: matchPlace(choice.value, places) || choice.value })).filter(({ value }) => !seen.has(value) && seen.add(value));
    // A place the patient already has beats words that only look like a place, so the others are not offered.
    found.title = where.some(isKnown) ? where.filter(isKnown) : where;
  }
  if (!found.date && named) found.date = [{ value: named }];
  return found;
}
// Files that cannot be read, brought in together, are most often from one visit: four scans of one mouth. Each starts with
// the place, day and people of the one before it, and the patient can still change them. One whose name gives another day
// is from another visit, and starts empty.
export function carried(from: Draft, start: Draft): Draft {
  if (start.values.date && from.values.date && start.values.date !== from.values.date) return start;
  const values = { ...start.values };
  for (const field of ["title", "date", "mode", "clinician", "specialty"] as const) values[field] ||= from.values[field];
  if (values.problem !== undefined) values.problem ||= from.values.problem ?? "";
  return { values, marks: start.marks };
}
// The first answer goes in the box. The form asks about it, and offers the others when the page had several.
export function filled(found: Found, problem?: string): Draft {
  const draft = blank("", problem);
  for (const [field, choices] of Object.entries(found) as [Field, Choice[]][]) {
    draft.values[field] = choices[0]!.value;
    draft.marks[field] = choices[0]!.unsure ? "unsure" : "check";
  }
  return draft;
}
// What the form says above itself when the page did not give everything.
// `unshown` is a page that could not be drawn beside the form either, so there is nothing to type from.
export function notes(answer: PageWords, found: Found, unshown = false): string {
  const type = unshown ? "You can still type in the details yourself." : "Type the details from the page.", file = unshown ? "This file could not be opened." : "This file could not be read.";
  const problem = answer.problem && ({ wordless: "No words could be made out. A sharper, brighter picture may work. " + (unshown ? type : "You can still type the details from the page."),
    locked: "This PDF is locked with a password, so it could not be " + (unshown ? "opened. " : "read. ") + type,
    // A kind the app has no reader for. Nothing went wrong, so nothing is said to have.
    kept: "This file is kept as it is. Add the details below." }[answer.problem] ||
    [file, answer.message !== file && answer.message, type].filter(Boolean).join(" "));
  return [problem, !problem && !Object.keys(found).length && "Nothing on the page was labelled clearly enough to fill in. " + type,
    (answer.read ?? 0) < (answer.pages ?? 0) && "Only the first " + answer.read + " of " + answer.pages + " pages were read."].filter(Boolean).join(" ");
}
// Where a box's answer came from on the page: the one it holds now, else the first.
export const sourceOf = (choices: Choice[] | undefined, value: string) => choices?.find((choice) => choice.value === value) || choices?.[0];
// What is said under a box still to be checked: a note when the reader was unsure, and the other answers when there were several.
export function asking(field: Field, { values, marks }: Draft, found: Found): { unsure: string; question: string; choices: Choice[] } | null {
  const choices = found[field] || [], picked = choices.find((choice) => choice.value === values[field]);
  if (!choices.length || marks[field] === "typed" || marks[field] === "ok") return null;
  return {
    unsure: !picked?.unsure ? "" : picked.guess ? (field === "title" ? "A guess from the top of the page" : "A best guess from the note") : "Hard to read",
    question: choices.length > 1 ? "The page has " + (choices.length > 4 ? "several" : choices.length) + " " + nouns[field] + ". Which one?" : "",
    choices: choices.length > 1 ? choices : [],
  };
}
// What a change does to a box's mark. A box the page never filled in has none, and never gets one.
export const changed = (draft: Draft, field: Field | "text" | "problem", value: string, mark: Mark = "typed"): Draft => ({
  values: { ...draft.values, [field]: value },
  marks: field in draft.marks ? { ...draft.marks, [field]: mark } : draft.marks,
});
export const missing = ({ values }: Draft): "title" | "date" | undefined => !values.title.trim() ? "title" : !values.date ? "date" : undefined;

// A soft note when this may already be saved. Each line names the check that matched. It never stops the save.
export function duplicates(db: Pick<State, "nodes" | "sources">, { title, date, clinician }: VisitValues, saved?: PageWords["saved"]): string {
  if (saved) return "Same file: imported " + (saved.importedAt ? fmt(saved.importedAt.slice(0, 10), true) + ", " : "") + "as " + saved.title + " on " + fmt(saved.date, true) + ".";
  // The same visit saved twice reads as one line that says so.
  const counted = new Map<string, number>();
  for (const { visit, why } of sameVisits(db, { date: date.trim(), place: title.trim(), clinician: clinician.trim() })) {
    const said = (why.length > 1 ? "Same day, place and clinician" : "Same day and " + why[0]) + ": " +
      line(visit.department && visit.department !== visit.title ? visit.title + " at " + visit.department : visit.title, fmt(visit.date, true), visit.clinicians?.find((name) => personOf(name).length >= 2)) +
      ", " + (visit.source === "journal" ? "added by you" : "from " + (db.sources[visit.source]?.name || "a connected portal"));
    counted.set(said, (counted.get(said) || 0) + 1);
  }
  return [...counted].slice(0, 3).map(([said, times]) => said + (times > 1 ? " (saved " + times + " times)." : ".")).join(" ");
}

// What is said once the papers are saved. One from a sitting the patient already has a visit for went under that visit.
// `papers` is false when any of them is a kind kept as it is, which is a file and no paper.
export function savedNote(visits: number, under: number, papers = true) {
  const what = papers ? "paper record" : "file", made = !visits ? "" : visits === 1 ? "Visit added, with its " + what + "." : visits + " visits added, with their " + what + "s.";
  const put = !under ? "" : under === 1 ? "Record added to the visit you already had that day." : under + " records added to visits you already had.";
  return [made, put].filter(Boolean).join(" ");
}

// Several paper records brought in together. Continue moves on to the next one not checked yet, and nothing is saved until Save All.
export interface Step { done?: boolean; saved?: boolean }
export const unsaved = (steps: Step[]) => steps.flatMap(({ saved }, i) => saved ? [] : [i]);
export function submitLabel(steps: Step[], at: number) {
  const open = unsaved(steps);
  if (open.length < 2) return "Save Visit";
  return open.every((i) => i === at || steps[i]!.done) ? "Save All " + open.length : "Continue";
}
// The next record still to check, after this one and then from the start.
export const nextToCheck = (steps: Step[], at: number) => { const open = unsaved(steps); return [...open.filter((i) => i > at), ...open.filter((i) => i < at)].find((i) => !steps[i]!.done); };
export const beside = (steps: Step[], at: number, way: -1 | 1) => { const open = unsaved(steps); return open[open.indexOf(at) + way]; };
// A record left without where and when is not ready, even if it was before.
export const leaving = (steps: Step[], at: number, { values }: Draft) => steps.map((step, i) => i === at && !(values.title.trim() && values.date) ? { ...step, done: false } : step);
