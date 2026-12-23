// One problem in My Health: everything that happened on one even line of time, and who was seen underneath.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { shown } from "../../lib/text.ts";
import type { HealthEvent } from "../../lib/types.ts";
import { showVisit } from "../../nav.ts";
import { Icon } from "../../ui/Icon.tsx";
import { popupOpen } from "../../ui/popup.tsx";
import { inQuotes, Peek } from "./Peek.tsx";
import type { Answer } from "./questions.ts";
import { charted } from "./records.ts";
import { bareName, eventName, joined, looks, peopleOf, placesOf, rows, saidAbout } from "./words.ts";
import { Called, Latest, Questions, returns, rowsOf, useWidth, Waiting, went, type All } from "../overview/parts.tsx";
import type { Episode, Standing } from "../overview/standing.ts";
import { dot, lanesOf, scaleOf, type Placed } from "./even.ts";
import "./problem.css";


// A lane is as high as a circle and the space under it. A row has room above and below, and, where rows are named above, a line for its name.
const laneHigh = 28, rowPad = 6, headHigh = 24;
// A line from one circle's edge to another's. Two in one lane are joined over the top. One nearly above the other is joined by a bow from side to side,
// so it is never taken for a line of the years. Any other leaves straight down and arrives straight down.
type Point = [number, number];
function tieOf([x1, y1]: Point, [x2, y2]: Point): string {
  const r = dot / 2;
  if (Math.abs(y2 - y1) < 1) { const lift = Math.min(20, Math.abs(x2 - x1) / 3 + 8); return `M${x1} ${y1 - r}C${x1} ${y1 - r - lift} ${x2} ${y2 - r - lift} ${x2} ${y2 - r}`; }
  if (Math.abs(x2 - x1) < 36) { const side = Math.min(x1, x2) - r - 36 < 0 ? 1 : -1, bow = Math.min(34, 14 + Math.abs(y2 - y1) / 6); return `M${x1 + side * r} ${y1}C${x1 + side * (r + bow)} ${y1} ${x2 + side * (r + bow)} ${y2} ${x2 + side * r} ${y2}`; }
  const down = y2 > y1 ? 1 : -1, a = y1 + down * r, b = y2 - down * r, mid = (a + b) / 2;
  return `M${x1} ${a}C${x1} ${mid} ${x2} ${mid} ${x2} ${b}`;
}
let pen: CanvasRenderingContext2D | null = null;
const wordsWide = (name: string) => { pen ??= document.createElement("canvas").getContext("2d")!; pen.font = "550 13px Inter, 'Segoe UI', Arial, sans-serif"; return pen.measureText(shown(name)).width + 2; };
// An X-Ray is one word: it never breaks at its hyphen.
const unbroken = (name: string) => name.replace(/\bX-(?=Ray\b)/gi, "X\u2011");
const whenOf = (e: HealthEvent) => (e.kind === "scan" && e.dated === "written" ? "By " : "") + e.shown;
const spanWords = (list: HealthEvent[]) => { const first = whenOf(list[0]!).split(" to ")[0]!, last = list.reduce((a, b) => b.end > a.end ? b : a).shown.split(" to ").at(-1)!; return list.length === 1 ? whenOf(list[0]!) : first === last ? first : first + " to " + last; };

// One line of what happened: the same under the chart and in what a mark opens.
interface LineOf { when: string; name: string; now?: boolean; helped: HealthEvent["helped"]; back: HealthEvent["back"]; sub: string[]; said: string; open: string }
const Line = ({ of, id, near, onPoint, onOpen }: { of: LineOf; id?: string; near?: boolean; onPoint?: (on: boolean) => void; onOpen?: () => void }) => <li><button type="button" id={id} className={"ov-row ov-ep" + (near ? " el-near" : "")} onClick={() => onOpen ? onOpen() : showVisit(of.open)} {...(onPoint && { onMouseEnter: () => onPoint(true), onMouseLeave: () => onPoint(false), onFocus: () => onPoint(true), onBlur: () => onPoint(false) })}><time>{shown(of.when)}</time>
  <span className="ov-main"><span className="ov-nameline"><strong>{unbroken(shown(of.name))}</strong>{of.now && <em className="ov-tag now">Now</em>}{of.helped && <em className="ov-tag">{went[of.helped]}</em>}{of.back && <em className="ov-tag">{returns[of.back]}</em>}</span>
    {of.sub.length > 0 && <small className="pieces">{of.sub.map((one) => <span key={one}>{shown(one)}</span>)}</small>}{of.said && <q>{shown(of.said)}</q>}</span><Icon name="next" size={15} /></button></li>;
