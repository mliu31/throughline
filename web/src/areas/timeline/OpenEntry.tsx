import { Fragment, memo, useContext, useMemo, type ReactNode } from "react";
import { canPlaceRecord } from "../../../../shared/history.js";
import { titleCase } from "../../../../shared/words.js";
import { readableFile, useWrittenText } from "../../lib/files.ts";
import { useDb, useEvents } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import type { RecordNode } from "../../lib/types.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Button, FileLink, IconButton, RecordRow } from "../../ui/parts.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { Wait } from "../../ui/Wait.tsx";
import { Entries } from "./context.ts";
import { placeIdOf, type Entry } from "./entries.ts";
import { apartIn, recordName } from "./naming.ts";
import { batchId, insides, looseAtOnce, looseId, looseMost, moreLabel, rows, setPanel, showAllRecords, usePanel } from "./panels.ts";
import { useMarked } from "./useArriving.ts";
import { excerptOf, oneVisit, quotesOf, recordGroups, storyOf, visitWords, withWords, type Item, type Section, type Some, type StoryKey } from "./visit.ts";

// A row that opens. What is inside is drawn only once it has been opened.
export function Panel({ id, summary, className, children }: { id: string; summary: ReactNode; className: string; children: ReactNode }) {
  const open = usePanel(id);
  return <details className={className} data-record-panel={id} open={open} onToggle={(e) => { if (e.target === e.currentTarget) setPanel(id, e.currentTarget.open); }}>
    <summary ref={rows.mark(id)}>{summary}</summary><div className="visitdetails">{open && children}</div></details>;
}

const openRecord = (id: string) => openPopup("record", { id });
// A few records, or records all of one kind, are listed as they are. More than that are listed by kind, each kind folded with its count.
const few = 6;
// `named`: what the row above already calls it. Words that say only that are not said again under it.
const plain = (words: string) => words.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const OpenEntry = memo(function OpenEntry({ id, named = "" }: { id: string; named?: string }) {
  const entry = useContext(Entries).entries.get(id), { events: built } = useEvents(), all = usePanel("all-" + id);
  if (!entry) return null;
  const { event, visits, records } = entry, place = placeIdOf(entry), quotes = !visits.length && event && built ? quotesOf(event, built.records, records).filter((one) => !named || plain(one.words) !== plain(named)) : [], many = records.length > few && recordGroups(records).flatMap(({ lists }) => lists).length > 1;
  // A visit read from a paper is told by that paper. One with a record of its own also leads to that.
  const own = visits.find(({ visit }) => !visit.referenceOnly && !visit.paper)?.visit.id;
  const original = own && <Button look="textbtn" icon="folder" onPress={() => openRecord(own)}>Open Visit Record</Button>;
  // What was said on the left, and the records it came from on the right.
  const words = visits.length ? <VisitSummary entry={entry} /> : quotes.length > 0 && <Quotes items={quotes}>{null}</Quotes>;
  // A note the patient wrote is its own record: its words lead to it, so it is not listed again beside them.
  if (entry.kind === "note" && records.length === 1 && quotes.length > 0 && quotes.every((one) => one.record.id === records[0]!.id)) return <div className="tl-open bare" data-visit-summary={id} ref={insides.mark(id)}><div className="tl-words">{words}</div></div>;
  return <div className={"tl-open" + (words ? "" : " bare")} data-visit-summary={id} ref={insides.mark(id)}>{words && <div className="tl-words">{words}</div>}
    <section className="tl-files" aria-label="Records">{records.length > 0 && <h4>{records.length === 1 ? "Record" : "Records (" + records.length + ")"}</h4>}
      {many ? all ? <GroupedRecords records={records} of={id} inVisit={!!place} /> : <Kinds records={records} of={id} inVisit={!!place} /> : <div ref={insides.mark("records-" + id)}><Rows items={records} inVisit={!!place} /></div>}
      {(original || place) && <div className="tl-after">{place && <Button look="textbtn" icon="link" onPress={() => openPopup("linkRecords", { visitId: place })}>Link a Record</Button>}{original}</div>}</section></div>;
});

