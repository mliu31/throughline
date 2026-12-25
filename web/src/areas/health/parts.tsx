// What My Health's pages share: one thread's line of time, the row of years, a stop on a line, the patient's questions, and the one question about a problem the records name.
import { useEffect, useState } from "react";
import { api } from "../../lib/api.ts";
import { loadEvents, makeMemory, reload } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import { go, setSearch } from "../../nav.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Found } from "../map/Checks.tsx";
import { looks, once } from "../map/words.ts";
import { monthName } from "../overview/calendar.ts";
import { rowsOf, useWidth, type All } from "../overview/parts.tsx";
import { questionsOf } from "../report/own.ts";
import { wordsOf } from "../report/words.ts";
import { cut, kindWords, type Parts, type Stop } from "./stops.ts";
import { agoOf, monthAt, partOf, yearsOf, type Thread, type Threads } from "./threads.ts";

const pct = (part: number) => part * 100 + "%";
// Something that happened, on its way to its stop of a Whole Story: the thread's key and what to open there.
export const landing = makeMemory<{ key: string; open: string } | null>(null);
// The order every list of what happened is read in: the newest first until the person says otherwise. It is theirs, so it stays as it was left,
// and it is the same on every list. One button says the order and turns it round.
const kept = (() => { try { return localStorage.getItem("order") === "oldest"; } catch { return false; } })();
export const oldest = makeMemory(kept);
export const inOrder = <T,>(newestFirst: T[], old: boolean) => old ? [...newestFirst].reverse() : newestFirst;
export function Order() {
  const [old, setOld] = oldest.use();
  return <button type="button" className="textbtn th-order" aria-label={old ? "Oldest First" : "Newest First"} onClick={() => { setOld(!old); try { localStorage.setItem("order", old ? "newest" : "oldest"); } catch { /* it holds for this visit */ } }}><Icon name="sort" size={15} /><span>{old ? "Oldest First" : "Newest First"}</span></button>;
}
const newest = <T extends { start: string }>(rows: T[]) => [...rows].sort((a, b) => b.start.localeCompare(a.start));
// What the fixed rules already know of one thread, gathered for its stops: the problem's sheet, the patient's questions and what they asked in their notes.
// A kind of care has no sheet and no questions.
export function partsOf(thread: Thread, all: All): Parts {
  const sheet = thread.kind === "care" ? undefined : all.sheets.get(thread.id), last = thread.kind === "mine" ? all.askedOf(thread.id) : null, open = (last?.asked ?? []).filter((one) => !one.answer);
  return { day: all.day, called: newest(rowsOf(sheet, "thought").filter((row) => row.name)), results: newest(rowsOf(sheet, "results").filter((row) => row.name)), events: newest(thread.events.filter((e) => e.kind !== "explanation")),
    asking: thread.kind === "mine" ? questionsOf(wordsOf(thread.id)) : [], asked: last && open.length ? { when: last.when, open } : null };
}

// One thread on the even line of time: a band from its first day to its last, and a line for each day
// with something on it. One that someone is looking after now runs to today and ends in a dot.
export function Line({ thread, threads }: { thread: Thread; threads: Threads }) {
  const at = (day: string) => partOf(day, threads), now = thread.state === "now", end = now ? threads.today : thread.last;
  return <span className={"th-line " + thread.kind + " " + thread.state} aria-hidden="true">
    {thread.first && <i className="life" style={{ left: pct(at(thread.first)), right: pct(1 - at(end)) }} />}
    {thread.days.map((day) => <i key={day} className="day" style={{ left: pct(at(day)) }} />)}
    {now && <i className="alive" />}</span>;
}
// The years under the lines, quiet until asked: the first year, a few between and "Today", with a faint mark where the others begin.
// Pointing anywhere along the lines drops one thin line through them and names the month under it. A finger does the same when it is pressed and held, then slid:
// on a phone that is all there is, and nothing is written at rest. The lines it falls through are the ones inside the nearest `data-years`.
const half = 38;
export function Years({ threads }: { threads: Threads }) {
  const { box, width } = useWidth(), [at, setAt] = useState<{ x: number; tall: number } | null>(null);
  useEffect(() => { const el = box.current, root = el?.closest<HTMLElement>("[data-years]"); if (!el || !root) return;
    let hold = 0, held = false, slid = false;
    const rest = () => setAt(null);
    // Once a month is asked for the foot stays in view, so the line is measured again where the foot then stands.
    const tall = () => Math.max(0, el.getBoundingClientRect().top - (root.querySelector(".th-line")?.getBoundingClientRect().top ?? 0) + 10);
    const place = (e: PointerEvent) => { const b = el.getBoundingClientRect(), x = e.clientX - b.left;
      // The way to Problem Suggestions and the headings are on no line of time.
      if (x < -6 || x > b.width + 6 || (e.target as Element | null)?.closest?.(".th-ask, h2")) rest(); else { setAt({ x: Math.max(0, Math.min(b.width, x)), tall: tall() }); requestAnimationFrame(() => setAt((was) => was && { ...was, tall: tall() })); } };
    const move = (e: PointerEvent) => { if (e.pointerType !== "touch" || held) place(e); };
    // A press that stays is a hold. A finger that moves down the page first is scrolling, and the browser says so.
    const down = (e: PointerEvent) => { if (e.pointerType !== "touch") return; clearTimeout(hold); slid = false; hold = window.setTimeout(() => { held = slid = true; place(e); }, 220); };
    const up = (e: PointerEvent) => { if (e.pointerType !== "touch") return; clearTimeout(hold); held = false; rest(); };
    const leave = (e: PointerEvent) => { if (e.pointerType !== "touch") rest(); };
    // Letting go after a hold presses nothing.
    const click = (e: MouseEvent) => { if (!slid) return; slid = false; e.stopPropagation(); e.preventDefault(); };
    const menu = (e: Event) => { if (held) e.preventDefault(); };
    root.addEventListener("pointermove", move); root.addEventListener("pointerdown", down); root.addEventListener("pointerup", up); root.addEventListener("pointercancel", up);
    root.addEventListener("pointerleave", leave); root.addEventListener("click", click, true); root.addEventListener("contextmenu", menu);
    return () => { clearTimeout(hold); root.removeEventListener("pointermove", move); root.removeEventListener("pointerdown", down); root.removeEventListener("pointerup", up); root.removeEventListener("pointercancel", up);
      root.removeEventListener("pointerleave", leave); root.removeEventListener("click", click, true); root.removeEventListener("contextmenu", menu); }; }, [box]);
  // The month stands under the line, and stays inside the row. Whatever it stands over steps aside.
  const mid = at ? Math.max(half, Math.min(width - half, at.x)) : 0, under = (from: number, to: number) => !!at && to > mid - half - 8 && from < mid + half + 8 ? "under" : undefined;
  const month = at ? monthAt(width ? at.x / width : 0, threads) : "";
  return <div ref={box} className={"th-years" + (at ? " asked" : "")} aria-hidden="true">
    {yearsOf(width, threads).map(({ year, part, said, mark }) => said ? <b key={year} className={under(part * width, part * width + 34)} style={{ left: pct(part) }}>{year}</b> : mark ? <u key={year} className={under(part * width, part * width)} style={{ left: pct(part) }} /> : null)}
    <b className={"today" + (under(width - 42, width) ? " under" : "")}>Today</b>
    {at && <><i className="th-hair" style={{ left: at.x, height: at.tall }} /><b className="said" style={{ left: mid }}>{monthName(month, "short") + " " + month.slice(0, 4)}</b></>}</div>;
}
// Where a row stands, at its end: "Now" while someone is looking after it, else how long ago it was last looked at.
// A resolved problem says the years it ran, to the year the patient said it was over.
export const Stand = ({ thread, threads }: { thread: Thread; threads: Threads }) => <span className="th-stand">{thread.resolved ? [...new Set([thread.first.slice(0, 4) || thread.resolved.slice(0, 4), thread.resolved.slice(0, 4)])].join(" to ")
  : thread.state === "now" ? "Now" : shown(agoOf(thread, threads.today))}</span>;

