import { createContext, memo, useContext, useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { recordTitle, shorten } from "../../../../shared/words.js";
import { dayOf, shown } from "../../lib/text.ts";
import type { RecordNode } from "../../lib/types.ts";
import { Icon } from "../../ui/Icon.tsx";
import { ArrivalTag, Pieces, RecordTags } from "../../ui/parts.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { unfolded } from "./kept.ts";
import { spotOf, type CallRow, type KeptRow } from "./received.ts";

// The cards of what was just added, which glow for a moment. The page centers on the first.
export const Added = createContext<readonly string[]>([]);

function FileCard({ file, row }: { file: RecordNode; row: CallRow }) {
  const card = useRef<HTMLButtonElement>(null), added = useContext(Added), spot = spotOf(row.id, file.id), first = added[0] === spot, gaps = row.gaps.get(file.id), line = row.line(file);
  useEffect(() => {
    if (!first) return;
    const show = () => { card.current?.focus({ preventScroll: true }); card.current?.scrollIntoView({ block: "center" }); };
    show();
    // Again once the page has laid itself out: a scroll started sooner stops short.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(show); });
    return () => cancelAnimationFrame(frame);
  }, [first]);
  return <button type="button" ref={card} className={added.includes(spot) ? "filecard justadded" : "filecard"} data-act="record" data-val={file.id} onClick={() => openPopup("record", { id: file.id })}>
    {(file.date || gaps || ["scan", "imaging"].includes(file.kind)) && <span className="filecard-top">{file.date && <time>{shown(dayOf(file))}</time>}<RecordTags n={file} gaps={gaps} /></span>}
    <strong>{shown(shorten(recordTitle(file.title), 110))}</strong>{line && <small className="pieces"><Pieces text={line.slice(0, 200)} /></small>}</button>;
}
// A long list is drawn again only when its records change, not each time another list opens.
const Cards = memo(({ files, row }: { files: RecordNode[]; row: CallRow }) => <>{files.map((file) => <FileCard key={file.id} file={file} row={row} />)}</>);

const MoreCards = ({ row, open }: { row: CallRow; open: boolean }) =>
  <button type="button" className="filecard more" data-act="moreCards" data-val={row.id} aria-expanded={open} onClick={(e) => {
    const button = e.currentTarget;
    flushSync(() => unfolded.toggle(row.id));
    button.scrollIntoView({ block: "nearest" });
  }}><strong>{open ? <><Icon name="minus" size={16} />Show Fewer</> : <>{"Expand all " + row.total}<Icon name="plus" size={16} /></>}</strong></button>;

type SectionProps = { title: string; code: string; tag?: ReactNode; children: ReactNode; style?: CSSProperties } & { [name in `data-${string}`]?: string | number };
const Section = ({ title, code, tag, children, ...rest }: SectionProps) => <section className="apicall" {...rest}>
  <div className="apicall-head"><h3>{shown(title)}</h3>{code && <code>{shown(code)}</code>}{tag}</div><div className="apicall-body">{children}</div></section>;

// What one search brought: its cards, then what its records mention that never came.
export function CallSection({ row }: { row: CallRow }) {
  const open = unfolded.use().has(row.id), { color, tag, note, first, rest, missing } = row;
  return <Section title={row.title} code={row.api} tag={<p>{tag && <ArrivalTag {...tag} />}</p>} data-group={row.group} data-depth={color.depth} style={{ "--hue": color.hue } as CSSProperties} {...row.refused && { "data-gap": "" }}>
    {note && <p className="apicall-note">{shown(note)}</p>}
    {first.length + missing.length > 0 && <div className="filecards">
      <Cards files={first} row={row} />
      {missing.map(({ id, title, detail }) => <div key={id} className="filecard absent"><span className="filecard-top"><ArrivalTag state="missing" label="Not received" /></span><strong>{shown(title)}</strong><small>{detail}</small></div>)}
      {open && rest.length > 0 && <div className="filecards-rest"><Cards files={rest} row={row} /></div>}
      {rest.length > 0 && <MoreCards row={row} open={open} />}
    </div>}
  </Section>;
}
export const KeptSection = ({ row }: { row: KeptRow }) => <Section title={row.title} code={row.why} data-refused="" data-group={row.group}>
  <div className="filecards">{row.kept.map(({ title, detail }, i) => <div key={i} className="filecard absent"><strong>{shown(title)}</strong><small className="pieces"><Pieces text={detail} /></small></div>)}</div></Section>;
