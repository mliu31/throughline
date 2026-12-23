import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { Popover } from "react-aria-components";
import { titleCase } from "../../../../shared/words.js";
import { api } from "../../lib/api.ts";
import { reload, useDb, useEvents } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import { Caret, Icon } from "../../ui/Icon.tsx";
import { clearNote, failure } from "../../ui/popup.tsx";
import { answersFor, tagsShown, type Answer, type Look, type Reply, type Tags } from "./about.ts";
import { Entries } from "./context.ts";
import { focusRow, rows } from "./panels.ts";
import { taggable, tagRows, type TagRow } from "./timeline.ts";
import "./timeline.css";

// Entries whose tags the person is on right now. Suggestions that arrive meanwhile leave those alone.
export const inHand = new Set<string>();

export const ProblemTag = ({ title, look = "mine" }: { title: string; look?: Look }) => <span className={"tag " + (look === "mine" ? "problemtag" : "suggestion told" + (look === "guess" ? " guess" : ""))}><Icon name="tag" size={13} />{shown(titleCase(title))}</span>;
// The problems on an entry: the ones on it, then the suggestions, then a way to add one. Pressing a suggestion confirms it, and its X keeps
// it off for good. `inside` is the same line in the open entry, where a tagged one gets a pencil.
export function TagLine({ id, tags, guesses, inside = false }: { id: string; inside?: boolean } & Tags) {
  const { entries } = useContext(Entries), { events: built } = useEvents(), [answers, setAnswers] = useState<(Answer & { saved?: boolean })[]>([]), [open, setOpen] = useState(false), line = useRef<HTMLSpanElement>(null), button = useRef<HTMLButtonElement>(null);
  const now = tagsShown(tags, guesses, answers), entry = entries.get(id);
  // What the records say replaces an answer once they are back with it.
  useEffect(() => setAnswers((all) => all.some((one) => one.saved) ? all.filter((one) => !one.saved) : all), [built]);
  // Where the person is after a change: the next suggestion or the tag button, or the entry itself.
  const stay = () => { const next = line.current?.querySelector("button") ?? button.current; if (next) next.focus({ preventScroll: true }); else focusRow(id); };
  const lost = () => [null, document.body, rows.get(id)].includes(document.activeElement as HTMLElement | null);
  const send = async (reply: Reply, known = "") => {
    if (!entry || !built) return;
    let problem = known;
    // With no saved visit to put it on, a new problem is made first.
    if (!problem && !entry.visits.length && "title" in reply) problem = (await api("entries", { kind: "problem", title: reply.title, text: reply.title, date: entry.start })).id;
    for (const [path, body] of answersFor(entry, reply, problem, built.links)) await api(path, body);
  };
  // Shows the answer at once, then saves it.
  const save = async (answer: Answer, work: () => Promise<unknown>) => {
    clearNote();
    flushSync(() => setAnswers((all) => [...all, answer]));
    stay();
    try { await work(); setAnswers((all) => all.map((one) => one === answer ? { ...one, saved: true } : one)); await reload(); }
    catch (error) { flushSync(() => setAnswers((all) => all.filter((one) => one !== answer && !one.saved))); failure(error); }
    if (lost()) stay();
  };
  const reply = ({ id: problem, title, look }: Tags["guesses"][number], yes: boolean) => save(yes ? { on: title } : { guess: title }, () => send({ suggested: title, yes }, look === "mine" ? problem : ""));
  const hold = useCallback((on: boolean) => { if (on) inHand.add(id); else inHand.delete(id); }, [id]);
  useEffect(() => () => hold(false), [hold]);
  const opens = { ref: button, "aria-haspopup": true, "aria-expanded": open, onClick: () => { hold(true); setOpen(true); } } as const;
  const empty = <button type="button" className="tag emptytag" {...opens}><Icon name="tag" size={13} />Tag a Problem<Caret /></button>;
  // The pencil stays on the line of the last tag.
  const pen = inside && (now.tags.length > 0 || now.guesses.length > 0) && <button type="button" className="iconbtn" title="Edit" aria-label="Edit" {...opens}><Icon name="pen" size={17} /></button>;
  const last = now.guesses.length ? null : now.tags.at(-1), shownTags = (last && pen ? now.tags.slice(0, -1) : now.tags).map(({ title }, i) => <ProblemTag key={i} title={title} />);
  const suggestions = <span className="suggestions" ref={line} onFocus={() => hold(true)} onBlur={() => { if (!open) hold(false); }}>
      {now.guesses.map((guess, i) => { const { title, look } = guess, chip = look !== "mine" && !entry?.visits.length ? <ProblemTag key={title} title={title} look={look} /> : <span key={title} className={"tag suggestion" + (look === "guess" ? " guess" : "")}>
        <button type="button" aria-label={"Tag this " + title} onClick={() => reply(guess, true)}><Icon name="tag" size={13} /><span>{shown(titleCase(title))}</span></button>
        <button type="button" title="Not This" aria-label={"Not " + title} onClick={() => reply(guess, false)}><Icon name="close" size={12} /></button></span>;
        return pen && i === now.guesses.length - 1 ? <span key={title} className="tagend">{chip}{pen}</span> : chip; })}
      {!now.tags.length && !now.guesses.length && empty}
    </span>;
  return <>
    {shownTags}
    {last && pen ? <span className="tagend"><ProblemTag title={last.title} />{suggestions}{pen}</span> : suggestions}
    {open && <TagMenu tagged={new Set(tags.map((tag) => tag.id))} button={button} send={({ problem, title, on }) => send({ title, on, ...(problem ? { problem } : {}) }, problem)} onClose={(answer) => {
      flushSync(() => setOpen(false));
      hold(false);
      if (answer) void save(answer, async () => {}); else button.current?.focus({ preventScroll: true });
    }} />}
  </>;
}

