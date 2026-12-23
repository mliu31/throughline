import { memo, type ReactNode } from "react";
import { shown } from "../../lib/text.ts";
import { Icon } from "../../ui/Icon.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { looks } from "../map/words.ts";
import type { Tags } from "./about.ts";
import { OpenEntry, Panel } from "./OpenEntry.tsx";
import { rows, usePanel } from "./panels.ts";
import { ProblemTag, TagLine } from "./TagLine.tsx";
import type { Card } from "./timeline.ts";

const Chevron = () => <span className="visit-chevron"><Icon name="next" size={16} /></span>;
// What it is, as the map names it. A visit needs no word for that.
const KindName = ({ kind, word }: Pick<Card, "kind" | "word">) => word && <span className="tl-kind"><Icon name={looks[kind]} size={14} />{word}</span>;
const Day = ({ when: [from, to], day }: Pick<Card, "when" | "day">) => to ? <span className="visitdate">{from} to <br />{to}</span> : day && from ? <time className="visitdate" dateTime={day}>{from}</time> : <span className="visitdate">{from}</span>;
const Says = ({ card: { meta, issues, preview, mine, unsent } }: { card: Card }) => <>{meta && <small className="visitmeta">{shown(meta)}</small>}{issues && <span className="visitreason">{shown(issues)}</span>}{preview && <small className="visitmeta tl-preview">{shown(mine ? "My Notes · " + preview : preview)}</small>}{unsent && <small className="visitmeta">{shown(unsent)}</small>}</>;
interface Props extends Tags { card: Card; note: string; glow: boolean }
const alike = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
// One entry. It is drawn again only when something it shows has changed, however often the records reload. `note` is the record of
// something the patient wrote, which opens as it is. Anything else opens in its place.
export const EntryCard = memo(function EntryCard({ card, note, tags, guesses, glow }: Props) {
  const { id, kind, title, status, count } = card, lit = glow ? " justadded" : "", open = usePanel(id);
  const row = (tagged: ReactNode) => <span className="visit-row"><Day when={card.when} day={card.day} />
    <span className="visit-copy"><span className="visittitle"><strong>{shown(title)}</strong><KindName kind={kind} word={card.word} />{status && <small className="visitstatus">{status}</small>}{tagged}</span><Says card={card} /></span><span className="visit-count">{open ? "" : count}</span><Chevron /></span>;
  return note ? <button type="button" className={"sourcevisit timeline-entry" + lit} data-record-row={note} ref={rows.mark(id)} onClick={() => openPopup("record", { id: note })}>{row(<>{tags.map((tag) => <ProblemTag key={tag.id} title={tag.title} />)}{guesses.map((guess) => <ProblemTag key={guess.id} title={guess.title} look={guess.look} />)}</>)}</button>
    : <Panel id={id} className={"sourcevisit" + lit} summary={row(<TagLine id={id} tags={tags} guesses={guesses} inside={open} />)}><OpenEntry id={id} /></Panel>;
}, (a, b) => a.glow === b.glow && a.note === b.note && alike(a.card, b.card) && alike(a.tags, b.tags) && alike(a.guesses, b.guesses));
