// The strip under the calendar: every year from the first day with something to this month, on one even scale, and the twelve months in view as a window on it.
import { monthName } from "./calendar.ts";

// `months` is how long the strip is, and `most` how many months back the window can go. A year is at `at` and `wide` across, both as parts of the whole.
// The first year says its number, and a few after it at even steps, never more than seven: none where it would touch "Today" at the right end, which also stands for this year. `ticks` are where the days with something are.
export interface Strip { months: number; most: number; years: { year: number; at: number; wide: number; label: boolean; mark: boolean }[]; ticks: number[] }
// The month `back` months before today's, as "2026-03".
export const monthOf = (today: string, back: number) => new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - back, 1)).toISOString().slice(0, 7);
// The last day of that month, or today for this one: the day the twelve months in view end on.
export const endOf = (today: string, back: number) => back ? new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - back, 0)).toISOString().slice(0, 10) : today;
const monthsTo = (first: number, key: string) => (+key.slice(0, 4) - first) * 12 + +key.slice(5, 7) - 1;

// `days` are the days with something on them. There is a strip only when one of them is before the last twelve months, so there is somewhere to go.
export function stripOf(days: string[], today: string, room: number): Strip | null {
  const sorted = [...days].sort(), first = sorted[0];
  if (!first || first.slice(0, 7) >= monthOf(today, 11)) return null;
  const year = +first.slice(0, 4), months = monthsTo(year, today) + 1, each = room / months * 12, count = +today.slice(0, 4) - year + 1, step = [1, 2, 3, 4, 5, 10, 20, 25, 50].find((n) => n * each >= 96 && Math.ceil(count / n) <= 7) ?? 100,
    // A faint mark where the other years begin: every one of them at an even step, or none.
    marks = [1, 2, 3, 4, 5, 10, 20, 25, 50].find((n) => step % n === 0 && n * each >= 34 + 8) ?? 0;
  return { months, most: months - 12,
    years: Array.from({ length: count }, (_, i) => { const wide = Math.min(12, months - i * 12) / months; return { year: year + i, at: i * 12 / months, wide, label: i % step === 0 && (i === 0 || i < count - 1 && i * 12 / months * room + 34 + 28 <= room - 42), mark: marks > 0 && i % marks === 0 }; }),
    ticks: sorted.map((day) => (monthsTo(year, day) + (+day.slice(8, 10) - 1) / 31) / months) };
}
const within = (strip: Strip, back: number) => Math.max(0, Math.min(strip.most, Math.round(back)));
// Where the window is when it has gone `back` months, as parts of the whole.
export const windowOf = (strip: Strip, back: number) => ({ at: (strip.months - 12 - back) / strip.months, wide: 12 / strip.months });
// How far back the window is when it starts with the month at `part` of the strip: a press is where the twelve months begin.
export const backAt = (strip: Strip, part: number) => within(strip, strip.months - 12 - Math.floor(part * strip.months));
// How far back the window is when it shows that year, January to December. This year's ends today, so it is the newest twelve months.
// The month at `part` of the strip, as "2019-04".
export const monthAt = (strip: Strip, part: number) => { const n = Math.max(0, Math.min(strip.months - 1, Math.floor(part * strip.months))); return strip.years[0]!.year + Math.floor(n / 12) + "-" + String(n % 12 + 1).padStart(2, "0"); };
export const backOfYear = (strip: Strip, today: string, year: number) => within(strip, (+today.slice(0, 4) - year) * 12 + +today.slice(5, 7) - 12);
// How far back it is after being dragged `part` of the strip from `from`: to the left is earlier.
export const backBy = (strip: Strip, from: number, part: number) => within(strip, from - part * strip.months);
// "Mar 2025 to Feb 2026". Twelve months from January to December are a year, and its number says it all: "2025".
export const rangeOf = (today: string, back: number) => { const first = monthOf(today, back + 11), last = monthOf(today, back); return first.slice(0, 4) === last.slice(0, 4) ? last.slice(0, 4) : monthName(first, "short") + " " + first.slice(0, 4) + " to " + monthName(last, "short") + " " + last.slice(0, 4); };

// Where the days' lines are drawn, in pixels from the left: `wide` each, and lines that touch or overlap are one block, so a busy stretch has one pair of round ends.
export function blocksOf(lefts: number[], wide = 2): { at: number; wide: number }[] {
  const all: { at: number; wide: number }[] = [];
  for (const at of [...lefts].sort((a, b) => a - b)) { const last = all.at(-1); if (last && at <= last.at + last.wide) last.wide = Math.max(last.wide, at + wide - last.at); else all.push({ at, wide }); }
  return all;
}
