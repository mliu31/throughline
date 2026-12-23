// Where everything goes on a chart whose time is even: a day is as wide in one year as in any other, and no year is left out.
// What crowds is never moved along the line. It goes to another lane of its row, or things of one name that happened at once become one mark that says how many.
const DAY = 864e5, at = (day: string) => Date.parse(day.slice(0, 10) + "T00:00:00Z");
// How wide a mark is that has no length to show: a circle with its kind inside. No mark is drawn narrower, so two that stand too close for that are one.
export const dot = 22;
const edge = 12, gap = 7, apart = 16, tickRoom = 38;

export interface Scale { x: (day: string, through?: boolean) => number; ticks: { x: number; name: string; year: boolean }[] }
// Whole years, from the first thing's to this one. A year with no room for its name still has a tick, with no name. `through` gives the end of a day, not its start.
export function scaleOf(first: string, today: string, room: number): Scale {
  const from = +first.slice(0, 4), to = Math.max(from, +today.slice(0, 4)), start = at(from + "-01-01"), span = at(to + 1 + "-01-01") - start;
  const x = (day: string, through = false) => edge + (at(day) + (through ? DAY : 0) - start) / span * (room - 2 * edge), year = (room - 2 * edge) / (to - from + 1);
  const step = [1, 2, 5, 10, 20, 50].find((n) => n * year >= tickRoom) ?? 100, ticks: Scale["ticks"] = [];
  for (let one = from; one <= to; one++) {
    const named = (one - from) % step === 0;
    ticks.push({ x: x(one + "-01-01"), name: named ? String(one) : "", year: named });
    if (year >= 4 * tickRoom) for (const [month, name] of [["04", "Apr"], ["07", "Jul"], ["10", "Oct"]] as const) ticks.push({ x: x(one + "-" + month + "-01"), name, year: false });
  }
  return { x, ticks };
}

// Things with the same `care` are one stretch of care: its visits are one mark where they touch.
export interface Thing { id: string; name: string; start: string; end: string; care?: string | undefined }
export interface Placed { ids: string[]; lane: number; left: number; width: number }
export interface Label { name: string; of: string; lane: number; left: number; width: number }
// `joins` tie the marks one name is written for.
export interface Lanes { marks: Placed[]; labels: Label[]; joins: { lane: number; left: number; width: number }[]; count: number }
// `from` and `to` are when it was. A mark may be drawn wider than that, to be seen.
type Spot = Omit<Placed, "lane"> & { from: number; to: number; care: string | undefined };
// Things that overlap in time are one mark, from where the first starts to where the last ends. Things that only stand close are drawn side by side,
// with 1 px between them where one ended and the next began. Only when that would leave one too narrow for its circle are they one.
function touching(spots: Spot[]): Spot[] {
  const out: Spot[] = [];
  for (const spot of [...spots].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1), right = spot.left + spot.width;
    if (!last || spot.left >= last.left + last.width + 1) { out.push({ ...spot, ids: [...spot.ids] }); continue; }
    const between = (last.to + spot.from) / 2, end = Math.min(last.left + last.width, between - .5), start = Math.max(spot.left, between + .5);
    if (spot.from < last.to || (spot.care && spot.care === last.care) || end - last.left < dot || right - start < dot) { last.width = Math.max(last.left + last.width, right) - last.left; last.to = Math.max(last.to, spot.to); last.ids.push(...spot.ids); }
    else { last.width = end - last.left; out.push({ ...spot, ids: [...spot.ids], left: start, width: right - start }); }
  }
  return out;
}
// One row. A name is written once for the marks of that name that stand too close for it to fit between them.
// It goes after them, else before them, else, when it is too long for either side, on a lane of its own above. Past `most` lanes, what is left goes unnamed on one last lane.
export function lanesOf(things: Thing[], x: Scale["x"], room: number, wordsWide: (name: string) => number, most = 6): Lanes {
  const spotOf = (e: Thing): Spot => { const from = x(e.start), to = x(e.end < e.start ? e.start : e.end, true), width = Math.max(dot, to - from); return { ids: [e.id], left: (from + to - width) / 2, width, from, to, care: e.care }; };
  const named = new Map<string, Thing[]>(), runs: { name: string; wide: number; spots: Spot[]; from: number; to: number }[] = [];
  for (const e of [...things].sort((a, b) => a.start.localeCompare(b.start))) named.set(e.name, [...named.get(e.name) ?? [], e]);
  for (const [name, own] of named) {
    const wide = Math.min(Math.ceil(wordsWide(name)), Math.floor(room));
    let run: (typeof runs)[number] | undefined;
    for (const spot of touching(own.map(spotOf))) {
      if (!run || spot.left - run.to >= wide + gap + apart) runs.push(run = { name, wide, spots: [], from: spot.left, to: 0 });
      run.spots.push(spot); run.to = spot.left + spot.width;
    }
  }
  const taken: [number, number][][] = [], free = (lane: number, from: number, to: number) => !(taken[lane] ?? []).some(([a, b]) => from < b + apart && to > a - apart), take = (lane: number, from: number, to: number) => { (taken[lane] ??= []).push([from, to]); };
  const marks: Placed[] = [], labels: Label[] = [], joins: Lanes["joins"] = [], left: Spot[] = [];
  for (const { name, wide, spots, from, to } of runs.sort((a, b) => a.from - b.from)) {
    const after = to + gap + wide <= room, before = from - gap - wide >= 0;
    const put = (lane: number, labelLane: number, start: number, of: Spot) => { marks.push(...spots.map((spot) => ({ ...spot, lane }))); spots.slice(1).forEach((spot, i) => { const last = spots[i]!, start = last.left + last.width; if (spot.left - start > gap) joins.push({ lane, left: start, width: spot.left - start }); }); labels.push({ name, of: of.ids[0]!, lane: labelLane, left: start, width: wide }); };
    let done = false;
    for (let lane = 0; lane < most && !done; lane++) {
      if (after && free(lane, from, to + gap + wide)) { take(lane, from, to + gap + wide); put(lane, lane, to + gap, spots.at(-1)!); done = true; }
      else if (before && free(lane, from - gap - wide, to)) { take(lane, from - gap - wide, to); put(lane, lane, from - gap - wide, spots[0]!); done = true; }
      else if (!after && !before && lane + 1 < most) { const start = from + wide <= room ? from : Math.max(0, Math.min(to, room) - wide); if (free(lane, start, start + wide) && free(lane + 1, from, to)) { take(lane, start, start + wide); take(lane + 1, from, to); put(lane + 1, lane, start, spots[0]!); done = true; } }
    }
    if (!done) left.push(...spots);
  }
  marks.push(...touching(left).map((spot) => ({ ...spot, lane: taken.length })));
  return { marks: marks.sort((a, b) => a.left - b.left), labels, joins, count: taken.length + (left.length ? 1 : 0) };
}
