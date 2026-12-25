import { useSearch } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useWrittenText } from "../../lib/files.ts";
import { changed, loadEvents, makeMemory, nodeOf, useDb, useEvents } from "../../lib/store.ts";
import { fmt, shown, today } from "../../lib/text.ts";
import type { EventProblem, Events, HealthEvent, RecordNode } from "../../lib/types.ts";
import { go, goBack, showProblem } from "../../nav.ts";
import { Button } from "../../ui/parts.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { Wait } from "../../ui/Wait.tsx";
import { openNodes } from "../map/popups.tsx";
import { charted, oneEach } from "../map/records.ts";
import { fitPages, fitParts, type Fitted, leftOut, type Pages } from "./fit.ts";
import { ageOn, personOf, type Word } from "./own.ts";
import { NextTop, type Piece, Pieces, Questions, Top } from "./Paper.tsx";
import { linksFor, shareWay, withWords } from "./share.ts";
import { conclusionOf, sheetOf, type Row } from "./sheet.ts";
import { saveOnLeaving, wordsOf, write } from "./words.ts";
import "./report.css";

const Back = ({ to }: { to?: string }) => <Button look="textbtn" icon="back" onPress={() => goBack(() => to ? showProblem(to) : go("/health"))}>My Health</Button>;
export function ReportPage() {
  const { problem: id = "" } = useSearch({ from: "/report" }), { events: built, error } = useEvents(), problem = built?.problems.find((p) => p.id === id);
  useEffect(saveOnLeaving, []);
  if (built && problem) return <Report key={id} built={built} problem={problem} />;
  return <><div className="rp-bar"><Back /></div>{!built && !error ? <Wait page label="Opening your report" />
    : <div className="rp-sheet rp-none">{built ? <h1>Choose a Problem in My Health</h1> : <><h1>Your Report Didn’t Open</h1><Button onPress={() => { const ready = loadEvents(); changed(); return ready; }}>Try Again</Button></>}</div>}</>;
}

// One or two pages, kept while the app is open.
const length = makeMemory<1 | 2>(1);
// A Letter page at 96 dots to the inch, inside half-inch margins, with a little kept back for a printer's own rounding.
const room = 942;
interface Cut { page: Fitted; pages: Pages }
const opening = (built: Events) => ({ name, records }: Pick<Row, "name" | "records">) => openNodes(name || "Records", oneEach(built, records, (id) => nodeOf(id)));

