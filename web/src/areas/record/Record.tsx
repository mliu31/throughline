import { useEffect, useState, type CSSProperties } from "react";
import { documents, recordTitle, refusal, scanSet, titleCase } from "../../../../shared/words.js";
import { attachmentUrl, scansFor, useWrittenText, writtenText } from "../../lib/files.ts";
import { nodeOf, useDb } from "../../lib/store.ts";
import { dayOf, line, shown } from "../../lib/text.ts";
import type { RecordNode } from "../../lib/types.ts";
import { showVisit } from "../../nav.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Button, Disclosure, Pieces, RecordTags, ViewScan } from "../../ui/parts.tsx";
import { cameFrom, closePopup, goBack, openPopup, Popup, PopupHead } from "../../ui/popup.tsx";
import { Wait } from "../../ui/Wait.tsx";
import { Foot } from "./Foot.tsx";
import { FullText, LongWords, Part, Words } from "./Paper.tsx";
import { original } from "./reading.ts";
import { Model } from "../model/Model.tsx";
import { drawn } from "../model/fit.ts";
import "./record.css";
import { askable, detailRows, hasPage, headerPlace, isKept, kindHue, kindName, linkRows, listedGaps, missingFrom, whatItSays, type Gap, type LinkRow, type Row } from "./record.ts";

// `from` is the record this one was opened from, for the way back to it.
export interface RecordProps { id: string; from?: string }
const openFrom = (from: string, id: string) => { openPopup("record", { id, from }, { back: true }); };

export function RecordPopup({ id, from }: RecordProps) {
  const db = useDb(), n = nodeOf(id, db);
  // A record that is no longer here has nothing to show.
  useEffect(() => { if (!n) closePopup(); }, [n]);
  const [list] = useState(cameFrom), back = nodeOf(from, db);
  return n ? <Whole n={n} back={back ? recordTitle(back.title) : list} /> : null;
}

// The popup takes the color of the card that opened it, read once. Elsewhere, each kind has its own.
const hueOf = (n: RecordNode) => document.querySelector('.filecard[data-val="' + CSS.escape(n.id) + '"]')?.closest<HTMLElement>(".apicall")?.style.getPropertyValue("--hue") || String(kindHue(n));
function Whole({ n, back }: { n: RecordNode; back: string | undefined }) {
  const db = useDb(), [hue] = useState(() => ({ "--hue": hueOf(n) }) as CSSProperties), gaps = missingFrom(db, n), kind = kindName(n), title = recordTitle(n.title);
  const head = <div className="rec-head" style={hue}>
    {back && <Button look="textbtn" className="rec-back" icon="back" onPress={goBack} autoFocus>{shown("Back to " + back)}</Button>}
    {kind.toLowerCase() !== title.toLowerCase() && <p className="rec-kind"><Icon name={n.kind} size={14} />{titleCase(kind)}</p>}
    <PopupHead title={title} back={back ? false : undefined} />
    <div className="rec-where"><span className="pieces"><Pieces text={line(dayOf(n), headerPlace(db, n))} /></span><RecordTags n={n} gaps={gaps} /></div>
  </div>;
  return <Popup title={title} head={head}>
    <div data-record={n.id} style={hue}>
      <Solid n={n} /><Arrival n={n} gaps={gaps} /><Details n={n} /><Says n={n} /><FullText n={n} />
      {n.outcome && <Part title="Outcome"><Words text={n.outcome} /></Part>}
      {n.feedback && <Part title="Private feedback"><Words text={n.feedback} /></Part>}
      <Files n={n} /><Links n={n} />
    </div>
    <div className="rec-foot" style={hue}><Foot n={n} /></div>
  </Popup>;
}

// What did not come with the record, why, and the one thing to do about it.
function Arrival({ n, gaps }: { n: RecordNode; gaps: Gap[] | undefined }) {
  const db = useDb();
  if (!n.hasRaw || !gaps) return null;
  const listed = listedGaps(gaps), hospital = askable(db, n);
  const ask = hospital && <Button icon="brief" onPress={() => openPopup("requestRecords", { places: [hospital] })}>Ask the Hospital for It</Button>;
  if (!listed.length) return ask && <div className="formactions rec-ask">{ask}</div>;
  return <div className="rec-arrival"><ul>{listed.map((gap, i) => <li key={i}><strong>{shown(gap.title)}</strong> is missing. {shown(refusal(gap.reason))}</li>)}</ul>{ask}</div>;
}

const Facts = ({ rows }: { rows: Row[] }) => <dl className="rec-facts">{rows.map(([name, values], i) =>
  <div key={i} className={!name || values.some((value) => value.length > 40) ? "wide" : undefined}>{name && <dt>{shown(name)}</dt>}<dd>{values.map((value, j) => <span key={j}>{shown(value)}</span>)}</dd></div>)}</dl>;
