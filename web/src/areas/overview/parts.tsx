// What the Overview and one problem's page in My Health share: what is next, who was seen and how it went, all worked out from the events.
import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { titleCase } from "../../../../shared/words.js";
import { changed, loadEvents, nodeOf, useDb, useEvents } from "../../lib/store.ts";
import { shown, today } from "../../lib/text.ts";
import type { HealthEvent, RecordNode } from "../../lib/types.ts";
import { showVisit } from "../../nav.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Button } from "../../ui/parts.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { charted } from "../map/records.ts";
import { questionsOf } from "../report/own.ts";
import { sheetOf, type Row, type Sheet } from "../report/sheet.ts";
import { wordsOf } from "../report/words.ts";
import { agoWords, askedIn, loopsOf, passageOf, rangeWords, sentences, spanOf, standingOf, type Asked, type Loop, type Standing } from "./standing.ts";
import "./overview.css";

const own = new Set(["my-history", "my-words", "my-note", "my-appointment"]);
export const went = { yes: "Helped", little: "Helped a Little", no: "Didn’t Help" };
// The patient's own answer to "Would you go back?". It is theirs alone, and never goes in a report.
export const returns = { yes: "Would Go Back", no: "Wouldn’t Go Back" };
export const nameOf = (title: string) => shown(titleCase(title));
export const rowsOf = (sheet: Sheet | undefined, part: string): Row[] => sheet?.parts.find((one) => one.id === part)?.rows ?? [];

export function useAll() {
  const db = useDb(), { events: built, error } = useEvents(), day = today();
  const all = useMemo(() => {
    if (!built) return null;
    const notesOf = (e: HealthEvent) => e.records.flatMap((r) => built.records.find((x) => x.id === r)?.nodes ?? []).map((id) => nodeOf(id, db)).filter((n): n is RecordNode => n?.kind === "note");
    const texts = (e: HealthEvent) => [...e.evidence.filter((x) => x.said).map((x) => ({ text: x.said, own: own.has(x.rule) })), ...(e.visits ?? []).map((v) => ({ text: db.visitStories?.[v]?.treatment ?? "", own: false })), ...notesOf(e).map((n) => ({ text: n.text, own: true }))];
    // The newest of the patient's own notes about a problem with something filed under "Questions".
    const askedOf = (problem: string): { title: string; when: string; asked: Asked[] } | null => {
      const notes = charted(built, problem).flatMap(notesOf).filter((n) => n.text.includes("?")).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
      for (const n of notes) { const asked = askedIn(n.text); if (asked.length) return { title: n.title, when: n.when || (n.date ? rangeWords(n.date, n.date) : ""), asked }; }
      return null;
    };
    // What the patient wrote next about a stretch of care, in the newest of their notes that tells of it, up to where the next one starts.
    const fuller = (e: HealthEvent) => { const notes = notesOf(e).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
      for (const { quote } of e.evidence.filter((x) => own.has(x.rule) && x.quote)) for (const n of notes) { const line = n.text.split(/\r?\n/).find((one) => one.includes(quote)); if (!line) continue;
        const rest = sentences(line.slice(line.indexOf(quote) + quote.length)), stop = rest.findIndex((one) => /^(?:Saw|Seeing|Rolled|Started)\b/.test(one)); return stop < 0 ? rest : rest.slice(0, stop); }
      return []; };
    // Where in the patient's own note something was written: the lines around it, and the note to open.
    const written = (loop: Loop) => { const e = built.events.find((one) => one.id === loop.open);
      for (const n of e ? notesOf(e) : []) { const found = passageOf(n.text, loop.quote); if (found) return { ...found, note: n.id, title: n.title }; }
      return null; };
    const problems = built.problems.map((p) => standingOf(built, p.id, day, fuller)).sort((a, b) => Number(a.found) - Number(b.found) || (b.last?.start ?? "").localeCompare(a.last?.start ?? ""));
    return { built, day, problems, loops: loopsOf(built, texts, day), rolling: spanOf(built, db.nodes, day), nodes: db.nodes,
      sheets: new Map(built.problems.map((p) => [p.id, sheetOf(built, p.id)])), askedOf, written };
  }, [built, db, day]);
  return { all, error };
}
export type All = NonNullable<ReturnType<typeof useAll>["all"]>;
// What was advised and has not happened. What is late says so in warm yellow, and nothing else is colored.
export const Due = ({ loop }: { loop: Loop }) => loop.due ? <em className={"ov-due" + (loop.late ? " late" : "")}>{(loop.late ? "Was Due " : "Due ") + loop.due}</em> : null;
// One from a clinician opens the visit it was said at. One the patient wrote down opens in place, on the lines of their note it is in.
// `brief` is for a small card: which problem it is about and when it was said, in place of the words.
export function LoopRow({ loop, all, tag, brief }: { loop: Loop; all: All; tag?: boolean; brief?: boolean }) {
  const problem = all.problems.find((p) => p.id === loop.problem), [open, setOpen] = useState(false), note = loop.own ? all.written(loop) : null;
  return <li><button type="button" className="ov-row" aria-expanded={note ? open : undefined} onClick={() => note ? setOpen(!open) : showVisit(loop.open)}>
    <span className="ov-main"><strong>{shown(loop.title)}</strong><small className="pieces">{brief ? problem && <span>{nameOf(problem.title)}</span> : <><span>“{shown(loop.quote)}”</span>{loop.from.map((one) => <span key={one}>{shown(one)}</span>)}</>}<span>{loop.when}</span></small></span>
    {((tag && problem) || loop.due) && <span className="ov-tags">{tag && problem && <em className="ov-tag">{nameOf(problem.title)}</em>}<Due loop={loop} /></span>}<Icon name={note ? "down" : "next"} size={15} /></button>
    {note && open && <div className="ov-passage"><p>{note.lines.map((line, i) => <span key={i} className={i === note.at ? "at" : undefined}>{shown(line)}</span>)}</p>
      <button type="button" className="textbtn" onClick={() => openPopup("record", { id: note.note })}>{shown(note.title)}</button></div>}</li>;
}
// The chart of My Health, as it is today, drawn in place.
export function useWidth() {
  const box = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0);
  useLayoutEffect(() => { const el = box.current; if (!el) return; const fit = () => setWidth(el.clientWidth); fit(); const watch = new ResizeObserver(fit); watch.observe(el); return () => watch.disconnect(); }, []);
  return { box, width };
}
// One problem: how long it has been going on, and how long since anyone was seen for it.
export const Since = ({ s }: { s: Standing }) => s.since && <small className="pieces ov-since"><span>Since {s.since}</span>{!s.seeing.length && s.quiet >= 0 && <span>Last Seen {agoWords(s.quiet)} Ago</span>}</small>;
export const Latest = ({ row }: { row: Row | undefined }) => row?.words ? <section className="ov-panel ov-latest" aria-label="Latest result"><h2>Latest Result</h2><p className="pieces">{row.name && <b>{row.name}</b>}{row.when && <span>{row.when}</span>}{row.by && <span>{row.by}</span>}</p><blockquote>{row.words}</blockquote></section> : null;
// With no explanation on the problem, what a clinician said they thought it was, in their words.
export const Called = ({ rows, s }: { rows: Row[]; s: Standing }) => { const thought = rows.length ? [] : s.episodes.filter((ep) => ep.thought);
  return rows.length || thought.length ? <section className="ov-panel ov-after" aria-label="What it’s been called"><h2>What It’s Been Called{rows.length ? " (" + rows.length + ")" : ""}</h2><ul className="ov-list ov-plain">
    {rows.map((row) => <li key={row.id}><time>{row.when}</time><span className="ov-main"><strong>{row.name}</strong><small>{row.by}</small></span></li>)}
    {thought.map((ep) => <li key={ep.id}><time>{shown(ep.when)}</time><span className="ov-main"><q>{shown(ep.thought)}</q><small>{shown(ep.name)}</small></span></li>)}</ul></section> : null; };
