// My Health, By Specialty: every kind of care on one line of time, the latest first. One opens as a problem does: its chart, and who was seen.
// What names no kind of care waits underneath for the patient to say, once for each person.
import { useRouterState } from "@tanstack/react-router";
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Popover } from "react-aria-components";
import { api } from "../../lib/api.ts";
import { changed, loadEvents } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import { go, type SpecialtySearch } from "../../nav.ts";
import { Caret, Icon } from "../../ui/Icon.tsx";
import { Button } from "../../ui/parts.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { Wait } from "../../ui/Wait.tsx";
import { ProblemPage } from "../map/Problem.tsx";
import type { Answer } from "../map/questions.ts";
import { useAll, useWidth, type All } from "../overview/parts.tsx";
import { standingOf } from "../overview/standing.ts";
import { chartedAs, offered, sortedBy, type Care, type Seen, type Sorted } from "./care.ts";
import "./specialty.css";

const save = async (body: Answer) => { await api("answer", body); await loadEvents(); };
const years = (days: string[]) => { const first = days[0]?.slice(0, 4), last = days.at(-1)?.slice(0, 4); return !first ? "" : first === last ? first : first + " to " + last; };

// Find a kind of care by typing, or add one in the patient's own words. The one already chosen is checked, and pressing it takes it back.
function CareMenu({ button, groups, now, onPick, onClose }: { button: RefObject<HTMLButtonElement | null>; groups: Care[]; now: string; onPick: (name: string) => Promise<void>; onClose: () => void }) {
  const names = useId(), [text, setText] = useState(""), [active, setActive] = useState(-1), [busy, setBusy] = useState(false), [error, setError] = useState(""), box = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null);
  // Eight from the edge of the page, not from under its scroll bar.
  const items = offered(groups, text), [edge] = useState(() => 8 + innerWidth - document.documentElement.clientWidth);
  useLayoutEffect(() => box.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => { list.current?.children[active]?.scrollIntoView({ block: "nearest" }); }, [active]);
  const choose = async (row: (typeof items)[number] | undefined) => {
    if (!row || busy) return;
    setBusy(true);
    try { await onPick(row.name === now ? "" : row.name); } catch (trouble) { setBusy(false); setError((trouble as Error).message); return; }
    onClose();
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step && !["Enter", "Tab", "Escape"].includes(e.key) || e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    if (step) { if (items.length) setActive(active < 0 && step < 0 ? items.length - 1 : (active + step + items.length) % items.length); }
    else if (e.key === "Enter") void choose(items[active]);
    else if (!busy) onClose();
  };
  return <Popover className="tagmenu" triggerRef={button} isOpen placement="bottom end" offset={4} containerPadding={edge} aria-label="Tag a Specialty" onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <input ref={box} type="text" role="combobox" aria-expanded aria-controls={names} aria-label="Specialty" aria-activedescendant={active < 0 ? undefined : names + active} aria-busy={busy || undefined} readOnly={busy}
      maxLength={60} autoComplete="off" placeholder="Find a Specialty" value={text} onKeyDown={keys} onChange={(e) => { setText(e.target.value); setActive(e.target.value.trim() ? 0 : -1); setError(""); }} />
    <p className="error" role="alert">{error}</p>
    <ul ref={list} className="vf-picklist" id={names} role="listbox" aria-label="Specialties" onMouseDown={(e) => e.preventDefault()}>
      {items.map((row, i) => <li key={row.add ? "add" : row.name} id={names + i} role="option" aria-selected={i === active} className={row.add ? "add" : undefined} onPointerMove={() => setActive(i)} onClick={() => choose(row)}>
        {row.add ? <><Icon name="plus" size={15} /><span>Add New Specialty</span></> : <><span>{shown(row.name)}</span>{row.name === now && <Icon name="check" size={15} />}</>}</li>)}</ul>
  </Popover>;
}
// Someone seen, and their kind of care: an empty tag to fill, or the patient's own with a pencil.
function Who({ row, groups }: { row: Seen; groups: Care[] }) {
  const button = useRef<HTMLButtonElement>(null), [open, setOpen] = useState(false), opens = { ref: button, "aria-haspopup": true, "aria-expanded": open, onClick: () => setOpen(true) } as const;
  return <li className="ov-row sp-who"><span className="ov-main"><strong>{shown(row.name)}</strong><small className="pieces">{[...row.what, ...row.places, years(row.events.map((e) => e.start).filter(Boolean).sort())].filter(Boolean).map((one) => <span key={one}>{shown(one)}</span>)}</small></span>
    {row.specialty ? <span className="tagend"><span className="tag problemtag"><Icon name="tag" size={13} /><span>{shown(row.specialty)}</span></span><button type="button" className="iconbtn" title="Edit" aria-label={"Edit " + row.name + "’s Specialty"} {...opens}><Icon name="pen" size={17} /></button></span>
      : <button type="button" className="tag emptytag" aria-label={"Tag a Specialty for " + row.name} {...opens}><Icon name="tag" size={13} />Tag a Specialty<Caret /></button>}
    {open && <CareMenu button={button} groups={groups} now={row.specialty} onPick={(value) => save({ kind: "specialty", evidence: row.evidence, value })} onClose={() => { setOpen(false); button.current?.focus({ preventScroll: true }); }} />}</li>;
}
// Every kind of care on the same line of time, from the first year there is to this one, with a mark for each thing.
function Everything({ sorted, today }: { sorted: Sorted; today: string }) {
  const { groups, open, mine } = sorted, { box, width } = useWidth();
  const from = +(groups.map((group) => group.first).filter(Boolean).sort()[0] ?? today).slice(0, 4), span = +today.slice(0, 4) - from + 1, step = [1, 2, 5, 10, 20].find((n) => width / span * n >= 38) ?? 50;
  const at = (day: string) => (+day.slice(0, 4) - from + ((+day.slice(5, 7) || 1) - 1) / 12 + ((+day.slice(8, 10) || 1) - 1) / 372) / span * 100 + "%";
  if (!groups.length && !open.length) return <div className="ov ov-page"><section className="ov-panel sp-none"><h2>Nothing Here Yet</h2><Button primary icon="plus" onPress={() => openPopup("addData", {})}>Add Data</Button></section></div>;
  return <div className="ov ov-page">
    {groups.length > 0 && <section className="ov-panel sp-all" aria-label="Specialties"><ul>{groups.map((group) => <li key={group.id}>
      <button type="button" className="sp-row" aria-label={[group.name, group.events.length, years([group.first, group.last].filter(Boolean))].filter(Boolean).join(", ")} onClick={() => go("/specialty", { care: group.id })}>
        <strong>{shown(group.name)} ({group.events.length})</strong>
        <span className="sp-track" aria-hidden="true">{[...new Set(group.events.map((e) => e.start).filter(Boolean))].map((day) => <i key={day} style={{ left: at(day) }} />)}</span>
        <Icon name="next" size={15} /></button></li>)}</ul>
      <div className="sp-years" aria-hidden="true"><span /><div ref={box}>{Array.from({ length: span }, (_, n) => <span key={n} className={n ? undefined : "first"} style={{ left: n / span * 100 + "%" }}>{n % step === 0 && from + n}</span>)}</div><span /></div></section>}
    {open.length > 0 && <section className="ov-panel" aria-label="No specialty named"><h2>No Specialty Named ({open.length})</h2><ul className="ov-list">{open.map((row) => <Who key={row.key} row={row} groups={groups} />)}</ul></section>}
    {mine.length > 0 && <section className="ov-panel" aria-label="Tagged by me"><h2>Tagged by Me ({mine.length})</h2><ul className="ov-list">{mine.map((row) => <Who key={row.key} row={row} groups={groups} />)}</ul></section>}</div>;
}
// One kind of care is drawn as one problem is: the same chart on one even line of time, and who was seen under it.
function One({ group, all }: { group: Care; all: All }) {
  const mine = useMemo(() => ({ ...all, built: chartedAs(all.built, group) }), [all, group]), s = useMemo(() => standingOf(mine.built, group.id, all.day), [mine, group, all.day]);
  const bar = <div className="hm-bar sp-bar"><h2>{shown(group.name)} ({group.events.length})</h2><Button look="textbtn" onPress={() => go("/specialty", {})}>All Specialties</Button></div>;
  return <ProblemPage s={s} all={mine} bar={bar} save={save} start={null} onStarted={() => {}} plain />;
}
export function SpecialtyPage() {
  const { all, error } = useAll(), search = useRouterState({ select: (s) => s.location.search }) as SpecialtySearch;
  const sorted = useMemo(() => all ? sortedBy(all.built.events.filter((e) => e.start <= all.day), all.nodes) : null, [all]), group = sorted?.groups.find((one) => one.id === search.care);
  if (!all || !sorted) return error ? <section className="hm-card hm-empty"><h2>By Specialty Didn’t Open</h2><Button onPress={() => { const ready = loadEvents(); changed(); return ready; }}>Try Again</Button></section> : <Wait page label="Opening By Specialty" />;
  return group ? <One key={group.id} group={group} all={all} /> : <Everything sorted={sorted} today={all.day} />;
}