function Report({ built, problem }: { built: Events; problem: EventProblem }) {
  const db = useDb(), { id } = problem, words = wordsOf(id), [pages, setPages] = length.use();
  // A scan's report can arrive as a file of its own. It is read before anything is drawn, so the sheet never jumps.
  const reports = useMemo(() => new Map(charted(built, id).filter((e) => e.kind === "scan" && !e.evidence.some((x) => x.said)).map((e) => [e.id, e.records.flatMap((r) => built.records.find((x) => x.id === r)?.nodes ?? []).map((one) => nodeOf(one, db)).filter((n): n is RecordNode => n?.reportType === "imaging")])), [built, id, db]);
  const all = useMemo(() => [...reports.values()].flat(), [reports]), text = useWrittenText(all), ready = all.every((n) => text(n) !== undefined);
  const sheet = useMemo(() => sheetOf(built, id, (e: HealthEvent) => (reports.get(e.id) ?? []).map((n) => conclusionOf(text(n) ?? "")).find(Boolean) ?? ""), [built, id, reports, ready]); // eslint-disable-line
  const day = today(), { name: who, born } = personOf(db), name = [who, ageOn(born, day)].filter(Boolean).join(", "), prepared = fmt(day, true);

  // Every row is drawn once out of sight at the size it prints, and what fits is worked out from that.
  const box = useRef<HTMLDivElement>(null), [cut, setCut] = useState<Cut | null>(null);
  useLayoutEffect(() => {
    const at = box.current;
    if (!at) return;
    const tall = (el: Element | null | undefined) => el?.getBoundingClientRect().height ?? 0, rowsIn = (el: Element | null) => Object.fromEntries([...el?.querySelectorAll<HTMLElement>("[data-row]") ?? []].map((row) => [row.dataset.row!, tall(row)]));
    const [first, next] = at.querySelectorAll(".rp-sheet"), sections = [...first?.querySelectorAll<HTMLElement>("[data-part]") ?? []], questions = tall(first?.querySelector("[data-own=questions]"));
    const heads = Object.fromEntries(sections.map((section) => [section.dataset.part!, tall(section) - Object.values(rowsIn(section)).reduce((a, b) => a + b, 0)]));
    const pieces = { top: tall(first) - questions - sections.reduce((sum, section) => sum + tall(section), 0), heads, rows: rowsIn(first ?? null), more: tall(at.querySelector(".rp-sample")), questions, next: tall(next?.querySelector("header")) };
    const found = { page: fitParts(sheet.parts, pieces, room), pages: fitPages(sheet.parts, pieces, room) };
    setCut((was) => JSON.stringify(was) === JSON.stringify(found) ? was : found);
  }, [sheet, words, name, ready]);

  // When one page cannot hold the least there is to say, there are two, and nothing to choose.
  const offer = !!cut && !cut.page.whole && !cut.page.over, two = !!cut && (offer ? pages === 2 : cut.page.over && !cut.pages.over);
  // What was left out is said once, where that part ends. On the second page a part goes on under the same title.
  const pieces = (kept: Record<string, string[]>, after: Record<string, string[]> = {}, before: Record<string, string[]> = {}): Piece[] => sheet.parts.flatMap((part) => { const rows = part.rows.filter((row) => kept[part.id]?.includes(row.id)), on = [...before[part.id] ?? [], ...kept[part.id] ?? []];
    return rows.length ? [{ id: part.id, title: part.title, rows, more: after[part.id] ? "" : leftOut(part, part.rows.filter((row) => on.includes(row.id))) }] : []; });
  const first = !cut ? [] : two ? pieces(cut.pages.first, cut.pages.second) : pieces(cut.page.kept), second = two ? pieces(cut.pages.second, {}, cut.pages.first) : [];
  const way = shareWay(db.shareOnlyHere, linksFor(db, built.problems, id));
  const lines = (list: Piece[], next: boolean) => list.map(({ title, rows, more }) => ({ title, rows: rows.map(({ when, name, words, by, went }) => ({ when, name, words, by, went })), more, ...(next ? { next } : {}) }));
  const share = () => openPopup("share", { id, report: withWords({ title: sheet.title, name, prepared, doubt: sheet.doubt, parts: [...lines(first, false), ...lines(second, true)] }, words) });
  const top = { title: sheet.title, name, prepared, doubt: sheet.doubt, words }, onWrite = (word: Word, words: string) => write(id, word, words), questions = <Questions words={words} onWrite={onWrite} />;
  return <>
    <div className="rp-bar"><Back to={id} /><div>{offer && <div className="hm-seg" role="group" aria-label="Length">{([1, 2] as const).map((n) => <Button key={n} look="" aria-pressed={pages === n} onPress={() => setPages(n)}>{n === 1 ? "1 Page" : "2 Pages"}</Button>)}</div>}
      {way === "links" && <Button look="textbtn" onPress={share}>Shared Links</Button>}{way === "share" && <Button icon="share" disabled={!ready} onPress={share}>Share</Button>}<Button primary icon="print" disabled={!ready} onPress={() => window.print()}>Print</Button></div></div>
    {!ready || !cut ? <Wait page label="Opening your report" /> : <>
      <article className="rp-sheet"><Top {...top} onWrite={onWrite} /><Pieces pieces={first} onOpen={opening(built)} />{!two && questions}</article>
      {two && <article className="rp-sheet"><NextTop title={sheet.title} name={name} /><Pieces pieces={second} onOpen={opening(built)} />{questions}</article>}</>}
    {ready && <div className="rp-measure" ref={box} aria-hidden="true" inert><article className="rp-sheet"><Top {...top} /><Pieces pieces={sheet.parts.map((part) => ({ ...part, more: "" }))} /><Questions words={words} /></article>
      <div className="rp-sheet"><NextTop title={sheet.title} name={name} /><p className="rp-more rp-sample">{shown("and 12 earlier visits")}</p></div></div>}
  </>;
}
