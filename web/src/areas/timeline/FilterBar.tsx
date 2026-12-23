import { Field, Select } from "../../ui/form.tsx";
import { foundWords, guessWords } from "../map/words.ts";
import type { Named } from "./about.ts";
import { pickDates, type Filters, type Offers } from "./timeline.ts";
import type { Change } from "./useFilters.ts";

// One that is set is tinted, so what Clear Filters would clear is plain to see.
const tint = (value: string) => value.trim() ? "set" : undefined;
// `typed` is what was asked for. `filters` is that without what the dates do not hold.
export function FilterBar({ typed, filters, offered, today, change }: { typed: Filters; filters: Filters; offered: Offers; today: string; change: Change }) {
  const day = (key: "from" | "to", label: string) => <Field label={label}><input type="date" className={tint(typed[key])} value={typed[key]} onChange={(e) => change({ [key]: e.target.value }, { quiet: true })} /></Field>;
  const pick = (key: "problem" | "source" | "kind", label: string, every: string, choices: Named[], groups: { label: string; choices: Named[] }[] = []) =>
    <Field label={label}><Select className={tint(filters[key])} value={filters[key]} choices={[{ id: "", title: every }, ...choices]} groups={groups} onChange={(value) => change({ [key]: value })} /></Field>;
  return <div className="timelinefilters tl-filters">
    <Field label="Dates"><Select className={tint(filters.dates === "choose" ? typed.from + typed.to : filters.dates)} value={filters.dates} choices={offered.dates} onChange={(value) => change(pickDates(typed, value, today))} /></Field>
    {filters.dates === "choose" && <div className="timeline-days">{day("from", "From")}{day("to", "To")}</div>}
    {pick("problem", "Problem", "All Problems", [], [{ label: "My Problems", choices: offered.problems.mine }, { label: foundWords, choices: offered.problems.found }, { label: guessWords, choices: offered.problems.guess }])}
    {pick("source", "Source", "All Sources", offered.source)}{pick("kind", "Record type", "All Types", offered.kind)}
    <Field label="Search"><input type="search" className={tint(typed.search)} placeholder="Title, text, or clinician" value={typed.search} onChange={(e) => change({ search: e.target.value })} /></Field>
    <Field label="Group by"><Select value={filters.group} choices={[{ id: "", title: "Nothing" }, { id: "clinician", title: "Clinician" }, { id: "specialty", title: "Specialty" }]} onChange={(value) => change({ group: value })} /></Field></div>;
}
