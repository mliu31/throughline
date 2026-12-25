// Problem Suggestions: what still waits for the patient's answer, and nothing else. First the things that happened with a suggested problem,
// in the order the person reads in: the date, then who and where on one line with the kind of care under it, then the problem tags in their own column at the right.
// Under them, in a box of their own, the visits that wait only for their kind of care. An answer already given is changed where the thing is: on its stop of a Whole Story.
// A row opens in its place: what was said on the left and its records on the right, with Link a Record under them.
// The problem tags are one component everywhere (`TagLine`): a suggestion is pressed to confirm it and its X keeps it off, and one with none has "Tag a Problem".
// The kind of care is words, never a tag, so the two are told apart at a glance. One nobody named has "Add Specialty", once for each person,
// and one the patient named has a pencil.
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { titleCase } from "../../../../shared/words.js";
import { api } from "../../lib/api.ts";
import { loadEvents, reload, useDb } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import { Caret, Icon } from "../../ui/Icon.tsx";
import { Button } from "../../ui/parts.tsx";
import { failure, openPopup } from "../../ui/popup.tsx";
import { openNodes } from "../map/popups.tsx";
import { looks } from "../map/words.ts";
import { arrived, arriving } from "../../nav.ts";
import type { All } from "../overview/parts.tsx";
import { sortedBy, type Care, type Seen } from "../specialty/care.ts";
import { CareMenu } from "../specialty/CareMenu.tsx";
import { aboutEntries, answersFor, type Guess } from "../timeline/about.ts";
import { Entries } from "../timeline/context.ts";
import { entryOf } from "../timeline/entries.ts";
import { OpenEntry } from "../timeline/OpenEntry.tsx";
import { rows as places, setPanel, usePanel } from "../timeline/panels.ts";
import { ProblemTag, TagLine } from "../timeline/TagLine.tsx";
import { oneSource } from "../timeline/timeline.ts";
import { useArriving } from "../timeline/useArriving.ts";
import { useListed } from "../timeline/useListed.ts";
import { firstsOf, placesOf, rowsOf, same, waitingOf, yearOf, type Row } from "./confirm.ts";
import { inOrder, oldest, Order } from "./parts.tsx";

export type Reply = (guess: Guess, row: Row, yes: boolean) => void;
// The kind of care on one row, as words: its name, the dropdown to say it, or the patient's own with a pencil. `first` is the person's first row, the only one that asks.
export function Spec({ row, groups, first }: { row: Row; groups: Care[]; first: boolean }) {
  const button = useRef<HTMLButtonElement>(null), near = useRef<HTMLElement | null>(null), [menu, setMenu] = useState(false), who: Seen | undefined = row.seen ?? (first ? row.told : undefined);
  // An answer can take the row off the list. The person is then on the row that was next to it, or on the switch above the list.
  const open = () => { const li = button.current?.closest("li"); near.current = (li?.nextElementSibling ?? li?.previousElementSibling)?.querySelector<HTMLElement>(".cf-title") ?? null; setMenu(true); };
  const stay = () => (button.current?.isConnected ? button.current : near.current?.isConnected ? near.current : document.querySelector<HTMLElement>(".wh-back"))?.focus({ preventScroll: true });
  const name = <><Icon name={looks.visit} size={13} />{shown(row.care)}</>, opens = { ref: button, "aria-haspopup": true, "aria-expanded": menu, onClick: open } as const;
  if (!who) return row.care ? <span className="cf-spec">{name}</span> : null;
  if (row.seen && !first) return null;
  return <>{row.seen ? <button type="button" className="cf-spec ask" aria-label={"Add Specialty for " + who.name} {...opens}><Icon name={looks.visit} size={13} />Add Specialty<Caret /></button>
      : <span className="cf-spec">{name}<button type="button" className="iconbtn" title="Edit" aria-label={"Edit " + who.name + "’s Specialty"} {...opens}><Icon name="pen" size={15} /></button></span>}
    {menu && <CareMenu start button={button} groups={groups} now={who.specialty} onPick={async (value) => { await api("answer", { kind: "specialty", evidence: who.evidence, value }); await loadEvents(); }} onClose={() => { setMenu(false); stay(); }} />}</>;
}
// The same tags as everywhere. A suggestion on something with no saved visit gets the same two presses here, which the shared line leaves out.
export const Tagged = ({ row, reply, inside }: { row: Row; reply: Reply; inside: boolean }) => row.entry.visits.length || !row.tags.guesses.length ? <TagLine id={row.entry.id} tags={row.tags.tags} guesses={row.tags.guesses} inside={inside} />
  : <>{row.tags.tags.map((tag) => <ProblemTag key={tag.id} title={tag.title} />)}{row.tags.guesses.map((guess) => <span key={guess.id} className="tag suggestion">
      <button type="button" aria-label={"Tag this " + guess.title} onClick={() => reply(guess, row, true)}><Icon name="tag" size={13} /><span>{shown(titleCase(guess.title))}</span></button>
      <button type="button" title="Not This" aria-label={"Not " + guess.title} onClick={() => reply(guess, row, false)}><Icon name="close" size={12} /></button></span>)}</>;