function Details({ n }: { n: RecordNode }) {
  const rows = detailRows(useDb(), n), series = n.imaging?.series || [];
  return <>
    {(rows.length > 0 || series.length > 0) && <Part title="Details">{rows.length > 0 && <Facts rows={rows} />}
      {series.length > 0 && <Disclosure className="rec-more" label={series.length === 1 ? "See the Set" : "See Each Set"}>
        <dl className="rec-facts">{series.map(({ name, images }, i) => <div key={i}><dt>{shown(scanSet(name) || "Unnamed set")}</dt><dd>{images + (images === 1 ? " image" : " images")}</dd></div>)}</dl></Disclosure>}
    </Part>}
    {n.hasRaw && <p className="rec-original"><Button look="textbtn" icon="source" onPress={async () => { await original(n.id); openPopup("rawData", { id: n.id }, { back: true }); }}>See Original Data</Button></p>}
  </>;
}
function Says({ n }: { n: RecordNode }) {
  const text = useWrittenText([n])(n), says = whatItSays(n, text);
  if (n.kind !== "imaging" && text === undefined) return <Part title="What it says"><Wait line label="Opening the file" /></Part>;
  if (!says) return null;
  return <Part title="What it says">{!says.pairs.length ? <LongWords text={says.words} /> : <>{says.words && <Words text={says.words} />}<Facts rows={says.pairs.map(([name, value]) => [name, [value]])} /></>}</Part>;
}

// A 3D scan is shown itself, before anything said about it. One that cannot be drawn is still there to download.
function Solid({ n }: { n: RecordNode }) {
  const [flat, setFlat] = useState(false);
  if (!isKept(n) || !drawn(n.ending) || flat) return null;
  return <div className="rec-part rec-solid"><Model from={"/api/scan?id=" + encodeURIComponent(n.id)} label={"3D scan: " + recordTitle(n.title)} onFail={() => setFlat(true)} /></div>;
}
const PageLink = ({ href, label }: { href: string; label: string }) => <a className="btn" target="_blank" rel="noopener" href={href}><Icon name="document" size={16} />{shown(label)}</a>;
function Files({ n }: { n: RecordNode }) {
  const db = useDb(), scans = (n.kind === "imaging" ? [n] : scansFor(n.id)), attached = n.attachments || [];
  // A file whose words are already one of the linked results is not shown twice.
  const linked = new Set((n.resultReferences || []).filter(({ id }) => nodeOf(id, db)).map(({ display }) => String(display).toLowerCase()));
  const files = documents(attached).filter(({ i }) => !linked.has(String(attached[i]!.title).toLowerCase())), pictures = scans.filter((scan) => scan.imaging?.images);
  if (!files.length && n.kind !== "scan" && !pictures.length) return null;
  return <Part title="Files"><div className="formactions recordfiles">
    {files.map(({ i, label }) => <PageLink key={i} href={attachmentUrl(n.id, i)} label={label} />)}
    {n.kind === "scan" && <PageLink href={"/api/scan?id=" + encodeURIComponent(n.id)} label={hasPage(n) ? "Open the Page" : "Download the File"} />}
    {pictures.map((scan) => <ViewScan key={scan.id} scan={scan} primary={n.kind === "imaging"} label={scans.length > 1 ? "View " + recordTitle(scan.title) : "View Images"} />)}
  </div></Part>;
}

const linkLimit = 5;
function Links({ n }: { n: RecordNode }) {
  const db = useDb(), { visits, rows, unread } = linkRows(db, n, writtenText);
  // Notes that share a name are opened so their first words can tell them apart.
  useWrittenText(unread);
  if (!rows.length) return null;
  const limit = rows.length > linkLimit + 1 ? linkLimit : rows.length;
  const list = (some: LinkRow[]) => <ul className="rec-links">{some.map(({ n: r, title, about, told }) => <li key={r.id}><button type="button" data-act="record" data-val={r.id} onClick={() => openFrom(n.id, r.id)}>
    <Icon name={r.kind} size={15} /><span>{shown(title)}{told && <em className="rec-told">{shown(told)}</em>}</span><small>{shown(about)}</small><Icon name="next" size={14} /></button></li>)}</ul>;
  return <Part title={"Linked to (" + rows.length + ")"}>{list(rows.slice(0, limit))}
    {rows.length > limit && <Disclosure className="rec-more" label={"Show " + (rows.length - limit) + " More"}>{list(rows.slice(limit))}</Disclosure>}
    {visits[0] && <p className="rec-original"><Button look="textbtn" icon="timeline" onPress={() => { closePopup(); return showVisit(visits[0]!); }}>See in My Health</Button></p>}
  </Part>;
}
