import { useCallback, useDeferredValue, useEffect, useMemo } from "react";
import { dateRange } from "../../../../shared/history.js";
import { changed, loadEvents, useDb, useEvents } from "../../lib/store.ts";
import { today } from "../../lib/text.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Button } from "../../ui/parts.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { Wait } from "../../ui/Wait.tsx";
import { aboutEntries, sameProblem } from "./about.ts";
import { Entries } from "./context.ts";
import { Drafts } from "./Drafts.tsx";
import { within } from "./entries.ts";
import { FilterBar } from "./FilterBar.tsx";
import { Listing } from "./Listing.tsx";
import { LooseRecords, Panel } from "./OpenEntry.tsx";
import { pageWith } from "./paging.ts";
import { changedWorkspace, looseId, seeking } from "./panels.ts";
import { Picture } from "./Picture.tsx";
import { found, marksOf, noFilters, offeredOnly, offers, oneSource } from "./timeline.ts";
import { useArriving } from "./useArriving.ts";
import { useClear, useFilters, usePageStart } from "./useFilters.ts";
import { useListed } from "./useListed.ts";
import { useSuggestions } from "./useSuggestions.ts";
import "./timeline.css";

export function TimelineActions() {
  const { demo } = useDb(), clear = useClear();
  return <div className="pageactions tl-actions">{demo && <Button look="textbtn" onPress={() => openPopup("scribe", {})}>Try Synthetic Transcript</Button>}
    {clear && <Button primary icon="close" className="atright" onPress={clear}>Clear Filters</Button>}</div>;
}

// The page shows the same events as the map, so it waits for them the same way.
export function TimelinePage() {
  const { events, error } = useEvents();
  return events ? <OpenTimeline /> : error ? <section className="tl-card tl-failed"><h2>Your Timeline Didn’t Open</h2><Button onPress={() => { const ready = loadEvents(); changed(); return ready; }}>Try Again</Button></section>
    : <Wait page label="Opening your Timeline" />;
}

function OpenTimeline() {
  const db = useDb(), { nodes, edges, sources } = db, { all, events } = useListed(), [typed, change] = useFilters(), clear = useClear(), now = today();
  const about = useMemo(() => aboutEntries({ nodes, edges }, all.entries, events), [nodes, edges, all, events]);
  const { dates, from, to } = typed, range: string[] | null = useMemo(() => dateRange({ dates, from, to }, now), [dates, from, to, now]), held = useMemo(() => within(all, range), [all, range]);
  const offered = useMemo(() => offers(db, all, held, about, !!range), [sources, all, held, about, range]), filters = offeredOnly({ ...typed, problem: sameProblem(typed.problem, about.problems) }, offered);
  // Letters show as they are typed, and the list follows as soon as it can.
  const search = useDeferredValue(filters.search), { problem, source, kind, group } = filters;
  const [result, ever] = useMemo(() => { const by = { ...noFilters, problem, source, kind, group, search }; return [found(db, held, about, by), marksOf(found(db, all, about, by).items.map((item) => item.entry))] as const; }, [sources, all, held, about, problem, source, kind, group, search]);
  const marks = useMemo(() => marksOf(result.items.map((item) => item.entry)), [result]), every = useMemo(() => marksOf(all.entries), [all]), start = pageWith(usePageStart(), result.items.length);
  const entries = useMemo(() => ({ entries: new Map(all.entries.map((entry) => [entry.id, entry])), about: about.of }), [all, about]), single = useMemo(() => oneSource(nodes), [nodes]);
  useSuggestions(db.suggesting);
  useEffect(() => { if (changedWorkspace(db.workspace)) change(noFilters, { quiet: true }); }, [db.workspace]);
  // A choice the new dates do not hold is gone for good, as a person would expect of a filter that now says "All".
  const lost = { dates: filters.dates, source, kind, problem };
  useEffect(() => { if (Object.entries(lost).some(([key, value]) => typed[key as keyof typeof lost] !== value)) change(lost, { quiet: true }); });
  const glow = useArriving(result.items, result.loose, start, clear), open = useCallback((id: string) => seeking.set({ id, records: [] }), []);
  if (!all.entries.length && !all.loose.length) return <><Drafts /><section className="tl-card tl-failed"><h2>Nothing Here Yet</h2><Button primary icon="plus" onPress={() => openPopup("addData", {})}>Add Data</Button></section></>;
  return <Entries.Provider value={entries}><Drafts />
    <FilterBar typed={typed} filters={filters} offered={offered} today={now} change={change} />
    <Picture shown={marks} ever={ever} all={every} about={about} filters={filters} today={now} change={change} open={open} />
    {(all.entries.length > 0 || !result.loose.length) && <Listing found={result} start={start} group={group} single={single} about={about} glow={glow} />}
    {result.loose.length > 0 && <section className="records-source tl-loose"><Panel id={looseId} className="unlinked-records" summary={<><h2>Not Linked to a Visit ({result.loose.length.toLocaleString("en-US")})</h2><span className="visit-chevron"><Icon name="next" size={16} /></span></>}><LooseRecords records={result.loose} /></Panel></section>}
  </Entries.Provider>;
}