// One thing that happened: when; who and where on one line, with the kind of care under it; and its problem tags at the right.
// A note the patient wrote opens as its own record. Anything else opens under its row.
function Line({ row, groups, reply, first, glow }: { row: Row; groups: Care[]; reply: Reply; first: boolean; glow: boolean }) {
  const { entry, card } = row, note = entry.kind === "note" ? entry.records[0]?.id ?? "" : "", open = usePanel(entry.id) && !note, care = row.seen ? first : !!row.care && !same(row.care, card.title);
  const press = () => note ? openPopup("record", { id: note }) : setPanel(entry.id, !open);
  // A press anywhere on the row is a press on its name, but not on what the row holds: a tag, a menu, the opened entry, or words being selected.
  const onRow = (e: MouseEvent<HTMLLIElement>) => { const on = e.target as Element; if (e.currentTarget.contains(on) && !on.closest("button, a, input, select, textarea, .cf-open") && !getSelection()?.toString()) press(); };
  return <li className={"cf-row" + (open ? " open" : "") + (glow ? " justadded" : "")} onClick={onRow}><span className="cf-when">{shown(card.when.join(" to "))}</span>
    <span className="cf-what"><span className="cf-who"><button type="button" className="cf-title" ref={places.mark(entry.id)} aria-expanded={note ? undefined : open} onClick={press}><strong>{shown(card.title)}</strong></button>{placesOf(row).map((one) => <small key={one}>{shown(one)}</small>)}</span>
      {care && <span className="cf-cell"><Spec row={row} groups={groups} first={first} /></span>}</span>
    <span className="cf-tags"><Tagged row={row} reply={reply} inside={open} /></span>
    {open && <div className="cf-open"><OpenEntry id={entry.id} /></div>}</li>;
}

