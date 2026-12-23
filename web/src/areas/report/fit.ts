import type { Part, Row } from "./sheet.ts";

// What goes on the printed pages, from how tall each piece really is: the top of the sheet with the patient's own words, each part's title and
// rows, the line that says what was left out, the patient's questions, and the top of a second page.
export interface Tall { top: number; heads: Record<string, number>; rows: Record<string, number>; more: number; questions: number; next: number }
export interface Fitted { kept: Record<string, string[]>; whole: boolean; over: boolean }
type Parts = Pick<Part, "id" | "rows">[];
const turns = ["happened", "results", "thought", "tried", "visits"];
// One page. Every injury is on it. Then the most telling rows, one from each part in turn, so a long list never crowds another out. The
// patient's own notes come last, and only when nothing else had to go.
export function fitParts(parts: Parts, tall: Tall, room: number): Fitted {
  const list = turns.flatMap((id) => parts.filter((part) => part.id === id)).map((part) => ({ id: part.id as string, rows: [...part.rows].sort((a, b) => a.need - b.need || a.rank - b.rank), taken: Math.max(1, part.rows.filter((row) => !row.need).length) }));
  const size = () => list.reduce((sum, { id, rows, taken }) => sum + tall.heads[id]! + rows.slice(0, taken).reduce((all, row) => all + tall.rows[row.id]!, 0) + (taken < rows.length ? tall.more : 0), tall.top + tall.questions);
  // When the patient's own words and the least there is to say do not fit, the report takes another page.
  // A little is kept back on each, since a row never splits across two.
  let space = room;
  while (size() > space) space += room - 60;
  for (const need of [1, 2]) {
    let open = list.filter(({ rows, taken }) => rows[taken]?.need === need);
    if (need === 2 && list.some(({ rows, taken }) => rows.slice(taken).some((row) => row.need < 2))) break;
    while (open.length) open = open.filter((part) => {
      part.taken++;
      if (size() > space) { part.taken--; return false; }
      return part.rows[part.taken]?.need === need;
    });
  }
  return { kept: Object.fromEntries(list.map(({ id, rows, taken }) => [id, rows.slice(0, taken).map((row) => row.id)])), whole: list.every(({ rows, taken }) => taken === rows.length), over: space > room };
}
// Two pages read as one: the second goes on where the first stopped, and the patient's questions close it. Everything is there, unless even
// two pages cannot hold it. Then what matters least goes first, as on one page.
export interface Pages { first: Record<string, string[]>; second: Record<string, string[]>; over: boolean }
export function fitPages(parts: Parts, tall: Tall, room: number): Pages {
  let kept: Record<string, string[]> = Object.fromEntries(parts.map(({ id, rows }) => [id, rows.map((row) => row.id)]));
  for (let space = 2 * room; ; space -= 12) {
    const first: Pages["first"] = {}, second: Pages["second"] = {};
    let at = tall.top, turned = false;
    for (const { id, rows } of parts) {
      const own = rows.filter((row) => kept[id]?.includes(row.id)), more = own.length < rows.length ? tall.more : 0;
      own.forEach((row, i) => {
        // A title never stands at the foot of a page with one row of several.
        const last = i === own.length - 1, here = (i ? 0 : tall.heads[id]!) + tall.rows[row.id]! + (last ? more : 0), pair = !i && !last ? tall.rows[own[1]!.id]! : 0;
        if (!turned && at + here + pair > room) { turned = true; at = tall.next + (i ? tall.heads[id]! : 0); }
        at += here;
        ((turned ? second : first)[id] ||= []).push(row.id);
      });
    }
    if (!turned && at + tall.questions > room) { turned = true; at = tall.next; }
    const fits = at + (turned ? tall.questions : 0) <= room && tall.top <= room;
    if (fits || space < room) return { first, second, over: !fits };
    kept = fitParts(parts, tall, space).kept;
  }
}
// "and 6 earlier visits", or "more" when something newer was left out too. Visits that share a row are counted one by one.
export function leftOut(part: Pick<Part, "rows" | "one" | "many">, kept: Pick<Row, "id" | "start">[]): string {
  const ids = new Set(kept.map((row) => row.id)), out = part.rows.filter((row) => !ids.has(row.id)), count = out.reduce((sum, row) => sum + row.count, 0);
  if (!count) return "";
  const oldest = kept.map((row) => row.start).filter(Boolean).sort()[0] ?? "", earlier = out.every((row) => row.start && row.start <= oldest);
  return "and " + count + (earlier ? " earlier " : " more ") + (count === 1 ? part.one : part.many);
}