function VisitSummary({ entry: { id, visits, records } }: { entry: Entry }) {
  const db = useDb(), visit = oneVisit(visits), written = useWrittenText(withWords(records)), words = visitWords(visit, records, storyOf(visits, db.visitStories), written);
  const change = (key: StoryKey, visitId: string) => ({ "data-visit-story": key, onPress: () => openPopup("visitNotes", { visitId, field: key }) });
  const more = (count: number, noun: string) => count > 0 && <Button look="textbtn" onPress={() => showAllRecords(id)}>{count + " more " + (count === 1 ? noun : noun === "diagnosis" ? "diagnoses" : noun + "s")}</Button>;
  const excerpts = ({ items, more: rest }: Some<Item>, noun: (n: RecordNode) => string, name: string) => items.length > 0 && <>{items.map((item) => <VisitItem key={item.record.id} {...item}><Words record={item.record} noun={noun(item.record)} text={written(item.record)} /></VisitItem>)}{more(rest, name)}</>;
  // What is missing is only something to add. A visit known only by name has nowhere to keep it.
  const story = (key: StoryKey, title: string, noun: string, { names, listed, quotes, note, told, empty }: Section) => !empty && <Part title={title}>
    {names.map((name) => <p key={name} className="visit-value"><strong>{shown(name)}</strong></p>)}
    {listed.items.map((item) => <VisitItem key={item.record.id} {...item}>{item.detail && <p className="visit-value">{shown(item.detail)}</p>}</VisitItem>)}{more(listed.more, noun)}
    {quotes.map(({ items, more: rest }, i) => <Quotes key={i} items={items}>{more(rest, "note")}</Quotes>)}
    {note && <p className="visit-missing">{note}</p>}
    {told.map(({ words: said, visitId, paper }) => <Fragment key={visitId}><p className="visit-value mine">{shown(said)}</p><div className="visit-by">{paper ? <button type="button" className="visit-source" onClick={() => openRecord(paper.id)}>From {shown(recordName(paper))}</button> : "In my words"} <IconButton label="Edit" icon="pen" {...change(key, visitId)} /></div></Fragment>)}
  </Part>;
  // What the patient has not said about the visit yet is one quiet link, not an empty part for each.
  const missing = visit && (["complaint", "diagnosis", "treatment"] as const).find((key) => words[key].empty);
  return <>{story("complaint", "Complaint", "complaint", words.complaint)}{story("diagnosis", "Diagnosis", "diagnosis", words.diagnosis)}{story("treatment", "Treatment", "item", words.treatment)}
    {words.note && <Part title="Doctor’s Note"><VisitItem {...words.note}><small>{shown(words.note.record.author)}</small><Words record={words.note.record} noun="note" text={written(words.note.record)}>{more(words.moreNotes, "note")}</Words></VisitItem></Part>}
    {words.happened && <Part title="What Happened"><p className="visit-quote">{shown(words.happened)}</p></Part>}
    {words.mine.items.length > 0 && <Part title="My Notes">{excerpts(words.mine, () => "note", "note")}</Part>}
    {words.results.items.length > 0 && <Part title="Tests and Imaging">{excerpts(words.results, (n) => n.reportType ? "report" : "result", "result")}</Part>}
    {words.readings.length > 0 && <Part title="Readings"><dl className="visit-readings">{words.readings.map(({ label, words: said }) => <div key={label}><dt>{label}</dt><dd>{shown(said)}</dd></div>)}</dl>{words.readingNote && <p className="visit-missing">{words.readingNote}</p>}</Part>}
    {missing && <Button look="textbtn" icon="pen" className="tl-mywords" {...change(missing, visit.id)}>Add My Own Words</Button>}</>;
}
const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="visit-part"><h4>{title}</h4><div>{children}</div></section>;
const VisitItem = ({ record, when, children }: Item & { children?: ReactNode }) => <div className="visit-item"><button type="button" className="visit-open" onClick={() => openRecord(record.id)}>{shown(recordName(record))}</button>{when && <small>{shown(when)}</small>}{children}</div>;
const Quotes = ({ items, children }: { items: Section["quotes"][number]["items"]; children: ReactNode }) => <>{items.map(({ record, words, from }) =>
  <Fragment key={record.id}><p className={"visit-quote" + (record.source === "journal" ? " mine" : "")}>{shown(words)}</p><button type="button" className="visit-source" onClick={() => openRecord(record.id)}>From {shown(from)}</button></Fragment>)}{children}</>;
