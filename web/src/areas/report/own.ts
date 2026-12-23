import type { State } from "../../lib/types.ts";

// What the patient writes on a report, kept for each problem.
export interface Words { doctor: string; why: string; short: string; questions: string }
export type Word = keyof Words;
export const longest: Record<Word, number> = { doctor: 120, why: 600, short: 1200, questions: 1200 };
export type Saved = Pick<State, "nodes" | "briefs"> & { reportWords?: Record<string, Partial<Words>> };

// A report nobody has written on yet starts from what the patient already said: an older visit brief, or their own account of the problem.
export function startWords(saved: Saved, id: string): Words {
  const brief = saved.briefs?.[id], n = saved.nodes.find((x) => x.id === id && x.kind === "problem"), same = (a: string | undefined, b: string | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
  const why = brief?.[0]?.text ?? "", account = n && !same(n.text, n.title) && n.text.length <= longest.short ? n.text : "";
  return { doctor: "", why: same(why, n?.text) || same(why, n?.title) ? "" : why, short: account, questions: (brief?.[3]?.text ?? "").replace(/^What might explain this problem, and what should we do next\?$/, ""), ...saved.reportWords?.[id] };
}
// Whose report it is. A workspace nobody has named yet takes the name its own records have.
export function personOf(db: Pick<State, "patient" | "birthDate" | "onRecord" | "contactDetails">): { name: string; born: string } {
  return { name: (db.patient === "My workspace" ? "" : db.patient) || db.onRecord?.name || db.contactDetails?.name || "", born: db.birthDate || db.onRecord?.birthDate || db.contactDetails?.birthDate || "" };
}
export const questionsOf = (words: Pick<Words, "questions">): string[] => words.questions.split("\n").map((one) => one.trim()).filter(Boolean);
export function ageOn(born: string | undefined, today: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(born ?? "")) return "";
  const years = +today.slice(0, 4) - +born!.slice(0, 4) - (today.slice(5, 10) < born!.slice(5, 10) ? 1 : 0);
  return years >= 0 && years < 130 ? String(years) : "";
}
