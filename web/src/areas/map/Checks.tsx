import { type ReactNode, useRef, useState } from "react";
import { recordTitle, shorten, titleCase } from "../../../../shared/words.js";
import { shown, today } from "../../lib/text.ts";
import type { Events } from "../../lib/types.ts";
import { Caret, Icon } from "../../ui/Icon.tsx";
import { Button } from "../../ui/parts.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { type Answer, keyOf, type Question, questionsOf, sameOrNot, seasonsAndMonths, suggestion, whenAsked } from "./questions.ts";
import { grouped, once } from "./words.ts";

type Save = (body: Answer | Answer[]) => Promise<void>;
const inQuotes = (words: string, most: number) => "“" + shown(shorten(words.slice(0, 1).toUpperCase() + words.slice(1), most).replace(/“/g, "‘").replace(/”/g, "’")) + "”";
const Ask = ({ words, children }: { words: ReactNode; children: ReactNode }) => <div className="hm-ask"><p>{words}</p><span>{children}</span></div>;

function When({ q, built, save }: { q: Extract<Question, { kind: "date" }>; built: Events; save: Save }) {
  const { scan, words, like, latest, saved } = whenAsked(q, built.events), [another, setAnother] = useState(false), part = useRef<HTMLSelectElement>(null), year = useRef<HTMLSelectElement>(null), day = useRef<HTMLInputElement>(null);
  const unknown = <Button onPress={() => save(saved(""))}>I Don’t Know</Button>;
  if (scan) return <Ask words={shown(words)}><input type="date" ref={day} aria-label="Date of the scan" max={latest} /><Button onPress={() => day.current!.value ? save(saved(day.current!.value)) : day.current!.focus()}>Save</Button>{unknown}</Ask>;
  if (like && !another) return <Ask words={shown(like)}><Button onPress={() => save({ kind: "date", evidence: q.evidence, when: q.shown ?? "" })}>Yes</Button><Button onPress={() => setAnother(true)}>No</Button></Ask>;
  return <Ask words={shown(words)}><select ref={part} aria-label="Season or month" autoFocus={another}><option value="">Not Sure</option>{seasonsAndMonths.map((x) => <option key={x}>{x}</option>)}</select>
    <select ref={year} aria-label="Year"><option value="">Year</option>{Array.from({ length: 60 }, (_, i) => <option key={i}>{+today().slice(0, 4) - i}</option>)}</select>
    <Button onPress={() => year.current!.value ? save(saved([part.current!.value, year.current!.value].filter(Boolean).join(" "))) : year.current!.focus()}>Save</Button>{unknown}</Ask>;
}
function Asked({ q, problem, built, save }: { q: Question; problem: string; built: Events; save: Save }) {
  if (q.kind === "date") return <When q={q} built={built} save={save} />;
  if (q.kind === "same") {
    const { thing, sides } = sameOrNot(q, built), answer = (kind: string) => save({ kind, evidence: q.evidence, with: q.with });
    return <Ask words={<>Is this the same {shown(thing)}?{sides.map((side, i) => <small key={i}><b>{shown(once(side.shown))}</b> in {shown(side.where)}{side.words && <>: {inQuotes(side.words, 150)}</>}</small>)}</>}>
      <Button onPress={() => answer("same")}>Same One</Button><Button onPress={() => answer("different")}>Two Different Ones</Button></Ask>;
  }
  const e = built.events.find((x) => x.id === q.suggest);
  if (!e) return null;
  const { name, when, words, yes, no } = suggestion(e, built.records, problem);
  return <Ask words={<><b>{shown(name)}</b><small>{shown(once(when))}</small>{words && <small>{inQuotes(words, 130)}</small>}</>}><Button onPress={() => save(yes)}>Yes</Button><Button onPress={() => save(no)}>No</Button></Ask>;
}
// About a problem found in the records: the only question there is.
export const Found = ({ onAnswer }: { onAnswer: (yes: boolean) => Promise<void> }) => <section className="hm-check hm-found"><h2>Is This One of Your Problems?</h2>
  <span><Button onPress={() => onAnswer(true)}>Yes</Button><Button onPress={() => onAnswer(false)}>No</Button></span></section>;
// Under a problem's Whole Story: what the rules could not settle, asked once, and the records that are not in it, with the reason.
export function Checks({ problem, title, built, all, onAll, left, onLeft, save }: { problem: string; title: string; built: Events; all: boolean; onAll: (all: boolean) => void; left: boolean; onLeft: (open: boolean) => void; save: Save }) {
  const chart = built.charts[problem];
  if (!chart) return null;
  const list = questionsOf(chart, built.events), some = all ? list : list.slice(0, 4), why = grouped(chart.left, (l) => l.why);
  return <>
    {list.length > 0 && <section className="hm-check"><h2>{shown("To Check (" + list.length + ")")}</h2>
      {some.map((q, i) => [q.kind === "about" && some[i - 1]?.kind !== "about" && <h3 key="suggested">Part of Your {shown(titleCase(title))}?</h3>, <Asked key={keyOf(q)} q={q} problem={problem} built={built} save={save} />])}
      {list.length > 4 && <button type="button" className="th-row th-more" aria-expanded={all} onClick={() => onAll(!all)}><strong>{all ? <><Icon name="minus" size={16} />Show Fewer</> : <><Icon name="plus" size={16} />{"Expand all " + list.length}</>}</strong></button>}</section>}
    {chart.left.length > 0 && <details className="hm-left" open={left} onToggle={(e) => onLeft(e.currentTarget.open)}><summary>{shown("Records Left Out (" + chart.left.length + ")")}<Caret /></summary>
      {[...why].flatMap(([reason, own]) => [<h3 key={reason}>{shown(reason + " (" + own.length + ")")}</h3>, <ul key={reason + " list"}>{own.map((l) => { const r = built.records.find((x) => x.id === l.record);
        return r && <li key={l.record}><button type="button" onClick={() => openPopup("record", { id: r.nodes[0]! })}>{shown(shorten(titleCase(recordTitle(r.title)), 80))}</button></li>; })}</ul>])}</details>}
  </>;
}
