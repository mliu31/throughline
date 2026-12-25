// The Whole Story of one problem or one kind of care: its own line of time, small, at the top; everything that happened, in the order the person reads in,
// every stretch of care its own stop, on the left, each with its date in a column of its own before the line; and on the right a side that stays in view:
// what is being tried, what helped and what did not, who was seen, the records by kind, then the patient's questions.
// Under them is what the fixed rules could not settle about a problem, asked once, and the records that are on none of its stops, with the reason.
// Nothing here is new data: the verdicts are the answers "Did it help?" already saves on a visit, asked on the line where the thing happened.
import { useEffect, useMemo, useState } from "react";
import { titleCase } from "../../../../shared/words.js";
import { api } from "../../lib/api.ts";
import { loadEvents, nodeOf } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import { go } from "../../nav.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Button } from "../../ui/parts.tsx";
import { failure, openPopup } from "../../ui/popup.tsx";
import { Checks } from "../map/Checks.tsx";
import { opened } from "../map/byProblem.ts";
import { openNodes } from "../map/popups.tsx";
import { once } from "../map/words.ts";
import type { Answer } from "../map/questions.ts";
import { namedIn, oneEach } from "../map/records.ts";
import { went, type All } from "../overview/parts.tsx";
import type { Episode } from "../overview/standing.ts";
import { Entries } from "../timeline/context.ts";
import { entryOf, type Entry } from "../timeline/entries.ts";
import { OpenEntry } from "../timeline/OpenEntry.tsx";
import { recordGroups } from "../timeline/visit.ts";
import { Spec, Tagged, useReply, useRows, type Reply } from "./Confirm.tsx";
import type { Row } from "./confirm.ts";
import type { Care } from "../specialty/care.ts";
import { Ask, Asks, asks, inOrder, landing, Line, oldest, Order, partsOf, StopMark, StopNode, Years } from "./parts.tsx";
import { caredOf, dayWords, isTried, seenOf, stopAt, timesWords, triedOf, triedWhen, unbroken, wholeOf, type Stop } from "./stops.ts";
import type { Thread, Threads } from "./threads.ts";

const helps = [["yes", "Yes"], ["little", "A Little"], ["no", "No"]] as const;
// How one thing tried went, where it happened: the question until it is answered, then the answer, which opens the question again when pressed.
function Went({ ep }: { ep: Episode }) {
  const e = caredOf(ep), [asking, setAsking] = useState(false);
  if (!e) return null;
  if (ep.helped && !asking) return <button type="button" className="ov-tag wh-went" onClick={() => setAsking(true)}>{went[ep.helped]}</button>;
  return <div className="hm-went"><small>Did it help?</small><div className="hm-seg" role="group" aria-label="Did it help?">{helps.map(([value, name]) =>
    <Button key={value} look="" aria-pressed={ep.helped === value} onPress={() => void api("answer", { kind: "helped", evidence: e.evidence[0]!.id, value: ep.helped === value ? null : value }).then(loadEvents).then(() => setAsking(false), failure)}>{name}</Button>)}</div></div>;
}
// One thing tried, in a list beside the story: its name and when, and nothing the line already says. A press goes to it on the line.
const toStop = ({ id }: { id: string }, how: ScrollBehavior = "smooth") => { const stop = document.getElementById("wh-" + id); if (!stop) return; stop.scrollIntoView({ block: "center", behavior: how }); stop.classList.add("wh-here"); setTimeout(() => stop.classList.remove("wh-here"), 1800); };
const Part = ({ name, list, resolved }: { name: string; list: Episode[]; resolved: string }) => list.length === 0 ? null : <section className="ov-panel wh-part"><h3>{name} ({list.length})</h3><ul>{list.map((ep) =>
  <li key={ep.id}><button type="button" className="wh-item" onClick={() => toStop(ep)}><strong>{shown(ep.what[0] ?? ep.name)}</strong><small className="pieces">{[triedWhen(ep, resolved), ep.helped === "little" ? went.little : ""].filter(Boolean).map((one) => <span key={one}>{shown(one)}</span>)}</small></button></li>)}</ul></section>;
