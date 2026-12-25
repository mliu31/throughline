// The Overview is the calendar and nothing else: the last twelve months, each its own block of days under their weekdays.
// A day is an empty square, filled green when something happened on it, and pointing at it says what.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import type { EventKind } from "../../lib/types.ts";
import { shown } from "../../lib/text.ts";
import { showVisit } from "../../nav.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Logo } from "../../ui/Logo.tsx";
import { Button } from "../../ui/parts.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { appointmentsIn } from "../journal/year.ts";
import { kindNames, looks } from "../map/words.ts";
import { calendarOf, dayName, fitOf, monthName, type Day, type Mark, type Month, type Within } from "./calendar.ts";
import { bandPath, sankeyOf, type Flow } from "./flow.ts";
import { nameOf, Opening, useAll, useWidth, type All } from "./parts.tsx";
import { backAt, backBy, endOf, monthAt, monthOf, rangeOf, stripOf, windowOf, backOfYear, blocksOf } from "./strip.ts";

const words: Partial<Record<EventKind, [string, string]>> = { visit: ["Appointment", "Appointments"], scan: ["Scan", "Scans"], injury: ["Injury", "Injuries"], treatment: ["Treatment", "Treatments"], note: ["My Note", "My Notes"] };
// "X-Ray" is never broken at its hyphen.
const named = (mark: Mark) => nameOf(mark.name).replace(/\b(\w)-(?=\w)/g, "$1\u2011") + (mark.count > 1 ? "\u00a0(" + mark.count + ")" : "");
const Dot = () => <span className="cal-dot" />;
// Twelve months, each its own block: seven columns from Sunday to Saturday, every day of the month under its weekday. `day` draws a day something happened on.
// The year is written above the month, in the title's serif: over the first month, and over any January after it.
// `less` is how many pixels each day gives up so the page fits a short window.
function Months({ months, today, day, less = 0, roomy = false, rows = false, one = false }: { months: Month[]; today: string; day?: (day: Day) => ReactNode | null; less?: number; roomy?: boolean; rows?: boolean; one?: boolean }) {
  const { box, width } = useWidth(), fit = fitOf(width, 16, roomy, rows, one), across = fit.across, pitch = width < 480 ? fit.pitch : Math.max(Math.min(one ? 8 : 10, fit.pitch), fit.pitch - less);
  return <div ref={box} className={"cal-months" + (pitch <= 10 ? " tiny" : "") + (pitch < 9 ? " least" : "")} style={{ "--across": across, "--pitch": pitch + "px", "--gap": (pitch >= 14 ? 3 : 2) + "px" } as CSSProperties}>{width > 0 && months.map((month, i) => { const long = monthName(month.key, "long") + " " + month.key.slice(0, 4);
    return <section key={month.key} className={"cal-month" + (month.key === today.slice(0, 7) ? " now" : "")} aria-label={long}>
      {/* The first row keeps room for its year. A January further down has its year in the space between the rows, so the calendar is as tall whatever months it shows. */}
      {i < across ? <div className="cal-yr" aria-hidden="true">{(i === 0 || month.key.endsWith("-01")) && month.key.slice(0, 4)}</div> : month.key.endsWith("-01") && <div className="cal-yr up" aria-hidden="true">{month.key.slice(0, 4)}</div>}<h3>{monthName(month.key, "short")}</h3>
      <div className="cal-week" aria-hidden="true">{[..."SMTWTFS"].map((letter, n) => <span key={n}>{letter}</span>)}</div>
      <div className="cal-days">{Array.from({ length: month.pad }, (_, n) => <span key={n} />)}{month.days.map((one) => (one.marks.length && day ? day(one) : null)
        ?? <i key={one.key} className={"cal-day" + (one.key === today ? " today" : one.key > today ? " ahead" : "")} />)}</div></section>; })}</div>;
}
// Where the year went: each problem on the left, flowing into what it was made of on the right. The right side is also what each color means.
// Pointing at a name, a bar or a band shows where its squares are. Pressing one keeps only its squares, and pressing it again brings the rest back.
interface Pointed { problem?: string; kind?: EventKind }
const meant = (to: Pointed | null, problem: string, kind: EventKind) => !to || ((to.problem === undefined || to.problem === problem) && (to.kind === undefined || to.kind === kind));
// How wide words are drawn in a font, to know whether they take two lines.
let pen: CanvasRenderingContext2D | null = null;
const wideOf = (text: string, font: string) => { pen ??= document.createElement("canvas").getContext("2d"); if (!pen) return text.length * 7.4; pen.font = font; return pen.measureText(text).width; };
const sans = (weight: number) => weight + " 13.5px " + getComputedStyle(document.body).fontFamily, serif = () => "400 26px " + getComputedStyle(document.documentElement).getPropertyValue("--serif");
// The Sankey in the room there is. Both sides are given the same width, the widest name's or what "88 Appointments" takes, so the bands are in the middle of the page,
// under the headline. A name that needs more takes two lines. `widest` is the widest of every problem's name, so nothing shifts as the months move.
// `space` is 1 where the window has height to spare and -1 where it is short.
function wentOf(flows: Flow[], width: number, label: (id: string) => string, widest: number, space = 0) {
  const total = flows.reduce((all, one) => all + one.n, 0), side = Math.round(Math.max(90, Math.min(Math.max(widest + 12, wideOf("88 Appointments", sans(700)) + 20), 220, (width - 86) / 2)));
  return { side, pad: Math.max(0, Math.round((width - side * 2 - 16 - 320) / 2)), plan: sankeyOf(flows, space > 0 ? Math.max(5, Math.min(18, Math.floor(200 / Math.max(1, total)))) : Math.max(4, Math.min(14, Math.floor(150 / Math.max(1, total)))), (id) => wideOf(label(id), sans(700)) > side - 10, [18, 22, 27][space + 1], [3, 6, 9][space + 1]) };
}
function Went({ flows, width, label, widest, space, pointed, picked, onPoint, onPick }: { flows: Flow[]; width: number; label: (id: string) => string; widest: number; space: number; pointed: Pointed | null; picked: Pointed | null; onPoint: (to: Pointed | null) => void; onPick: (to: Pointed | null) => void }) {
  const { side, pad, plan } = useMemo(() => wentOf(flows, width, label, widest, space), [flows, width, label, widest, space]), x0 = pad + side, x1 = x0 + 8, x2 = width - pad - side - 8, lit = pointed ?? picked;
  // After a press the pointer is still there: what it points at says nothing more until it has left and come back.
  const press = (to: Pointed) => ({ onClick: () => { onPoint(null); onPick(picked && picked.problem === to.problem && picked.kind === to.kind ? null : to); } });
  const over = (to: Pointed) => ({ ...press(to), onMouseEnter: () => onPoint(to), onMouseLeave: () => onPoint(null) }), point = (to: Pointed) => ({ ...over(to), onFocus: () => onPoint(to), onBlur: () => onPoint(null) });
  // What was pressed is bold. What it flows into stays as it was, and the rest steps back.
  const state = (on: boolean, tied: (flow: Flow) => boolean) => on ? " on" : picked && !flows.some((flow) => tied(flow) && meant(picked, flow.from, flow.kind)) ? " off" : "";
  return <div className="cal-went" style={{ height: plan.high }}>
    <svg width={width} height={plan.high} aria-hidden="true">{plan.bands.map((band) => <path key={band.from + " " + band.kind} className={"k-" + band.kind + (meant(lit, band.from, band.kind) ? "" : " dim")} d={bandPath(band, x1, x2)} {...over({ problem: band.from, kind: band.kind })} />)}
      {plan.left.map((node) => <rect key={node.id} className={node.id ? "from" : "from none"} x={x0} y={node.top} width={8} height={node.high} rx={2} {...over({ problem: node.id })} />)}{plan.right.map((node) => <rect key={node.id} className={"k-" + node.id} x={x2} y={node.top} width={8} height={node.high} rx={2} {...over({ kind: node.id })} />)}</svg>
    {plan.left.map((node) => <button key={node.id} type="button" className={"cal-from" + (node.id ? "" : " none") + state(picked?.problem === node.id, (flow) => flow.from === node.id)} aria-pressed={picked?.problem === node.id && picked.kind === undefined}
      style={{ top: node.top + node.high / 2, right: width - x0 + 10, maxWidth: side - 10 }} {...point({ problem: node.id })}><span>{label(node.id)}</span></button>)}
    {plan.right.map((node) => <button key={node.id} type="button" className={"cal-to" + state(picked?.kind === node.id, (flow) => flow.kind === node.id)} aria-pressed={picked?.kind === node.id && picked.problem === undefined}
      style={{ top: node.top + node.high / 2, left: x2 + 18, maxWidth: side - 18 }} {...point({ kind: node.id })}><b>{node.n}</b> {words[node.id]![node.n === 1 ? 0 : 1]}</button>)}</div>;
}
// How many days, then where they went. When there are older months to move to, the headline and the Sankey keep the room of the tallest there is in any twelve months,
// so the calendar and the strip under them never move while the strip is used.
function Top({ title, flows, every, steady, space, names, pointed, picked, onPoint, onPick }: { title: ReactNode; flows: Flow[]; every: () => Flow[][]; steady: boolean; space: number; names: Map<string, string>; pointed: Pointed | null; picked: Pointed | null; onPoint: (to: Pointed | null) => void; onPick: (to: Pointed | null) => void }) {
  const { box, width } = useWidth(), label = useMemo(() => (id: string) => id ? nameOf(names.get(id) ?? "") : "No Problem Tagged", [names]);
  const widest = useMemo(() => width ? Math.max(0, ...["", ...names.keys()].map((id) => wideOf(label(id), sans(700)))) : 0, [width, names, label]);
  const room = useMemo(() => steady && width ? Math.max(0, ...every().map((one) => one.length ? wentOf(one, width, label, widest, space).plan.high : 0)) : 0, [steady, width, every, label, widest, space]);
  const lines = steady && width && wideOf("288 Days of Care From Sep 2023 to Sep 2024", serif()) > width ? 2 : 1;
  // The Sankey's room is as tall as its tallest, so the headline and what is under it stay where they are as the months move.
  return <div ref={box} className={"cal-top" + (flows.length ? "" : " alone")} style={{ "--lines": lines * 34 + "px", "--room": room + "px" } as CSSProperties}><h2 aria-live="polite">{title}</h2>
    <div className="cal-room">{flows.length > 0 && width > 0 && <Went flows={flows} width={width} label={label} widest={widest} space={space} pointed={pointed} picked={picked} onPoint={onPoint} onPick={onPick} />}</div></div>;
}
// What scrolls a thing: the nearest box around it that does, or the page.
const scrollerOf = (el: Element | null): Element | Window => { for (let at = el?.parentElement; at; at = at.parentElement) { const flow = getComputedStyle(at).overflowY; if ((flow === "auto" || flow === "scroll") && at.scrollHeight > at.clientHeight) return at; } return window; };