const lineOfEpisode = (ep: Episode): LineOf => ({ when: ep.when, name: ep.name, now: ep.ongoing, helped: ep.helped, back: ep.back, sub: [...ep.where, ...ep.what, ...(ep.who.length > 1 ? ["With " + joined(ep.who.slice(1))] : [])], said: ep.said, open: ep.open });
// A stretch of care that was one visit or treatment says the same here as in the list. One of several says what was said of it.
const lineOfEvent = (e: HealthEvent, all: All, s: Standing): LineOf => { const name = eventName(e), whole = s.episodes.find((ep) => ep.said && e.kind !== "scan" && ep.events.every((one) => one === e || one.kind === "scan") && ep.events.includes(e)), said = saidAbout(e, all.built.records, s.id)[0]?.[1];
  return { when: whenOf(e), name, helped: e.helped, back: e.back, sub: [...peopleOf(e), ...(e.kind === "injury" ? [] : placesOf(e))].filter((one) => !name.includes(one)), said: whole ? whole.said : said ? inQuotes(said, 200).slice(1, -1) : "", open: e.visits?.[0] ?? e.id }; };
const rowId = (ep: Episode) => "el-seen-" + ep.id;

type Save = (body: Answer) => Promise<void>;
interface ChartProps { events: HealthEvent[]; all: All; s: Standing; near: Set<string>; onPoint: (ids: string[]) => void; onPick: (ids: string[]) => void; save: Save; start: string | null; onStarted: () => void }
function EvenChart({ events, all, s, near, onPoint, onPick, save, start, onStarted }: ChartProps) {
  const { box, width } = useWidth(), card = useRef<HTMLDivElement>(null), [over, setOver] = useState(""), [stop, setStop] = useState("");
  // What a mark opened. `one` is the thing whose details show. A mark that stands for several lists them first.
  const [opened, setOpened] = useState<{ ids: string[]; one: string } | null>(null), pick = opened?.ids[0] ?? "";
  const narrow = width < 560, room = width - (narrow ? 0 : 136), byId = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const plan = useMemo(() => {
    const dated = events.filter((e) => e.start);
    if (width <= 0 || !dated.length) return null;
    const scale = scaleOf(dated.map((e) => e.start).sort()[0]!, all.day, room), now = new Set(s.episodes.filter((ep) => ep.ongoing).flatMap((ep) => ep.events.filter((e) => e.kind === "treatment" && (e.end || e.start) >= ep.end).map((e) => e.id)));
    // What is still going on reaches today, and nothing reaches past it.
    const thing = (e: HealthEvent) => ({ id: e.id, name: eventName(e), care: e.kind === "visit" ? s.episodes.find((ep) => ep.events.includes(e))?.id : undefined, start: e.start, end: now.has(e.id) || e.end > all.day ? all.day : e.end || e.start });
    let top = 0;
    const head = narrow ? headHigh : 0, laid = rows.map(([name, kinds]) => ({ name, kind: kinds[0]!, own: dated.filter((e) => kinds.includes(e.kind)) })).filter(({ own }) => own.length).map((row) => { const lanes = lanesOf(row.own.map(thing), scale.x, room, wordsWide), high = head + lanes.count * laneHigh + 2 * rowPad, placed = { ...row, ...lanes, top, high }; top += high; return placed; });
    // The middle of each thing's circle. A line runs from a visit to what came out of it, never back to something from before the visit.
    const spot = new Map<string, Point>();
    for (const row of laid) for (const mark of row.marks) for (const id of mark.ids) spot.set(id, [mark.left + Math.min(mark.width, dot) / 2, row.top + rowPad + head + mark.lane * laneHigh + dot / 2 + (laneHigh - dot) / 2]);
    const began = new Map(dated.map((e) => [e.id, e.start])), ties = [...new Map(dated.flatMap((e) => (e.from ?? []).filter((from) => spot.has(from) && spot.get(from) !== spot.get(e.id) && began.get(from)! <= e.start).map((from) => ({ from, to: e.id, d: tieOf(spot.get(from)!, spot.get(e.id)!) }))).filter((tie) => !laid.some((row) => row.marks.some((mark) => mark.ids.includes(tie.from) && mark.ids.includes(tie.to)))).map((tie) => [tie.d, tie])).values()];
    return { scale, rows: laid, ties, high: top };
  }, [events, s, all.day, width, room, narrow]);
  // What a mark opened closes on a press or a Tab to anywhere else, and on Escape, which goes back to the mark.
  useEffect(() => { if (!opened) return;
    onPick(opened.ids); card.current?.scrollIntoView({ block: "nearest" });
    const inside = (el: Element | null) => !!el && !!card.current?.contains(el);
    const away = (e: Event) => { const el = e.target as Element; if (!popupOpen() && !inside(el) && !el.closest(".el-mark, .el-label")) setOpened(null); }, key = (e: KeyboardEvent) => { if (e.key !== "Escape" || popupOpen()) return; if (inside(document.activeElement) || document.activeElement === document.body) box.current?.querySelector<HTMLElement>(".el-mark[aria-expanded=true]")?.focus(); setOpened(null); };
    addEventListener("pointerdown", away); addEventListener("focusin", away); addEventListener("keydown", key); return () => { removeEventListener("pointerdown", away); removeEventListener("focusin", away); removeEventListener("keydown", key); onPick([]); }; }, [opened?.ids, onPick, box]); // eslint-disable-line
  const point = (mark: Placed | null) => { setOver(mark?.ids[0] ?? ""); onPoint(mark?.ids ?? []); }, pointing = (mark: Placed) => ({ onMouseEnter: () => point(mark), onMouseLeave: () => point(null) });
  const listOf = (mark: Placed) => mark.ids.map((id) => byId.get(id)!), marks = useMemo(() => plan?.rows.flatMap((row) => row.marks).sort((a, b) => byId.get(a.ids[0]!)!.start.localeCompare(byId.get(b.ids[0]!)!.start)) ?? [], [plan, byId]);
  const toggle = (mark: Placed) => setOpened(pick === mark.ids[0] ? null : { ids: mark.ids, one: mark.ids.length === 1 ? mark.ids[0]! : "" });
  // Something picked on the map of all problems arrives here already open.
  const ready = marks.length > 0;
  useEffect(() => { if (!start || !ready) return; const mark = marks.find((m) => m.ids.includes(start)); if (mark) setOpened({ ids: mark.ids, one: start }); onStarted(); }, [start, ready]); // eslint-disable-line
  // The chart is one Tab stop. The arrows go through its marks in the order they happened, and Tab goes on into what one opened.
  const stopAt = marks.some((mark) => mark.ids[0] === stop) ? stop : marks[0]?.ids[0], walk = (e: ReactKeyboardEvent, mark: Placed) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault(); const next = marks[marks.indexOf(mark) + (e.key === "ArrowRight" ? 1 : -1)]; if (!next) return; setOpened(null); document.getElementById("el-mark-" + next.ids[0])?.focus(); };
  // While something is open, the day and the line stay on it, wherever the pointer rests.
  const at = marks.find((mark) => mark.ids[0] === (pick || over)), loose = events.filter((e) => !e.start);
  // The day of what is pointed at stands on a line of its own under the years.
  const day = at && shown(spanWords(listOf(at))), dayWide = day ? wordsWide(day) + 18 : 0, dayLeft = at ? Math.max(0, Math.min(at.left + at.width / 2 - dayWide / 2, room - dayWide)) : 0;
  // Pointing at something that led somewhere draws its lines, and what has nothing to do with it steps back, as it does while something is open.
  // With no room for a curve, or with the details open over it, the rings and the stepping back say it alone.
  const hot = new Set(at?.ids), lit = (tie: { from: string; to: string }) => hot.has(tie.from) || hot.has(tie.to), tied = plan?.ties.filter(lit) ?? [], main = pick || (tied.length ? over : "");
  const away = (mark: Placed) => !!main && mark.ids[0] !== main && !mark.ids.some((id) => near.has(id)), drawn = pick || narrow ? [] : tied;
  const lines = (list: HealthEvent[]) => <ul className="ov-list">{list.map((e) => <Line key={e.id} of={lineOfEvent(e, all, s)} />)}</ul>;
  const grid = <div className="el-back" style={{ width: room }} aria-hidden="true">{plan?.scale.ticks.map((tick) => <i key={tick.x} className={tick.year ? undefined : "minor"} style={{ left: tick.x }} />)}{at && <i className="at" style={{ left: at.left + at.width / 2 }} />}</div>;
  // Between the list of several and the details of one, the keyboard keeps its place.
  const among = (mark: Placed, one: string, then: string) => { setOpened({ ids: mark.ids, one }); requestAnimationFrame(() => card.current?.querySelector<HTMLElement>(then)?.focus()); };
  const closeTo = (mark: Placed) => { setOpened(null); document.getElementById("el-mark-" + mark.ids[0])?.focus(); };
  // The details are the same ones the map of all problems opens, with how it went to answer. Closing one of several goes back to the list of them.
  const open = (mark: Placed, lane: number): ReactNode => { const e = byId.get(opened?.one ?? ""), wide = Math.min(e ? 318 : 360, room);
    return <div ref={card} id="el-card" className={"el-card" + (e ? " peek" : "")} style={{ top: (lane + 1) * laneHigh, width: wide, left: Math.max(0, Math.min(mark.left - 14, room - wide)) }}>
      {e ? <Peek key={e.id} e={e} built={all.built} problem={s.title} where="" box={null} onClose={() => mark.ids.length > 1 ? among(mark, "", "#el-line-" + CSS.escape(e.id)) : closeTo(mark)} save={save} />
        : <ul className="ov-list" aria-label={shown(eventName(byId.get(mark.ids[0]!)!))}>{listOf(mark).map((one) => <Line key={one.id} id={"el-line-" + one.id} of={lineOfEvent(one, all, s)} onOpen={() => among(mark, one.id, ".hm-peek h2")} />)}</ul>}</div>; };
  return <section className={"el-chart" + (narrow ? " narrow" : "")} aria-label="What happened, by date"><div ref={box}>
    {plan && <><div className="el-scale"><div className="el-years"><div style={{ width: room }}>{plan.scale.ticks.filter((tick) => tick.name).map((tick) => <span key={tick.x} className={tick.year ? "year" : undefined} style={{ left: tick.x }}>{tick.name}</span>)}</div></div>
      <div className="el-day">{grid}<div style={{ width: room }}>{day && <b style={{ left: dayLeft, width: dayWide }}>{day}</b>}</div></div></div>
    <div className="el-rows">{grid}
      {plan.rows.map((row) => <div key={row.name} className={"el-row k-" + row.kind} role="group" aria-label={row.name} style={{ height: row.high }}><h3>{row.name}</h3>
        <div className="el-lanes" style={{ width: room, height: row.count * laneHigh }}>{row.joins.map((join) => { const ends = row.marks.filter((mark) => mark.lane === join.lane && (Math.abs(mark.left + mark.width - join.left) < 1.5 || Math.abs(mark.left - join.left - join.width) < 1.5));
          return <i key={join.lane + " " + join.left} className={"el-join" + (ends.some(away) ? " dim" : "")} style={{ top: join.lane * laneHigh, left: join.left, width: join.width }} />; })}{row.labels.map((label) => { const mark = row.marks.find((one) => one.ids.includes(label.of))!, same = row.marks.filter((one) => one.lane === mark.lane && listOf(one).some((e) => eventName(e) === label.name));
          return <span key={label.of} aria-hidden="true" className={"el-label" + (label.lane !== mark.lane ? " over" : "") + (mark.ids[0] === (pick || over) ? " on" : "") + (same.every(away) ? " dim" : "")} style={{ top: label.lane * laneHigh, left: label.left, width: label.width }} onClick={() => toggle(mark)} {...pointing(mark)}>{shown(label.name)}</span>; })}
        {row.marks.map((mark) => { const list = listOf(mark), id = mark.ids[0]!; return <span key={id}><button type="button" id={"el-mark-" + id} tabIndex={id === stopAt ? 0 : -1} className={"el-mark" + (mark.width > dot + 8 ? " span" : "") + (list.length > 1 ? " many" : "") + (mark.ids.some((one) => near.has(one)) || id === pick ? " on" : "") + (away(mark) ? " dim" : "")} aria-expanded={id === pick} aria-controls={id === pick ? "el-card" : undefined} aria-label={shown([...new Set(list.map(eventName))].join(", ") + ", " + spanWords(list) + (list.length > 1 ? ", " + list.length + " things" : ""))}
          style={{ top: mark.lane * laneHigh, left: mark.left, width: mark.width }} onClick={() => toggle(mark)} {...pointing(mark)} onKeyDown={(e) => walk(e, mark)} onFocus={() => { setStop(id); point(mark); }} onBlur={() => point(null)}><i>{list.length > 1 ? <b>{list.length}</b> : <Icon name={looks[row.kind]} size={12} />}</i></button>{id === pick && open(mark, mark.lane)}</span>; })}</div></div>)}
      <svg className="el-ties" width={room} height={plan.high} aria-hidden="true">{drawn.map((tie) => <path key={tie.d} d={tie.d} />)}</svg></div></>}
    {loose.length > 0 && <div className="el-loose"><h3>No Date ({loose.length})</h3>{lines(loose)}</div>}</div></section>;
}