const sub = (...words: string[]) => <small className="pieces">{words.filter(Boolean).map((one) => <span key={one}>{shown(one)}</span>)}</small>;
// One stop: when and its kind, then what, who, and the words that came of it. `onOpen` is what a press does, where it does anything,
// and `open` says whether the stop is opened under itself, where it can be. With `dated` off the date is drawn by whoever draws the stop,
// in a column of its own, and the kind stands beside the name.
// A word with a hyphen in it ("X-Ray") stays on one line.
const tied = (name: string) => name.split(/(\S*\p{L}-\p{L}\S*)/u).map((part, n) => n % 2 ? <span key={n} className="pn-tied">{part}</span> : part);
export function StopNode({ s, onOpen, open, dated = true }: { s: Stop; onOpen?: (() => void) | undefined; open?: boolean | undefined; dated?: boolean }) {
  const named = kindWords[s.kind], kind = named !== s.what && named;
  const body = <>{dated ? <><span className="pn-when"><time>{shown(once(s.when))}</time>{kind && <small>{kind}</small>}</span><strong>{tied(shown(s.what))}</strong></> : <span className="pn-head"><strong>{tied(shown(s.what))}</strong>{kind && <small>{kind}</small>}</span>}{s.who.length > 0 && sub(...s.who)}{s.also && <small className="pn-also">{shown(s.also)}</small>}
    {s.words && <span className="pn-words">{s.from && <small>{s.from}</small>}{s.quoted ? <q>{s.whole ? s.words : cut(s.words)}</q> : s.whole ? s.words : cut(s.words)}</span>}</>;
  return onOpen ? <button type="button" className={"pn-node k-" + s.kind} aria-expanded={open} onClick={onOpen}>{body}<Icon name="next" size={15} /></button> : <div className={"pn-node k-" + s.kind}>{body}</div>;
}
export const StopMark = ({ kind }: { kind: string }) => <i className="pn-mark"><Icon name={(looks as Record<string, string>)[kind] ?? "note"} size={12} /></i>;

// The patient's questions about a problem: the ones for their report, then what they asked in their notes and nobody answered. A question is added on the report.
export const asks = (p: Parts) => p.asking.length > 0 || !!p.asked;
export const Asks = ({ thread, p }: { thread: Thread; p: Parts }) => <>{p.asking.slice(0, 3).map((one) => <span key={one}>{shown(one)}</span>)}{p.asked && p.asked.open.slice(0, 2).map((one) => <span key={one.question} className="op-one"><span>{shown(one.question)}</span>{sub("Asked " + p.asked!.when)}</span>)}
  {thread.kind === "mine" && <button type="button" className="textbtn ov-add" onClick={() => go("/report", { problem: thread.id }, { step: true })}><Icon name="plus" size={15} />Add a Question</button>}</>;

// A problem the records name waits for one answer, on its Whole Story. Yes makes it the patient's own, and the story stays open under its new id.
// No takes it away, and the page goes back to Problem Suggestions.
export function Ask({ thread }: { thread: Thread }) {
  const answer = async (yes: boolean) => { const { problem: mine } = await api("found-problem", { id: thread.id, yes }); await loadEvents(); void reload(); await setSearch("/health", mine ? { show: "story", pick: mine } : { show: "confirm", pick: undefined }); };
  return <div className="pn-ask"><Found key={thread.key} onAnswer={answer} /></div>;
}