// Every year there is, under the calendar: a line for each day with something, and the twelve months in view as a window on it.
// Dragging the window, pressing the strip or the arrow keys moves it a month at a time, and the calendar follows as it goes.
function Through({ days, today, back, onMove }: { days: string[]; today: string; back: number; onMove: (back: number) => void }) {
  const { box, width } = useWidth(), plan = useMemo(() => stripOf(days, today, width), [days, today, width]), grab = useRef<{ x: number; from: number; at: number | null; moved: boolean } | null>(null), frame = useRef<HTMLDivElement>(null);
  // While it is held, and for a moment after, a label says which months these are: on a phone the headline is far above.
  const [held, setHeld] = useState(false), [said, setSaid] = useState(false), timer = useRef(0);
  // The ring is for the keyboard: a press gives the window the keys without drawing one.
  const [ring, setRing] = useState(false);
  // The years are quiet until asked: where a mouse points, one thin line falls through the band and the month is named under it.
  const [point, setPoint] = useState<number | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!plan || !width) return <div ref={box} className="cal-strip" />;
  const win = windowOf(plan, back), name = rangeOf(today, back), px = (part: number) => Math.round(part * width);
  const down = (e: PointerEvent<HTMLDivElement>) => { if (e.button) return; const part = (e.clientX - e.currentTarget.getBoundingClientRect().left) / width, inside = part >= win.at && part <= win.at + win.wide, from = inside ? back : backAt(plan, part);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone has nothing to hold */ }
    grab.current = { x: e.clientX, from, at: inside ? part : null, moved: false }; clearTimeout(timer.current); setHeld(true); setSaid(true); setRing(false); frame.current?.focus({ preventScroll: true }); onMove(from); };
  const move = (e: PointerEvent) => { const hold = grab.current; if (!hold || !hold.moved && Math.abs(e.clientX - hold.x) < 3) return; hold.moved = true; onMove(backBy(plan, hold.from, (e.clientX - hold.x) / width)); };
  // The window is held to be dragged. Let go where it was pressed, it starts at that month, as a press anywhere else on the strip does.
  const up = () => { const hold = grab.current; if (!hold) return; if (hold.at !== null && !hold.moved) onMove(backAt(plan, hold.at)); grab.current = null; setHeld(false); timer.current = window.setTimeout(() => setSaid(false), 2000); };
  const keys = (e: KeyboardEvent) => { const to = e.key === "ArrowLeft" || e.key === "ArrowDown" ? back + 1 : e.key === "ArrowRight" || e.key === "ArrowUp" ? back - 1 : e.key === "PageDown" ? back + 12 : e.key === "PageUp" ? back - 12 : e.key === "Home" ? plan.most : e.key === "End" ? 0 : null;
    setRing(true); if (to === null) return; e.preventDefault(); onMove(Math.max(0, Math.min(plan.most, to)));
    clearTimeout(timer.current); setSaid(true); timer.current = window.setTimeout(() => setSaid(false), 2000); };
  // Pressing a year's number shows that year, January to December.
  const year = (which: number) => { onMove(backOfYear(plan, today, which)); clearTimeout(timer.current); setSaid(true); setRing(false); timer.current = window.setTimeout(() => setSaid(false), 2000); };
  // The line and the month are for the band. On the row of years a year is its own name, and pressing it shows that year.
  const over = (e: PointerEvent<HTMLDivElement>) => { if (e.pointerType === "touch") return; const x = e.clientX - e.currentTarget.getBoundingClientRect().left; setPoint(x < 0 || x > width || (e.target as Element).closest(".cal-strip-years") ? null : x); };
  // While the months in view are named over the band, nothing is named under it.
  const asked = point !== null && !held && !said, mid = asked ? Math.max(38, Math.min(width - 38, point)) : 0, under = (from: number, to: number) => asked && to > mid - 46 && from < mid + 46 ? " under" : "", month = asked ? monthAt(plan, point / width) : "";
  // A press keeps the keyboard on the window, so the arrow keys carry on from where the pointer left it.
  return <div ref={box} className={"cal-strip" + (held ? " moving" : "")} onPointerMove={over} onPointerLeave={() => setPoint(null)}>
    <div className="cal-strip-hit" onMouseDown={(e) => e.preventDefault()} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}><div className="cal-strip-track">
      <span className="cal-strip-days">{blocksOf(plan.ticks.map((tick) => Math.max(3, Math.min(width - 5, px(tick))))).map((block) => block.wide > 2 ? <i key={block.at} className="many" style={{ left: block.at, width: block.wide }} /> : <i key={block.at} style={{ left: block.at }} />)}</span>
      <div ref={frame} className={"cal-strip-win" + (ring ? " ring" : "")} onFocus={() => { if (!grab.current) setRing(true); }} role="slider" tabIndex={0} aria-label="Months Shown" aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={plan.most} aria-valuenow={plan.most - back} aria-valuetext={name} style={{ left: px(win.at), width: px(win.at + win.wide) - px(win.at) }} onKeyDown={keys} />
      {said && <b style={{ left: Math.max(72, Math.min(width - 72, px(win.at + win.wide / 2))) }}>{name}</b>}</div></div>
    {asked && <span className="cal-strip-hair" style={{ left: point }} />}
    <div className="cal-strip-years" aria-hidden="true">{plan.years.map((one) => <span key={one.year} className={(one.label ? "named" : one.mark && px(one.at) <= width - 50 ? "mark" : "") + under(px(one.at), px(one.at) + (one.label ? 34 : 0))} style={{ left: px(one.at), width: px(one.at + one.wide) - px(one.at) }} onClick={() => year(one.year)}>{one.label && one.year}</span>)}
      <b className={"today" + under(width - 42, width)}>Today</b>{asked && <b className="said" style={{ left: mid }}>{monthName(month, "short") + " " + month.slice(0, 4)}</b>}</div></div>;
}

