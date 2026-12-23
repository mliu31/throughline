import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { IconButton } from "../../ui/parts.tsx";
import { foundWords, guessWords } from "../map/words.ts";
import type { About, Look } from "./about.ts";
import { foldRows, planPicture, yearsOf, type Dot, type Mark } from "./picture.ts";
import type { Filters } from "./timeline.ts";
import type { Change } from "./useFilters.ts";

const px = (values: CSSProperties) => values;
// The entries as a picture: the years across, or the months of one, and a row for each problem. Everything in it is also a filter.
export function Picture({ shown, ever, all, about, filters, today, change, open }:
  { shown: Mark[]; ever: Mark[]; all: Mark[]; about: About; filters: Filters; today: string; change: Change; open: (id: string) => void }) {
  const { problem, dates, from, to } = filters, scroll = useRef<HTMLDivElement>(null), [room, setRoom] = useState(0), [wide, setWide] = useState(false), [hidden, setHidden] = useState({ before: false, after: false });
  const plan = useMemo(() => planPicture({ shown, ever, all, about, problem, dates: { dates, from, to }, today, room: room || 600 }), [shown, ever, all, about, problem, dates, from, to, today, room]);
  const { rows, problems, folds } = foldRows(plan.rows, wide), years = yearsOf(ever), year = /^\d{4}$/.test(dates) ? dates : "", has = rows.length > 0;
  const measure = () => { const el = scroll.current; if (el) setHidden({ before: el.scrollLeft > 2, after: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 }); };
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const fit = () => { setRoom(el.clientWidth); measure(); }, watch = new ResizeObserver(fit);
    fit();
    watch.observe(el);
    return () => watch.disconnect();
  }, [has]);
  // Opens at the first entry, like the list, and goes back to the first one whenever the rows change.
  const first = Math.min(...rows.flatMap((row) => row.dots.slice(0, 1).map(({ x }) => x))), which = rows.map(({ id, dots }) => id + " " + dots.length).join();
  useLayoutEffect(() => { const el = scroll.current; if (el && room) { el.scrollLeft = Math.max(0, first - 60); measure(); } }, [dates, from, to, plan.width, room > 0, has, which, first]);
  if (!has) return null;
  const earlier = years.findLast((one) => one < year), later = years.find((one) => one > year), names = ([["found", foundWords], ["guess", guessWords], ["maybe", "Not Confirmed Yet"]] as [Look | "maybe", string][]).filter(([look]) => rows.some((row) => look === "maybe" ? row.dots.some((dot) => dot.maybe) : row.look === look));
  return <section className={"tl-card tl-picture" + (plan.months ? " months" : "")} aria-label="Entries by Problem">
    <div className="tl-lanes"><div className="tl-names">
      <div className="tl-top">{year && <><IconButton label="Earlier Year" icon="prev" size={16} disabled={!earlier} onPress={() => change({ dates: earlier! })} /><b>{year}</b><IconButton label="Later Year" icon="next" size={16} disabled={!later} onPress={() => change({ dates: later! })} /></>}</div>
      {rows.map(({ id, title }) => <div key={id} className="tl-name">{id ? <button type="button" title={title} aria-pressed={problem === id} onClick={() => change({ problem: problem === id ? "" : id })}><span>{title}</span></button> : <span>{title}</span>}</div>)}</div>
      <div className={"tl-scroll" + (hidden.before ? " before" : "") + (hidden.after ? " after" : "")} ref={scroll} onScroll={measure}><div className="tl-field" style={px({ width: plan.width })}>
        {plan.columns.map(({ name, under, x, width, year: its }) => {
          const style = px({ left: x, width }), words = <span>{name}{under && <small>{under}</small>}</span>;
          return plan.months || !years.includes(its) ? <div key={x} className="tl-column" style={style}>{words}</div> : <button type="button" key={x} className="tl-column" style={style} aria-label={"Show " + its} onClick={() => change({ dates: its })}>{words}</button>;
        })}
        {rows.map((row) => <div key={row.id} className={"tl-row " + (row.look || "none")}>
          {row.bar && <i className="tl-bar" style={px({ left: row.bar.from, width: row.bar.to - row.bar.from })} />}
          {row.dots.map((dot) => <Spot key={dot.id} dot={dot} open={plan.months ? open : undefined} />)}</div>)}
      </div></div></div>
    {(folds || names.length > 0) && <div className="tl-key">
      {folds && <button type="button" className="textbtn" aria-expanded={wide} onClick={() => setWide(!wide)}>{wide ? "Show Fewer" : "Expand all " + problems}</button>}
      {names.map(([look, words]) => <span key={look} className={"tl-legend " + look}><i className="tl-dot" />{words}</span>)}</div>}
  </section>;
}
// In a year a dot opens its entry. Across all years it only shows there is one, and the year under it is the button.
function Spot({ dot: { id, x, title, when, label, maybe }, open }: { dot: Dot; open: ((id: string) => void) | undefined }) {
  const mark = <i className={"tl-dot" + (maybe ? " maybe" : "")} />, style = px({ left: x });
  if (!open) return <span className="tl-spot" style={style} aria-hidden="true">{mark}</span>;
  const name = title + (when ? ", " + when : "");
  return <button type="button" className="tl-spot" style={style} title={name} aria-label={name} onClick={() => open(id)}>{mark}{label && <span className={"tl-label" + (label.above ? " above" : "")} style={px({ left: label.x - x })}>{label.words}</span>}</button>;
}