function Words({ record, noun, text, children }: { record: RecordNode; noun: string; text: string | undefined; children?: ReactNode }) {
  const { sources } = useDb(), { opening, words, link, missing } = excerptOf(record, noun, text, readableFile(record), sources[record.source]?.vendor);
  if (opening) return <Wait line label={"Opening the " + noun} />;
  return <>{words && <p className={record.reportType || noun === "note" ? "visit-quote" : "visit-value"}>{shown(words)}</p>}
    {link && <FileLink id={record.id} index={link.index}>{link.label}</FileLink>}{missing && <p className="visit-missing">{shown(missing)}</p>}{children}</>;
}

// Every record of an entry by kind. A long list starts folded.
const GroupedRecords = ({ records, of, inVisit }: { records: RecordNode[]; of: string; inVisit: boolean }) => <div ref={insides.mark("records-" + of)}>{recordGroups(records).map(({ title, lists }) => <section key={title} className="visitrecords"><h4>{title}</h4>
  {lists.map(({ label, items }) => items.length > 12 ? <Batch key={label} id={batchId(of, label)} label={label} count={items.length}><Rows items={items} inVisit={inVisit} /></Batch>
    : <div key={label} className="visitsubgroup"><h5>{label}</h5><Rows items={items} inVisit={inVisit} /></div>)}</section>)}</div>;
// Many records, by kind: a short list of what there is, each opening to its own.
const Kinds = ({ records, of, inVisit }: { records: RecordNode[]; of: string; inVisit: boolean }) => <div className="tl-kinds" ref={insides.mark("records-" + of)}>{recordGroups(records).flatMap(({ lists }) => lists).map(({ label, items }) =>
  <Batch key={label} id={batchId(of, label)} label={label} count={items.length}><Rows items={items} inVisit={inVisit} /></Batch>)}</div>;
// The records with no visit, straight under their title.
export function LooseRecords({ records }: { records: RecordNode[] }) {
  const [most, setMost] = looseMost.use();
  return <div className="tl-looselist" ref={insides.mark("records-" + looseId)}><Rows items={records.slice(0, most)} inVisit={false} />{records.length > most && <Button look="textbtn" onPress={() => setMost(most + looseAtOnce * 3)}>{moreLabel(records.length, most + looseAtOnce * 3)}</Button>}</div>;
}
function Batch({ id, label, count, children }: { id: string; label: string; count: number; children: ReactNode }) {
  const open = usePanel(id);
  return <details className="record-batch" open={open} onToggle={(e) => { if (e.target === e.currentTarget) setPanel(id, e.currentTarget.open); }}>
    <summary className="disclosure"><Icon name="next" size={14} /><span>{shown(titleCase(label))} ({count.toLocaleString("en-US")})</span></summary>{open && children}</details>;
}
function Rows({ items, inVisit }: { items: RecordNode[]; inVisit: boolean }) {
  const apart = useMemo(() => apartIn(items), [items]);
  return <>{items.map((n) => <Linkable key={n.id} n={n} inVisit={inVisit} apart={apart.get(n.id) || ""} />)}</>;
}
// A record and where it belongs: with no visit it can be linked to one, and in one it can be moved.
function Linkable({ n, inVisit, apart }: { n: RecordNode; inVisit: boolean; apart: string }) {
  const marked = useMarked(n.id), name = recordName(n), choose = () => openPopup("placeVisit", { recordId: n.id });
  return <div className={"tl-record" + (marked ? " justadded" : "")}><RecordRow name={name} n={{ ...n, author: n.source === "journal" ? "" : n.author }} apart={apart} inVisit />
    {canPlaceRecord(n) && <Button look="textbtn" className="tl-move" aria-label={inVisit ? "Move " + name : "Link " + name + " to a visit"} onPress={choose}>{inVisit ? "Move" : "Link to a Visit"}</Button>}</div>;
}