// `bar` is the row that picks the problem, and `children` what the app still has to ask about it. `plain` is the chart and who was seen, and nothing kept by problem:
// a kind of care is drawn with it too.
export function ProblemPage({ s, all, bar, save, start, onStarted, plain, children }: { s: Standing; all: All; bar: ReactNode; save: Save; start: string | null; onStarted: () => void; plain?: boolean; children?: ReactNode }) {
  const events = useMemo(() => charted(all.built, s.id).filter((e) => e.start <= all.day), [all, s.id]), seen = s.episodes.filter((ep) => ep.start <= all.day), [pointed, setPointed] = useState<string[]>([]), [picked, setPicked] = useState<string[]>([]), latest = rowsOf(all.sheets.get(s.id), "results")[0];
  // The rest of a stretch of care, and what came out of a visit, light up with the one opened, else with the one pointed at.
  const near = useMemo(() => new Set((picked.length ? picked : pointed).flatMap((id) => [id, ...s.episodes.filter((ep) => ep.events.some((e) => e.id === id)).flatMap((ep) => ep.events.map((e) => e.id)), ...events.filter((e) => e.from?.includes(id)).map((e) => e.id), ...events.find((e) => e.id === id)?.from ?? []])), [pointed, picked, s, events]);
  // A row never says again what its own name, or the heading over a kind of care, already said.
  const once = (of: LineOf): LineOf => ({ ...of, sub: [...new Set(of.sub)].filter((one) => bareName(one) !== bareName(of.name) && !(plain && one.toLowerCase() === s.title.toLowerCase())) });
  const who = seen.length > 0 && <section className="ov-panel" aria-label="Who I’ve seen"><h2>Who I’ve Seen ({seen.length})</h2><ul className="ov-list">{seen.map((ep) => <Line key={ep.id} id={rowId(ep)} of={once(lineOfEpisode(ep))} near={ep.events.some((e) => near.has(e.id))} onPoint={(on) => setPointed(on ? ep.events.map((e) => e.id) : [])} />)}</ul></section>;
  return <div className="ov ov-page"><section className="hm-card">{bar}<EvenChart key={s.id} events={events} all={all} s={s} near={near} onPoint={setPointed} onPick={setPicked} save={save} start={start} onStarted={onStarted} /></section>
    {children}
    {plain ? who : <div className="ov-two"><div className="ov ov-col"><Latest row={latest && { ...latest, name: unbroken(latest.name) }} />{who}</div>
      <div className="ov ov-col">{all.loops.some((loop) => loop.problem === s.id) && <Waiting s={s} all={all} />}<Questions s={s} all={all} /><Called rows={rowsOf(all.sheets.get(s.id), "thought")} s={s} /></div></div>}</div>;
}
