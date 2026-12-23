// The picture above the list: a row for each problem, a dot for each entry the list shows. Only numbers and words here; Picture.tsx draws it.
import { dateRange } from "../../../../shared/history.js";
import { titleCase } from "../../../../shared/words.js";
import { looksInOrder, type About, type Look } from "./about.ts";

// `when` is its day in words, only as exact as it is known.
export interface Mark { id: string; day: string; when: string; title: string }
// `maybe` is one only suggested for the problem. It is drawn faint until the patient answers.
export interface Dot { id: string; x: number; title: string; when: string; maybe?: boolean; label?: { x: number; above: boolean; words: string } }
// `look` is the problem's own, as on the map. The row for what has no tag has none.
export interface Row { id: string; title: string; look: Look | ""; dots: Dot[]; bar: { from: number; to: number } | null }
// Months that run over two years say the year where each starts (`under`).
export interface Column { name: string; under: string; x: number; width: number; year: string }
export interface Plan { months: boolean; width: number; columns: Column[]; rows: Row[] }
export const dotSize = { years: 5.5, months: 7 };

const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// A day as months since year 0. One known only by its year is at the start of it, where the list has it.
export function monthsIn(day: string): number {
  const [year = 0, month, date] = day.split("-").map(Number);
  return year * 12 + (month ? month - 1 + ((date || 16) - 0.5) / 31 : 0);
}
const yearOf = (day: string) => Number(day.slice(0, 4));
export const isDated = ({ day }: { day: string }) => /^\d{4}/.test(day);
export const yearsOf = (marks: Mark[]) => [...new Set(marks.filter(isDated).map(({ day }) => day.slice(0, 4)))].sort();

// The columns across: the months of one year, or of any stretch up to thirteen months, else years.
function axisOf(dates: { dates: string; from: string; to: string }, today: string, every: Mark[]): { months: boolean; start: number; count: number } {
  const range: string[] | null = dateRange(dates, today), years = yearsOf(every).map(Number), year = Number(today.slice(0, 4));
  const start = range?.[0] || String(years[0] ?? year), end = range?.[1] || String(Math.max(years.at(-1) ?? year, yearOf(start)));
  if (range?.[0] && range[1]) {
    const first = Math.floor(monthsIn(start)), count = Math.floor(monthsIn(end)) - first + 1;
    if (count <= 13) return { months: true, start: first, count };
  }
  return { months: false, start: yearOf(start) * 12, count: yearOf(end) - yearOf(start) + 1 };
}

// Dots that would cover each other move apart, and never out of their own year or month. `xs` are in order.
function apart(xs: number[], low: number, high: number, want: number): number[] {
  const gap = Math.min(want, (high - low) / Math.max(1, xs.length - 1)), out: number[] = [];
  let edge = low;
  for (const x of xs) { out.push(Math.max(x, edge)); edge = out.at(-1)! + gap; }
  edge = high;
  for (let i = out.length - 1; i >= 0; i--) { out[i] = Math.min(out[i]!, edge); edge = out[i]! - gap; }
  return out;
}

const longest = 24, letter = 6.4;
// Each name sits whole under its dot, or over it when the one before is in the way. One that is too long or has no room is left to the
// dot's own title.
function named(dots: Dot[], width: number): Dot[] {
  const ends = [-99, -99];
  return dots.map((dot) => {
    const half = dot.title.length * letter / 2, x = Math.max(half, Math.min(width - half, dot.x)), side = dot.title.length > longest ? -1 : ends.findIndex((end) => end + 10 <= x - half);
    if (side < 0) return dot;
    ends[side] = x + half;
    return { ...dot, label: { x, above: side === 1, words: dot.title } };
  });
}

// `shown` is what the list shows. `ever` is the same with every date, which says where a problem's bar runs on past the edge. `all` is
// everything, so the years stay put when another filter changes.
export function planPicture({ shown, ever, all, about, problem, dates, today, room }:
  { shown: Mark[]; ever: Mark[]; all: Mark[]; about: About; problem: string; dates: { dates: string; from: string; to: string }; today: string; room: number }): Plan {
  const { months, start, count } = axisOf(dates, today, all), unit = months ? 1 : 12, each = Math.max(months ? 48 : 44, Math.floor(room / count)), width = Math.max(each * count, room), wide = width / count, size = months ? dotSize.months : dotSize.years;
  const columns = Array.from({ length: count }, (_, i): Column => { const at = start + i * unit, year = String(Math.floor(at / 12)); return { name: months ? monthNames[at % 12]! : year, under: !months || i && at % 12 || /^\d{4}$/.test(dates.dates) ? "" : year, x: i * wide, width: wide, year }; });
  const column = (day: string) => Math.max(0, Math.min(count - 0.001, (monthsIn(day) - start) / unit)), inOrder = (marks: Mark[]) => marks.filter(isDated).sort((a, b) => monthsIn(a.day) - monthsIn(b.day));
  const on = (marks: Mark[], id: string) => marks.filter((mark) => id ? about.on.get(mark.id)?.has(id) : !about.on.get(mark.id)?.size);
  const rowOf = (id: string, title: string, look: Row["look"]): Row | null => {
    const own = inOrder(on(shown, id));
    if (!own.length) return null;
    const xs: number[] = [];
    for (let at = 0; at < own.length;) {
      const here = Math.floor(column(own[at]!.day)), same = own.slice(at).filter((mark) => Math.floor(column(mark.day)) === here);
      xs.push(...apart(same.map((mark) => column(mark.day) * wide), here * wide + size + 1, (here + 1) * wide - size - 1, size * 2));
      at += same.length;
    }
    const dots = own.map((mark, i): Dot => ({ id: mark.id, title: mark.title, when: mark.when, x: xs[i]!, ...(about.maybe.get(mark.id)?.has(id) && { maybe: true }) }));
    const every = id ? inOrder(on(ever, id)) : [], first = every[0], last = every.at(-1);
    const from = first && monthsIn(first.day) < start ? 0 : xs[0]!, to = last && monthsIn(last.day) >= start + count * unit ? width : xs.at(-1)!;
    return { id, title, look, dots: months ? named(dots, width) : dots, bar: to > from && every.length > 1 ? { from, to } : null };
  };
  const rows = about.problems.filter(({ id }) => !problem || id === problem).map(({ id, title, look }) => rowOf(id, titleCase(title), look)).filter((row) => row !== null);
  rows.sort((a, b) => looksInOrder.indexOf(a.look as Look) - looksInOrder.indexOf(b.look as Look) || b.dots.length - a.dots.length || a.title.localeCompare(b.title));
  const none = problem ? null : rowOf("", "Not Tagged Yet", "");
  return { months, width, columns, rows: none ? [...rows, none] : rows };
}

// About eight problems, then the rest behind one button. A button that would open one or two rows is not worth pressing.
export const mostRows = 8;
export function foldRows(rows: Row[], open: boolean): { rows: Row[]; problems: number; folds: boolean } {
  const problems = rows.filter(({ id }) => id), folds = problems.length > mostRows + 2;
  return { rows: folds && !open ? [...problems.slice(0, mostRows), ...rows.filter(({ id }) => !id)] : rows, problems: problems.length, folds };
}