// Everything that happened, down one line: the year in the title's serif where it changes, then each stop in the shape the panel's stops have.
// Something tried that is over asks how it went, on its own stop. Every stop with something behind it opens the same way, under itself:
// its problem and its kind of care first, each changed right there, then what was said and its records. None opens as a popup, the patient's own notes included.
interface Told { rows: Map<string, Row>; groups: Care[]; reply: Reply }
function Rail({ stops, over, entries, at, onAt, told }: { stops: Stop[]; over: boolean; entries: Entry[]; at: string; onAt: (key: string) => void; told: Told }) { let year = "";
  return <ol className="pn-rail wh-rail">{stops.flatMap((one) => { const y = one.start.slice(0, 4), head = y !== year ? [<li key={"y" + y} className="wh-year">{y}</li>] : []; year = y;
    const found = one.open ? entryOf(entries, one.open) : undefined, entry = found && (found.visits.length || found.records.length) ? found : undefined, open = !!entry && at === one.key, row = entry && told.rows.get(entry.id);
    return [...head, <li key={one.key} id={"wh-" + one.key} className={"k-" + one.kind + (one.on ? " on" : "") + (open ? " open" : "") + (open && one.whole ? " told" : "")}><time className="wh-date">{unbroken(shown(once(one.when)))}</time><StopMark kind={one.kind} />
      <StopNode s={one} dated={false} open={entry ? open : undefined} onOpen={entry && (() => onAt(open ? "" : one.key))} />
      {one.ep && isTried(one.ep) && (over || !one.ep.ongoing) && <Went ep={one.ep} />}
      {open && <div className="wh-open">{row && <div className="wh-told"><span className="cf-tags"><Tagged row={row} reply={told.reply} inside /></span><Spec row={row} groups={told.groups} first /></div>}<OpenEntry id={entry.id} named={one.what} /></div>}</li>]; })}</ol>; }

