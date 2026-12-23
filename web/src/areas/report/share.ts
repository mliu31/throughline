import type { Share, State } from "../../lib/types.ts";
import { questionsOf, type Words } from "./own.ts";

// What a shared link shows: the sheet as it was on screen when the link was made. Nothing else of the records goes with it.
export interface SharedLine { when: string; name: string; words?: string; by: string; went?: string }
// `next`: on the second page. A part that began on the first goes on there under the same title.
export interface SharedPart { title: string; rows: SharedLine[]; more: string; next?: boolean }
export interface SharedReport { title: string; name: string; prepared: string; doubt: string; doctor: string; why: string; short: string; questions: string[]; parts: SharedPart[] }
export const ownTitles = { why: "Why I’m Here", short: "In Short", questions: "My Questions" };
export const withWords = (report: Omit<SharedReport, "doctor" | "why" | "short" | "questions">, words: Words): SharedReport =>
  ({ ...report, doctor: words.doctor.trim(), why: words.why.trim(), short: words.short.trim(), questions: questionsOf(words) });
export const partsIn = (report: SharedReport): string[] => [...new Set([report.why && ownTitles.why, report.short && ownTitles.short, ...report.parts.map((part) => part.title), report.questions.length > 0 && ownTitles.questions].filter((title) => !!title) as string[])];
// The same report without the parts the patient unticked.
export const without = (report: SharedReport, left: Set<string>): SharedReport => ({ ...report, why: left.has(ownTitles.why) ? "" : report.why, short: left.has(ownTitles.short) ? "" : report.short, questions: left.has(ownTitles.questions) ? [] : report.questions,
  parts: report.parts.filter((part) => !left.has(part.title)) });

type Link = Share & { problem?: string };
// The links that still open: this problem's, and the ones whose problem is gone, which no other page would show.
export function linksFor(db: Pick<State, "shares">, problems: { id: string; title: string }[], id: string, now = Date.now()): { own: Link[]; gone: Link[] } {
  const open = (db.shares as Link[]).filter((s) => !s.revoked && Date.parse(s.expires) > now).sort((a, b) => b.created.localeCompare(a.created)), is = (s: Link, p: { id: string; title: string }) => s.problem === p.id || s.title.toLowerCase() === p.title.toLowerCase();
  const here = problems.find((p) => p.id === id);
  return { own: open.filter((s) => here && is(s, here)), gone: open.filter((s) => !problems.some((p) => is(s, p))) };
}
// Whether the page offers to share. A link that only opens on this computer reaches no doctor, so then there are only the links already made
// to look at and take back, if there are any.
export const shareWay = (onlyHere: boolean | undefined, { own, gone }: { own: Link[]; gone: Link[] }): "share" | "links" | "" => !onlyHere ? "share" : own.length + gone.length ? "links" : "";