// Find one of the patient's problems by typing, or add a new one in their own words. The ones on this entry are checked.
function TagMenu({ tagged, button, send, onClose }: { tagged: Set<string>; button: RefObject<HTMLButtonElement | null>; send: (row: TagRow) => Promise<void>; onClose: (answer?: Answer) => void }) {
  const { nodes } = useDb(), mine = taggable(nodes, tagged), names = useId();
  const [text, setText] = useState(""), [active, setActive] = useState(-1), [busy, setBusy] = useState(false), [error, setError] = useState(""), box = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null);
  // Eight from the edge of the page, not from under its scroll bar.
  const items = tagRows(mine, tagged, text), [edge] = useState(() => 8 + innerWidth - document.documentElement.clientWidth);
  useLayoutEffect(() => box.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => { list.current?.children[active]?.scrollIntoView({ block: "nearest" }); }, [active]);
  const choose = async (row: TagRow | undefined) => {
    if (!row || busy) return;
    setBusy(true);
    try { await send(row); } catch (trouble) { setBusy(false); setError((trouble as Error).message); return; }
    onClose(row.on ? { on: row.title } : { off: row.problem! });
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
  return <Popover className="tagmenu" triggerRef={button} isOpen placement="bottom start" offset={4} containerPadding={edge} aria-label="Tag a Problem" onOpenChange={(now) => { if (!now && !busy) onClose(); }}>
    <input ref={box} type="text" role="combobox" aria-expanded aria-controls={names} aria-label="Problem" aria-activedescendant={active < 0 ? undefined : names + active} aria-busy={busy || undefined} readOnly={busy}
      maxLength={140} autoComplete="off" placeholder={mine.length ? "Find a Problem" : "New Problem"} value={text} onKeyDown={keys} onChange={(e) => { setText(e.target.value); setActive(e.target.value.trim() ? 0 : -1); setError(""); }} />
    <p className="error" role="alert">{error}</p>
    <ul ref={list} className="vf-picklist" id={names} role="listbox" aria-label="My Problems" onMouseDown={(e) => e.preventDefault()}>
      {items.map((row, i) => <li key={row.problem || "add"} id={names + i} role="option" aria-selected={i === active} className={row.problem ? undefined : "add"} onPointerMove={() => setActive(i)} onClick={() => choose(row)}>
        {row.problem ? <><span>{shown(titleCase(row.title))}</span>{!row.on && <Icon name="check" size={15} />}</> : <><Icon name="plus" size={15} /><span>Add New Problem</span></>}</li>)}</ul>
  </Popover>;
}
