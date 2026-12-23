import { Fragment, useRef } from "react";
import { useEvents } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import { IconButton } from "../../ui/parts.tsx";
import { untagged, type About } from "./about.ts";
import { EntryCard } from "./EntryCard.tsx";
import { pageOf } from "./paging.ts";
import { cardsOf, type Found } from "./timeline.ts";
import { turnTo } from "./useFilters.ts";

// The entries, ten at a time, oldest first.
export function Listing({ found: { items, summary }, start, group, single, about, glow }: { found: Found; start: number; group: string; single: boolean; about: About; glow: string }) {
  const page = pageOf(items, start), { events: built } = useEvents(), cards = cardsOf(page.items.map((item) => item.entry), group, single, built?.records), top = useRef<HTMLElement>(null);
  const turn = async (at: number) => { await turnTo(at); top.current?.focus({ preventScroll: true }); top.current?.scrollIntoView({ block: "start" }); };
  if (!items.length) return <section className="tl-card tl-none"><p>Nothing matches these filters.</p></section>;
  return <section className="records-source tl-list" ref={top} tabIndex={-1} aria-label="Entries"><p id="timeline-count" role="status">{shown(summary)}</p>
    <div className="sourcevisits">{page.items.map(({ id, group: name, entry }, i) => <Fragment key={id}>{name && name !== page.items[i - 1]?.group && <h3 className="timeline-group">{shown(name)}</h3>}
      <EntryCard card={cards[i]!} note={entry.kind === "note" ? entry.records[0]?.id || "" : ""} {...about.of.get(id) || untagged} glow={glow === id} /></Fragment>)}</div>
    {page.total > page.items.length && <nav className="tl-pager" aria-label="Pages"><IconButton label="Earlier Entries" icon="prev" disabled={page.before === null} onPress={() => turn(page.before!)} />
      <span>{page.from} to {page.to} of {page.total.toLocaleString("en-US")}</span><IconButton label="Later Entries" icon="next" disabled={page.after === null} onPress={() => turn(page.after!)} /></nav>}</section>;
}
