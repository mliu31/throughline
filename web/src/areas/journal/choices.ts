import { onlyVisitKind, personName, titleCase } from "../../../../shared/words.js";
import { fmt, line, problemNames } from "../../lib/text.ts";
import type { RecordNode } from "../../lib/types.ts";

interface Choice { id: string; title: string }
const newestFirst = (a: RecordNode, b: RecordNode) => (b.date || "").localeCompare(a.date || "");
const capital = (text: string) => text.replace(/^[a-z]/, (letter) => letter.toUpperCase());

// Problems to link an entry to. The same name in several records is one choice.
export const problemChoices = (nodes: RecordNode[]): Choice[] => [{ id: "", title: "No problem linked" },
  ...problemNames(nodes.filter((n) => ["problem", "condition"].includes(n.kind))).map(([n]) => ({ id: n!.id, title: capital(n!.title) }))];

// Visits to link a note to, newest first, each said with its date so two of the same name are told apart.
// When a visit's name is only its kind ("Outpatient") and it has a reason, the reason is its name.
export function visitChoices(nodes: RecordNode[]): Choice[] {
  const visits = nodes.filter((n) => n.kind === "visit").sort(newestFirst);
  const fact = (n: RecordNode, name: string) => n.facts?.find(([label]) => label === name)?.[1]?.[0], reason = (n: RecordNode) => fact(n, "Why") || n.reasons?.[0];
  const byReason = (n: RecordNode) => onlyVisitKind(n.title) ? reason(n) : undefined;
  const named = (n: RecordNode) => line(n.date && fmt(n.date.slice(0, 10), true), byReason(n) || titleCase(n.title));
  const why = (n: RecordNode) => line(fact(n, "Status"), !byReason(n) && reason(n), n.specialty, (n.clinicians || []).map((name) => String(personName(name) ?? "")).find(Boolean));
  const times = new Map<string, number>(), seen = new Set<string>();
  for (const n of visits) times.set(named(n), (times.get(named(n)) || 0) + 1);
  // A visit entered in error or canceled is not one to link to. Visits alike in every detail shown are one choice.
  return visits.filter((n) => !/entered in error|cancell?ed/i.test(fact(n, "Status") || ""))
    .map((n) => ({ id: n.id, title: capital(line(named(n), times.get(named(n))! > 1 && why(n))) }))
    .filter(({ title }) => !seen.has(title) && !!seen.add(title));
}