// What a dot opened: where its card goes, and whether a press is holding it open.
interface Open { key: string; title: string; marks: Mark[]; left: number; at: number; up: boolean; most: number; held: boolean }

function Calendar({ all }: { all: All }) {
  // Every visit that counts as having happened, in any year.
  const counted = useMemo(() => { const first = all.built.events.map((e) => e.start).filter(Boolean).sort()[0], from = first ? +first.slice(0, 4) : +all.day.slice(0, 4);
    return Array.from({ length: Math.max(1, +all.day.slice(0, 4) - from + 1) }, (_, n) => appointmentsIn(all.built, all.nodes, from + n)).flat(); }, [all]);
  // The twelve months in view end this month, or `back` months before it: the strip under the calendar moves them.
  const spanAt = (back: number): Within => ({ from: monthOf(all.day, back + 11) + "-01", to: endOf(all.day, back), appointments: counted, months: Array.from({ length: 12 }, (_, n) => ({ key: monthOf(all.day, back + 11 - n) })) });
  const [back, setBack] = useState(0), span = useMemo(() => spanAt(back), [all, counted, back]); // eslint-disable-line
  // Every day with something on it, from the first: twelve months at a time, back to the first year there is.
  const days = useMemo(() => { const first = all.built.events.map((e) => e.start).filter(Boolean).sort()[0], years = first ? +all.day.slice(0, 4) - +first.slice(0, 4) + 1 : 0;
    return Array.from({ length: years + 1 }, (_, n) => calendarOf(all.built.events, spanAt(n * 12)).months.flatMap((month) => month.days.filter((day) => day.marks.length).map((day) => day.key))).flat(); }, [all, counted]); // eslint-disable-line
  // Each thing has one home: the first of the problems it is filed under, the patient's own before what was found.
  const home = useMemo(() => { const out = new Map<string, string>(); for (const problem of all.problems) for (const id of all.built.charts[problem.id]?.events ?? []) if (!out.has(id)) out.set(id, problem.id); return out; }, [all]);
  const names = useMemo(() => new Map(all.problems.map((problem) => [problem.id, problem.title])), [all]);
  const filed = (back: number) => calendarOf(all.built.events, spanAt(back), (id) => home.get(id) ?? "", all.problems.map((problem) => problem.id));
  const { months, flows } = useMemo(() => filed(back), [all, span, home]); // eslint-disable-line
  // What every twelve months there are flow into, worked out once and only when the strip is first used.
  const every = useMemo(() => { let got: Flow[][] | null = null; return () => got ??= Array.from({ length: (stripOf(days, all.day, 1)?.most ?? 0) + 1 }, (_, n) => filed(n).flows); }, [all, days, home]); // eslint-disable-line
  const count = months.reduce((sum, month) => sum + month.days.filter((day) => day.marks.length).length, 0), range = rangeOf(all.day, back);
  // If moving the months moves the strip, the page scrolls by as much, so the strip stays under the pointer.
  const foot = useRef<HTMLDivElement>(null), was = useRef<number | null>(null);
  const turn = (to: number) => { if (to === back) return; was.current = foot.current?.getBoundingClientRect().top ?? null; setOpen(null); setBack(to); };
  useLayoutEffect(() => { const at = foot.current?.getBoundingClientRect().top, from = was.current; was.current = null; if (from !== null && at !== undefined && at !== from) scrollerOf(foot.current).scrollBy(0, at - from); }, [back]);
  const panel = useRef<HTMLElement>(null), timer = useRef(0), [open, setOpen] = useState<Open | null>(null), [stop, setStop] = useState("");
  // Pointing at a problem or a kind shows where its squares are. Pressing one keeps only its squares, until it is pressed again.
  // One that is not in the months in view filters nothing, so there is always a way back.
  const [pointed, setPointed] = useState<Pointed | null>(null), [chosen, setChosen] = useState<Pointed | null>(null), picked = chosen && flows.some((flow) => meant(chosen, flow.from, flow.kind)) ? chosen : null;
  const among = (to: Pointed | null, marks: Mark[]) => marks.filter((mark) => mark.of.some((problem) => meant(to, problem, mark.kind)));
  const seen = (marks: Mark[]) => among(picked, marks), dim = (marks: Mark[]) => among(pointed, marks).length ? "" : " dim";
  // Whether there are older months to move to.
  const steady = useMemo(() => !!stripOf(days, all.day, 1), [days, all]);
  // On a computer the page is as tall as the window, with the strip of years at its foot. `level` is how the rest shares the height.
  // Below 0 there is height to spare: at -1 the Sankey's rows and the days are bigger, at -2 the months are in two rows of days the usual size.
  // Above 0 the window is short: at 1 the Sankey's room is only its own, at 2 its rows close up, and from 3 each day gives up a pixel.
  // A window or a sidebar that changes size starts over. It is measured after every drawing, before it is seen, and once it has settled it only ever gives up more.
  // Where two rows of months at their smallest are still too high for the window, `one` puts the twelve in one row and the rest starts over.
  const [level, setLevel] = useState(0), [one, setOne] = useState(false), [, setRound] = useState(0), settled = useRef(false);
  // The page is shown once its days have their size, so they are never seen changing it. Half a second is the longest it waits.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => { const late = setTimeout(() => setDrawn(true), 500); return () => clearTimeout(late); }, []);
  const page = useRef<HTMLDivElement>(null), shut = useRef(true); shut.current = !open;
  const fit = () => { const top = page.current?.querySelector<HTMLElement>(".cal-top"), months = page.current?.querySelector<HTMLElement>(".cal-months");
    if (!top || !months?.children.length || !top.querySelector(".cal-went, .alone h2")) return;
    if (!shut.current || innerWidth < 700) return setDrawn(true);
    // Each pixel a day gives up is one for every week down the page: six weeks for each row of months.
    const across = Number(months.style.getPropertyValue("--across")) || 6, over = document.documentElement.scrollHeight - innerHeight;
    const spare = top.clientHeight - [...top.children].reduce((all, one) => all + (one as HTMLElement).offsetHeight, 14);
    const next = over > 0 ? level < 0 ? level + 1 : Math.min(11, level + (level < 2 ? 1 : Math.ceil(over / (Math.ceil(12 / across) * 6))))
      : !settled.current && (level === 0 && spare > 110 || level === -1 && across === 12 && spare > 215) ? level - 1 : level;
    if (over > 0) settled.current = true;
    if (over > 0 && !one && level >= 3 && across < 12 && parseFloat(months.style.getPropertyValue("--pitch")) <= 10 && fitOf(months.clientWidth, 16, false, false, true).across === 12) { setOne(true); return setLevel(0); }
    if (next !== level) setLevel(next); else { settled.current = true; setDrawn(true); } };
  const fits = useRef(fit); fits.current = fit;
  useLayoutEffect(fit);
  // The parts measure themselves after the page is first drawn, so it is measured again whenever it grows.
  useEffect(() => { let wide = 0; const sized = () => { settled.current = false; setLevel(0); setOne(false); setRound((n) => n + 1); };
    const seen = new ResizeObserver(([one]) => { const now = Math.round(one!.contentRect.width); if (now !== wide) { wide = now; sized(); } else fits.current(); });
    // The line across the top during a refresh takes room too, so the page is fitted again when it comes and goes.
    const root = document.documentElement, barOf = () => root.style.getPropertyValue("--gather-high"); let bar = barOf();
    const line = new MutationObserver(() => { if (barOf() !== bar) { bar = barOf(); sized(); } }); line.observe(root, { attributes: true, attributeFilter: ["style"] });
    if (page.current) seen.observe(page.current); addEventListener("resize", sized); return () => { seen.disconnect(); line.disconnect(); removeEventListener("resize", sized); }; }, []);
  // The calendar is one Tab stop. The arrows go through what happened, in order.
  const stops = months.flatMap((month) => month.days.filter((day) => seen(day.marks).length).map((day) => day.key)), stopAt = stops.includes(stop) ? stop : stops.at(-1) ?? "";
  const show = (el: Element, key: string, title: string, marks: Mark[], held: boolean) => {
    clearTimeout(timer.current);
    const box = panel.current!.getBoundingClientRect(), dot = el.getBoundingClientRect(), wide = Math.min(300, box.width - 16), tall = 50 + marks.length * 60, below = innerHeight - dot.bottom - 24, above = dot.top - 72, up = tall > below && above > below;
    // It opens to the side with more room, and what does not fit there scrolls inside it.
    setOpen({ key, title, marks, held, up, most: Math.max(150, up ? above : below), left: Math.max(8, Math.min(dot.left + dot.width / 2 - box.left - 32, box.width - wide - 8)), at: up ? box.bottom - dot.top + 8 : dot.bottom - box.top + 8 });
  };
  // The card stays while the pointer goes from the dot to it.
  const leave = () => { clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen((was) => was?.held ? was : null), 160); }, stay = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  const key = open?.key, held = open?.held;
  useEffect(() => { if (!key) return;
    const away = (e: Event) => { if (held && !(e.target as Element).closest(".cal-card, .cal-day.on")) setOpen(null); }, esc = (e: globalThis.KeyboardEvent) => { if (e.key !== "Escape") return; setOpen(null); document.getElementById("cal-" + key)?.focus(); };
    addEventListener("pointerdown", away); addEventListener("keydown", esc); return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", esc); }; }, [key, held]);
  const walk = (e: KeyboardEvent, from: string) => { const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0, next = stops[stops.indexOf(from) + step];
    if (!step) return; e.preventDefault(); if (next) document.getElementById("cal-" + next)?.focus(); };
  // What every dot that opens a card does: pointing or the keyboard shows it, and a press holds it open.
  const opens = (at: string, title: string, marks: Mark[]) => ({ id: "cal-" + at, tabIndex: at === stopAt ? 0 : -1, "aria-expanded": open?.key === at, "aria-controls": open?.key === at ? "cal-card" : undefined,
    "aria-label": [title, ...marks.map((mark) => kindNames[mark.kind] + ", " + nameOf(mark.name) + (mark.count > 1 ? ", " + mark.count : ""))].join(", "),
    onMouseEnter: (e: MouseEvent) => { if (!open?.held) show(e.currentTarget, at, title, marks, false); }, onMouseLeave: leave,
    onFocus: (e: FocusEvent) => { setStop(at); if (!open?.held) show(e.currentTarget, at, title, marks, false); }, onBlur: leave,
    onClick: (e: MouseEvent) => open?.held && open.key === at ? setOpen(null) : show(e.currentTarget, at, title, marks, true), onKeyDown: (e: KeyboardEvent) => { const first = e.key === "Tab" && !e.shiftKey && open?.key === at ? panel.current?.querySelector<HTMLElement>(".cal-line") : null; if (first) { e.preventDefault(); first.focus(); } else walk(e, at); } });
  // Tab goes from a day into its card, and back from the card's first line to the day.
  const within = (e: KeyboardEvent) => { if (e.key === "Tab" && e.shiftKey && e.target === e.currentTarget.querySelector(".cal-line")) { e.preventDefault(); document.getElementById("cal-" + open?.key)?.focus(); } };
  const today = all.day;
  return <div className={"cal ov-page" + (level > 0 ? " short" : "") + (one && level >= 3 ? " tight" : "") + (drawn ? "" : " settling")} ref={page}>
    {!all.built.events.some((e) => e.start) ? <section className="ov-panel cal-none"><h2>Nothing Here Yet</h2><Button primary icon="plus" onPress={() => openPopup("addData", {})}>Add Data</Button></section> : <>
      <Top title={<>{count > 0 && <>{count} {count === 1 ? "Day" : "Days"} of Care </>}{back ? (count ? /^\d+$/.test(range) ? "in " : "From " : "") + range : count ? "in the Last 12 Months" : "The Last 12 Months"}</>} flows={flows} every={every} steady={steady} space={level < 0 ? 1 : level >= 2 ? -1 : 0} names={names} pointed={pointed} picked={picked} onPoint={setPointed} onPick={(to) => { setOpen(null); setChosen(to); }} />
      <div className="cal-body">
        <section className="ov-panel cal-year" ref={panel} aria-label={back ? range : "The last 12 months"}>
          <Months months={months} today={today} less={Math.max(0, level - 2)} roomy={level === -1} rows={level <= -2} one={one} day={(day) => { const marks = seen(day.marks); return marks.length ? <button key={day.key} type="button" className={"cal-day on" + (day.key === today ? " today" : "") + dim(marks)} {...opens(day.key, dayName(day.key), marks)}><Dot /></button> : null; }} />
          {open && <div id="cal-card" className={"cal-card" + (open.up ? " up" : "") + (open.held ? " held" : "")} role="group" aria-label={open.title} style={{ left: open.left, maxHeight: open.most, ...(open.up ? { bottom: open.at } : { top: open.at }) }} onMouseEnter={stay} onMouseLeave={leave} onFocus={stay} onBlur={leave} onKeyDown={within}>
            <h3>{open.title}</h3><ul>{open.marks.map((mark) => <li key={mark.id}><button type="button" className={"cal-line k-" + mark.kind} onClick={() => showVisit(mark.open)}>
              <i><Icon name={looks[mark.kind]} size={13} /></i><span><b>{named(mark)}</b>{mark.sub.length > 0 && <small className="pieces">{mark.sub.map((one) => <span key={one}>{shown(one)}</span>)}</small>}</span><Icon name="next" size={14} /></button></li>)}</ul></div>}
        </section>
      </div>
      <div ref={foot} className="cal-foot"><Through days={days} today={today} back={back} onMove={turn} /></div></>}
  </div>;
}
// While the records open: the mark at work, after a moment, where the headline will be. Never a calendar, because its days would change size when the year arrives.
function Loading() { return <div className="cal ov-page cal-wait" aria-busy="true" aria-label="Loading"><Logo size={44} running /></div>; }
export function OverviewPage() { const { all, error } = useAll(); return all ? <Calendar all={all} /> : error ? <Opening error={error} /> : <Loading />; }