export function WholePage({ thread, all, threads, onBack }: { thread: Thread; all: All; threads: Threads; onBack: () => void }) {
  const p = partsOf(thread, all), stops = useMemo(() => wholeOf(thread, p), [thread, all]); // eslint-disable-line react-hooks/exhaustive-deps
  const over = !!thread.resolved, { trying, helped, not } = triedOf(thread), mine = thread.kind === "mine", [old] = oldest.use(), ordered = useMemo(() => inOrder([...stops].reverse(), old), [stops, old]);
  // The stop someone came for is open when the page opens, and in view.
  const { listed, about, rows, sorted, events } = useRows(all), reply = useReply(events), told = useMemo(() => ({ rows: new Map(rows.map((row) => [row.entry.id, row])), groups: sorted.groups, reply }), [rows, sorted]), every = useMemo(() => [...listed.entries, ...listed.other], [listed]), held = useMemo(() => ({ entries: new Map(every.map((entry) => [entry.id, entry])), about: about.of }), [every, about]);
  const [at, setAt] = useState(() => { const to = landing.get(); return to?.key === thread.key ? stopAt(stops, to.open)?.key ?? "" : ""; });
  useEffect(() => { if (landing.get()?.key !== thread.key) return; landing.set(null); if (at) toStop({ id: at }, "instant"); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The line of time is the thread's own: from its first year to today.
  const own = { ...threads, from: +thread.first.slice(0, 4) || threads.from };
  // Where the records name a problem the patient has not taken as theirs: what they would read before they answer.
  const problem = thread.kind === "found" ? all.built.problems.find((one) => one.id === thread.id) : undefined, named = problem ? oneEach(all.built, namedIn(all.built, problem), (id) => nodeOf(id)) : [];
  // What the rules could not settle is asked here, once. A record's own popup can open this page with the list of what is on no stop unfolded.
  const [open, setOpen] = opened.use(), here = open.at === thread.id, [whole, setWhole] = useState(here && open.all), left = here && open.left;
  const save = async (body: Answer | Answer[]) => { for (const one of [body].flat()) await api("answer", one); await loadEvents(); };
  const head = <div className="wh-head"><button type="button" className="textbtn wh-back" onClick={onBack}><Icon name="back" size={15} />Back</button>
    <div className="wh-title"><span className="wh-name"><h2>{shown(thread.name)}</h2>{over && <small className="wh-over">Resolved {dayWords(thread.resolved)}</small>}</span>
      {mine && <span className="wh-acts"><Button look="textbtn" onPress={() => openPopup("resolution", { id: thread.id })}>{over ? "Edit Resolution Date" : "Mark Resolved"}</Button><Button icon="brief" onPress={() => go("/report", { problem: thread.id }, { step: true })}>Make Report</Button></span>}
      {named.length > 0 && <span className="wh-acts"><Button icon="note" onPress={() => openNodes(titleCase(thread.name), named)}>{named.length > 1 ? "Open " + named.length + " Records" : "Open Record"}</Button></span>}</div>
    {thread.kind === "found" && <Ask thread={thread} />}
    {thread.first && <div className="ov-panel wh-strip" data-years><Line thread={thread} threads={own} /><Years threads={own} /></div>}</div>;
  const questions = (asks(p) || mine) && <section className="ov-panel wh-part"><h3>My Questions</h3><div className="pn-part"><Asks thread={thread} p={p} /></div></section>;
  // Who was seen, the one seen last first: a press goes to the last time, on the line. Then the records behind the stops, by kind, each kind opening its list.
  const seen = useMemo(() => seenOf(thread.events), [thread]);
  const kinds = useMemo(() => { const met = new Set<string>(), records = stops.flatMap((one) => one.open ? entryOf(every, one.open)?.records ?? [] : []).filter((n) => !met.has(n.id) && !!met.add(n.id));
    return { count: records.length, lists: recordGroups(records).flatMap((group) => group.lists) }; }, [stops, every]);
  const who = seen.length > 0 && <section className="ov-panel wh-part"><h3>Who I’ve Seen ({seen.length})</h3><ul>{seen.map((one) => { const stop = stopAt(stops, one.at), body = <><span><strong>{shown(one.name)}</strong>{one.place && <small>{shown(one.place)}</small>}</span><small>{shown(timesWords(one))}</small></>;
    return <li key={one.name}>{stop ? <button type="button" className="wh-item wh-row" onClick={() => toStop({ id: stop.key })}>{body}</button> : <div className="wh-item wh-row">{body}</div>}</li>; })}</ul></section>;
  const records = kinds.count > 0 && <section className="ov-panel wh-part"><h3>Records ({kinds.count})</h3><ul>{kinds.lists.map(({ label, items }) =>
    <li key={label}><button type="button" className="wh-item wh-row" onClick={() => openNodes(titleCase(label), items.map((n) => n.id))}><span>{titleCase(label)}</span><small>{items.length}</small></button></li>)}</ul></section>;
  const any = trying.length + helped.length + not.length > 0, some = any || !!questions || !!who || !!records;
  const main = stops.length ? <section className="ov-panel wh-main">{stops.length > 1 && <div className="wh-top"><Order /></div>}<Rail stops={ordered} over={over} entries={every} at={at} onAt={setAt} told={told} /></section> : <section className="ov-panel wh-main wh-none"><h3>Nothing Here Yet</h3></section>;
  return <Entries.Provider value={held}><div className={"wh " + (some ? "wh-sides" : "wh-stack")}>{head}
    {some ? <div className="wh-two">{main}<div className="wh-aside">{any && <div className="wh-parts"><Part name="Trying Now" list={trying} resolved="" /><Part name="Helped" list={helped} resolved={thread.resolved} /><Part name="Didn’t Help" list={not} resolved={thread.resolved} /></div>}{who}{records}{questions}</div></div> : main}
    {mine && <div className="wh-checks"><Checks problem={thread.id} title={thread.name} built={all.built} all={whole} onAll={setWhole} left={left} onLeft={(on) => setOpen({ at: thread.id, all: whole, left: on })} save={save} /></div>}</div></Entries.Provider>;
}