// Every row of Problem Suggestions, and the ones that still wait. My Health's first page asks too, so the way here is there whenever a row is.
export function useRows(all: All) {
  const db = useDb(), { all: listed, events } = useListed();
  const about = useMemo(() => aboutEntries(db, listed.entries, events), [db, listed, events]);
  const sorted = useMemo(() => sortedBy(all.built.events.filter((e) => e.start <= all.day), all.nodes), [all]), single = useMemo(() => oneSource(db.nodes), [db.nodes]);
  const rows = useMemo(() => rowsOf(listed.entries, about.of, sorted, single), [listed, about, sorted, single]), waiting = useMemo(() => waitingOf(rows), [rows]);
  return { db, listed, events, about, sorted, rows, waiting };
}
// A press on a suggestion, or its X, where the shared line has no press. A problem the records name is taken or turned down whole.
// One answer at a time for each suggestion, and a save that fails says so.
export function useReply(events: ReturnType<typeof useListed>["events"]): Reply {
  const busy = useRef(new Set<string>());
  return (guess, row, yes) => void (async () => { const key = row.entry.id + "\n" + guess.title; if (!events || busy.current.has(key)) return;
    busy.current.add(key);
    try {
      if (guess.look === "found") await api("found-problem", { id: guess.id, yes });
      else for (const [path, body] of answersFor(row.entry, { suggested: guess.title, yes }, guess.look === "mine" ? guess.id : "", events.links)) await api(path, body);
      await loadEvents(); await reload();
    } catch (error) { failure(error); }
    busy.current.delete(key); })();
}
export function ConfirmPage({ all, onBack }: { all: All; onBack?: (() => void) | undefined }) {
  const { listed, events, about, sorted, rows } = useRows(all), reply = useReply(events);
  const held = useMemo(() => ({ entries: new Map(listed.entries.map((entry) => [entry.id, entry])), about: about.of }), [listed, about]);
  // The rows come the oldest first, and are read in the order the person chose.
  const [old] = oldest.use(), ordered = useMemo(() => inOrder([...rows].reverse(), old), [rows, old]), { suggested, unnamed } = useMemo(() => waitingOf(ordered), [ordered]);
  const asked = firstsOf(ordered, (row) => row.seen), told = firstsOf(ordered, (row) => row.told);
  const glow = useArriving(listed.entries, [], true, () => {});
  // Someone came for one thing that happened and it waits for nothing, so it is on neither list: its records open over the page.
  const [coming] = arriving.use(), sought = coming?.page === "/health" ? coming.ids[0] ?? "" : "";
  useEffect(() => { const entry = sought ? entryOf(listed.entries, sought) : undefined; if (!entry || [...suggested, ...unnamed].some((row) => row.entry === entry)) return;
    arrived(); if (entry.records.length) openNodes(rows.find((row) => row.entry === entry)?.card.title ?? "Records", entry.records.map((n) => n.id)); }, [sought]); // eslint-disable-line react-hooks/exhaustive-deps
  // Rows under the year they are in.
  const lines = (of: Row[]) => { let year = ""; return of.flatMap((row) => { const y = yearOf(row), head = y !== year ? [<li key={"y" + y} className="cf-year">{y}</li>] : []; year = y;
    return [...head, <Line key={row.entry.id} row={row} groups={sorted.groups} reply={reply} first={asked.has(row) || told.has(row)} glow={glow === row.entry.id} />]; }); };
  const back = onBack && <button type="button" className="textbtn wh-back" onClick={onBack}><Icon name="back" size={15} />Back</button>;
  if (!rows.length) return <div className="wh cf">{back && <div className="wh-head">{back}</div>}<section className="hm-card hm-empty"><h2>Nothing Here Yet</h2><Button primary icon="plus" onPress={() => openPopup("addData", {})}>Add Data</Button></section></div>;
  return <Entries.Provider value={held}><div className="wh cf" data-waiting={suggested.length} data-rows={rows.length}>
    {/* With no suggestion left, the page is the visits that wait for their kind of care, and says so once, as its title. */}
    <div className="wh-head">{back}<div className="wh-title cf-title-row"><h2>{suggested.length ? `Problem Suggestions (${suggested.length})` : unnamed.length ? "No Specialty Named" : "Problem Suggestions"}</h2>{suggested.length + unnamed.length > 1 && <Order />}</div></div>
    {suggested.length > 0 ? <section className="ov-panel cf-panel"><ol className="cf-list">{lines(suggested)}</ol></section>
      : !unnamed.length && <section className="ov-panel cf-done"><h3>Nothing Left to Confirm</h3></section>}
    {/* A visit that waits only for its kind of care is no suggestion, so it is not counted as one: it waits under its own heading.
        The heading has no number, because a row above with a suggestion can ask for its kind of care too. */}
    {unnamed.length > 0 && <section className="ov-panel cf-panel">{suggested.length > 0 && <h3 className="cf-head">No Specialty Named</h3>}<ol className="cf-list">{lines(unnamed)}</ol></section>}
  </div></Entries.Provider>;
}
