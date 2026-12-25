// My Health's first page, one sheet: every problem and every kind of care as a row, each a line of time, and beside them the one that is picked, told as stops down a line.
// The sheet is set like a book, its parts told apart by their headings and the space between: the patient's problems, then the kinds of care,
// then the problems they said are over, folded away. The way to Problem Suggestions is a small soft yellow pill at the end of the first heading's line,
// and on a phone a soft yellow note above the sheet. What waits there is not listed here: it is not the patient's until they say so.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { shown } from "../../lib/text.ts";
import { setSearch } from "../../nav.ts";
import { Icon } from "../../ui/Icon.tsx";
import type { All } from "../overview/parts.tsx";
import { useRows } from "./Confirm.tsx";
import { Open } from "./Open.tsx";
import { Line, Stand, Years } from "./parts.tsx";
import type { Thread, Threads } from "./threads.ts";

// The panel stays in view while it fits the window. A longer one goes with the page, so one scroll reaches all of it and nothing is cut off.
function Side({ name, children }: { name: string; children: ReactNode }) {
  const box = useRef<HTMLElement>(null), [long, setLong] = useState(false);
  useLayoutEffect(() => { const el = box.current; if (!el) return; const fit = () => setLong(el.offsetHeight > innerHeight - 48); fit();
    const watch = new ResizeObserver(fit); watch.observe(el); addEventListener("resize", fit); return () => { watch.disconnect(); removeEventListener("resize", fit); }; }, []);
  return <section ref={box} className={"ov-panel th-peek mx-side" + (long ? " long" : "")} aria-label={name}>{children}</section>;
}
export function Rows({ all, threads, pick }: { all: All; threads: Threads; pick: string }) {
  const [past, setPast] = useState(false);
  const [tall, setTall] = useState(innerHeight), [wide, setWide] = useState(innerWidth);
  useEffect(() => { const fit = () => { setTall(innerHeight); setWide(innerWidth); }; addEventListener("resize", fit); return () => removeEventListener("resize", fit); }, []);
  // With room beside the rows (1280 wide and up, so the lines of time keep their meaning), what is picked shows in a panel on the right, and something is always picked:
  // the first row to begin with. With less room, a pressed row opens under itself, and pressing it again closes it.
  const aside = wide >= 1280, onPick = (key: string) => void setSearch("/health", { pick: key || undefined });
  const listed = [...threads.mine, ...threads.care], picked = listed.find((one) => one.key === pick) ?? (aside ? listed[0] : undefined);
  // Problems the patient marked resolved are folded away. Picking a row that is folded away opens its part once, and after that only the heading decides.
  const active = threads.mine.filter((one) => !one.resolved), done = threads.mine.filter((one) => one.resolved);
  useEffect(() => { if (listed.find((thread) => thread.key === pick)?.resolved) setPast(true); }, [pick, threads]); // eslint-disable-line react-hooks/exhaustive-deps
  type Group = [name: string, list: Thread[], count: number, fold?: boolean];
  const groups = ([["Problems", active, active.length], ["Specialty", threads.care, threads.care.length], ["Resolved", past ? done : [], done.length, true]] as Group[]).filter(([, , count]) => count);
  // The way to Problem Suggestions is there while something waits on that page, with how many things have a suggestion to answer.
  const { waiting } = useRows(all), some = waiting.suggested.length, unnamed = waiting.unnamed.length, go = () => void setSearch("/health", { show: "confirm" }, { push: true });
  // The pill leans on the word "Problems" beside it, so it is on that heading only. Without that heading the note stands above the sheet at every width.
  const head = groups.some(([name]) => name === "Problems");
  const pill = some > 0 && <button type="button" className="th-pill" onClick={go}>{some + (some === 1 ? " Suggestion" : " Suggestions")}<Icon name="next" size={13} /></button>;
  const note = some > 0 && <button type="button" className={"th-ask" + (head ? "" : " all")} onClick={go}><strong>{some + (some === 1 ? " Problem Suggestion" : " Problem Suggestions")}</strong><span className="th-go">Review</span></button>;
  // With no suggestion left, visits that wait only for their kind of care are reached from the Specialty heading, in the words that ask for it.
  // Without that heading the same quiet line stands above the sheet.
  const cared = groups.some(([name]) => name === "Specialty");
  const whose = !some && unnamed > 0 && <button type="button" className={"textbtn th-all" + (cared ? "" : " out")} onClick={go}>Add Specialty<Icon name="next" size={13} /></button>;
  // A row is as high as the window lets it be. The height is worked out with Resolved folded, so opening it adds rows below and moves nothing above.
  const pitch = Math.max(30, Math.min(40, Math.floor((tall - 236 - groups.length * 72) / Math.max(1, active.length + threads.care.length))));
  // What opens is brought into view where it opened, and no further.
  const opened = useRef<HTMLDivElement>(null);
  useEffect(() => { if (pick) opened.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [pick]);
  let n = 0;
  const row = (thread: Thread): ReactNode => { const on = thread.key === picked?.key, button = <button key={thread.key} type="button" data-key={thread.key} className={"th-row " + thread.kind + " " + thread.state + (on ? " on" : "")} style={{ "--n": n++ } as CSSProperties} aria-expanded={on}
      onClick={() => onPick(on && !aside ? "" : thread.key)}><strong>{shown(thread.name)}</strong><Line thread={thread} threads={threads} /><Stand thread={thread} threads={threads} /></button>;
    return on && !aside ? <div key={thread.key} className="mx-open" ref={opened}>{button}<Open thread={thread} all={all} /></div> : button; };
  return <div className="mx-all">{note}{!cared && whose}<div className={"mx" + (aside ? " side" : " alone")}>
    <section className="ov-panel th-pic" aria-label="Everything being looked after" data-years style={{ "--pitch": pitch + "px" } as CSSProperties}>
      {groups.map(([name, list, count, fold]) => <div key={name} className={"th-group" + (fold ? " fold" : "")}>
        <h2>{fold ? <button type="button" className="th-fold" aria-expanded={past} onClick={() => setPast(!past)}>{name}<small>({count})</small><Icon name="down" size={14} /></button> : <>{name}<small>({count})</small>{name === "Problems" && pill}{name === "Specialty" && cared && whose}</>}</h2>
        {list.map(row)}</div>)}
      <div className="th-foot"><span /><Years threads={threads} /><span /></div>
    </section>
    {aside && picked && <Side key={picked.key} name={picked.name}><Open thread={picked} all={all} side /></Side>}
  </div></div>;
}
