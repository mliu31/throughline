import type { ReactNode } from "react";
import { shown } from "../../lib/text.ts";
import type { RecordNode } from "../../lib/types.ts";
import { Disclosure } from "../../ui/parts.tsx";
import { Wait } from "../../ui/Wait.tsx";
import { hasPage, paperBlocks, paperStart, readingNotes, startOf, unreadable, type Block } from "./record.ts";
import { usePaperWords } from "./reading.ts";

export const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="rec-part"><h3>{shown(title)}</h3>{children}</section>;
export const Words = ({ text }: { text: string }) => <p className="rec-words">{shown(text)}</p>;
// Long words show their start. "Read All of It" carries on in place: the start gives way to the whole, in the same type.
export function LongWords({ text }: { text: string }) {
  const start = startOf(text);
  return start ? <div className="rec-long"><Words text={start} /><Disclosure label="Read All of It"><Words text={text} /></Disclosure></div> : <Words text={text} />;
}

function Piece({ block }: { block: Block }) {
  switch (block.type) {
    case "heading": return <h4 className="doc-h">{shown(block.text)}</h4>;
    case "sub": return <h5 className="doc-sub">{shown(block.text)}</h5>;
    case "para": return <p className="doc-p">{shown(block.text)}</p>;
    case "lines": return <p className="doc-lines">{block.lines.map((line, i) => <span key={i}>{i > 0 && <br />}{shown(line)}</span>)}</p>;
    case "list": return <ul className="doc-list">{block.items.map((item, i) => <li key={i}>{shown(item)}</li>)}</ul>;
    case "rows": return <dl className="rec-facts doc-rows">{block.rows.map(([label, value, nested], i) =>
      <div key={i} className={nested ? "nested" : undefined}><dt>{shown(label)}</dt><dd><span>{shown(value)}</span></dd></div>)}</dl>;
  }
}
const pieces = (blocks: Block[]) => blocks.map((block, i) => <Piece key={i} block={block} />);
function Paper({ text, n }: { text: string; n: RecordNode }) {
  const blocks = paperBlocks(text, n), start = paperStart(blocks);
  if (!blocks.length) return <div className="rec-page"><LongWords text={text} /></div>;
  if (start === blocks.length) return <div className="doc">{pieces(blocks)}</div>;
  return <div className="rec-long"><div className="doc doc-start">{pieces(blocks.slice(0, start))}</div><Disclosure label="Read All of It"><div className="doc">{pieces(blocks)}</div></Disclosure></div>;
}
export function FullText({ n }: { n: RecordNode }) {
  const found = usePaperWords(n);
  if (!hasPage(n)) return null;
  const notes = found?.text && readingNotes(found);
  return <Part title="Full text">
    {!found ? <Wait line now label="Reading the page">A scan can take a minute.</Wait>
      : !found.text ? <p className="meta">{unreadable(found)}</p>
      : <>{notes && <p className="meta">{notes}</p>}<Paper text={found.text} n={n} /></>}
  </Part>;
}