// What is next for one problem: what was advised and has not happened.
export function Waiting({ s, all }: { s: Standing; all: All }) {
  const loops = all.loops.filter((l) => l.problem === s.id);
  return <section className="ov-panel ov-plan ov-first" aria-label="Next"><h2>Next{loops.length ? " (" + loops.length + ")" : ""}</h2>
    {loops.length ? <ul className="ov-list">{loops.map((loop) => <LoopRow key={loop.id} loop={loop} all={all} />)}</ul> : <p className="ov-none">Nothing Waiting</p>}</section>;
}
// The questions kept for the next visit, and what was asked the last time, under "Questions" in the patient's own notes.
export function Questions({ s, all }: { s: Standing; all: All }) {
  const mine = questionsOf(wordsOf(s.id)), last = all.askedOf(s.id);
  return <section className="ov-panel ov-plan ov-after" aria-label="My questions"><h2>My Questions{mine.length ? " (" + mine.length + ")" : ""}</h2>
    <div className="ov-block">{mine.map((one) => <p key={one}>{one}</p>)}<Link to="/report" search={{ problem: s.id }} className="textbtn ov-add"><Icon name="plus" size={15} />Add a Question</Link></div>
    {last && <div className="ov-block"><h3>Asked {shown(last.when)}</h3><small>{shown(last.title)}</small>
      <dl className="ov-asked">{last.asked.slice(0, 6).map((one) => <div key={one.question}><dt>{one.question}</dt>{one.answer && <dd>{one.answer}</dd>}</div>)}</dl></div>}</section>;
}
export const Opening = (_: { error: unknown }) => <section className="hm-card hm-empty"><h2>Your Overview Didn’t Open</h2><Button onPress={() => { const ready = loadEvents(); changed(); return ready; }}>Try Again</Button></section>;
