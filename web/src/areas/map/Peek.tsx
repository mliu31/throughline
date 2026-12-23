import { type Ref, useLayoutEffect, useRef, useState } from "react";
import { shorten } from "../../../../shared/words.js";
import { nodeOf } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import type { Events, HealthEvent } from "../../lib/types.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Button, IconButton } from "../../ui/parts.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { nodesOf, oneEach } from "./records.ts";
import type { Answer } from "./questions.ts";
import { besideKind, eventName, inRows, joined, kindName, looks, peopleOf, placesOf, saidAbout } from "./words.ts";
import "./map.css"; // the card is used outside the map too, and brings its looks with it

export const inQuotes = (words: string, most: number) => "“" + shown(shorten(words.slice(0, 1).toUpperCase() + words.slice(1), most).replace(/“/g, "‘").replace(/”/g, "’")) + "”";
const helps = [["yes", "Yes"], ["little", "A Little"], ["no", "No"]] as const, returns = [["yes", "Yes"], ["no", "No"]] as const;
const Choice = ({ title, kind, e, list, save }: { title: string; kind: "helped" | "back"; e: HealthEvent; list: readonly (readonly [string, string])[]; save: (body: Answer) => Promise<void> }) =>
  <div className="hm-went"><small>{title}</small><div className="hm-seg" role="group" aria-label={title}>{list.map(([value, name]) =>
    <Button key={value} look="" aria-pressed={e[kind] === value} onPress={() => save({ kind, evidence: e.evidence[0]?.id ?? "", value: e[kind] === value ? null : value })}>{name}</Button>)}</div></div>;
// Opens the one record there is, or a list of them.
export const openNodes = (title: string, ids: string[]) => ids.length === 1 ? openPopup("record", { id: ids[0]! }) : openPopup("eventRecords", { title, ids });
// What was clicked on the map: who, where, when, what was said, and how it went.
export function Peek({ e, built, problem, where, box, onClose, save }: { e: HealthEvent; built: Events; problem: string; where: string; box: Ref<HTMLElement>; onClose: () => void; save: (body: Answer) => Promise<void> }) {
  const name = besideKind(eventName(e), e), people = peopleOf(e).filter((x) => !name.includes(x)), places = placesOf(e), opens = oneEach(built, nodesOf(built, e.records), (id) => nodeOf(id)), count = opens.length;
  const facts = [joined(people), e.kind === "injury" ? "" : places.filter((x) => x !== name).join(", "), e.kind === "scan" && e.dated === "written" ? "Printed " + e.shown : e.shown].filter(Boolean);
  const said = saidAbout(e, built.records, problem), only = e.places.length === 1 && places[0];
  // Words fade out where there are more of them above or below.
  const words = useRef<HTMLDivElement>(null), [fade, setFade] = useState(""), look = () => { const el = words.current; if (el) setFade((el.scrollTop > 4 ? " above" : "") + (el.scrollTop < el.scrollHeight - el.clientHeight - 4 ? " below" : "")); };
  useLayoutEffect(() => { const watcher = new ResizeObserver(look); look(); watcher.observe(words.current!); return () => watcher.disconnect(); }, []);
  return <section className={"hm-peek" + where} aria-label={shown(name)} ref={box}>
    <div className="hm-peektop"><span className={"hm-kind k-" + e.kind}><Icon name={looks[e.kind]} size={13} />{kindName(e)}</span><IconButton label="Close" icon="close" title={undefined} onPress={onClose} /></div>
    <div className={"hm-words" + fade} ref={words} onScroll={look}><h2 tabIndex={-1}>{shown(shorten(name, 110))}</h2>
    {facts.length > 0 && <p className="hm-facts">{facts.map((fact, i) => <span key={i}>{i > 0 && <br />}{shown(fact)}</span>)}</p>}
    {said.map(([from, words]) => <p key={from} className="hm-said">{!(e.kind === "note" || said.length === 1 && from === only && e.kind !== "injury") && <small>{shown(from)}</small>}{said.length > 1 ? inQuotes(inRows(words, 3), 999) : inQuotes(words, 270)}</p>)}
    {["visit", "treatment"].includes(e.kind) && !e.vaccine && <div className="hm-answers"><Choice title="Did it help?" kind="helped" e={e} list={helps} save={save} />
      {e.kind === "visit" && <Choice title="Would you go back?" kind="back" e={e} list={returns} save={save} />}</div>}</div>
    <div className="hm-peekfoot"><Button icon="note" onPress={() => openNodes(name, opens)}>{count > 1 ? "Open " + count + " Records" : "Open Record"}</Button></div></section>;
}
