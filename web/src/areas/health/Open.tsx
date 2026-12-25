// What a pressed row opens: a look at the row's own line of time, turned to read downward. Every stop is the same shape, and everything on it has happened.
// There is no card: the panel is the line.
// It is a look and no more. Beside the rows it is as high as the sheet of rows: as many stops of the Whole Story as fit in that height, in the order the person reads in.
// The height holds as many stops as it can: they are counted without their words, and the room left over gives words back from the top. A story with too few stops to fill it leaves a shorter panel.
// Under its own row it is the first three.
// Where the story goes on, the line runs on under the last stop and ends in three dots that stand for what is left out, with how many beside them. Under them,
// at the foot, is the one way to the rest: a wide "Whole Story" button. "Make Report" is a quiet line beside the name.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { shown as words } from "../../lib/text.ts";
import { go, setSearch } from "../../nav.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Button } from "../../ui/parts.tsx";
import type { All } from "../overview/parts.tsx";
import { inOrder, landing, oldest, Order, partsOf, StopMark, StopNode } from "./parts.tsx";
import { fitted, wholeOf } from "./stops.ts";
import type { Thread } from "./threads.ts";

// Under its own row a look is three stops. Beside the rows no more than `most` are laid out to be measured.
const look = 3, most = 24;
// How many stops fit beside the rows, down to the foot of the sheet, with the button under them and the dots when stops are left out. Every stop is laid out whole
// so each can be measured: the ones with no room wrap into a second column, out of sight. When the story goes on, the panel is as high as the sheet.
function useRoom(count: number, total: number, side: boolean, of: string) {
  const rail = useRef<HTMLOListElement>(null), [fits, setFits] = useState(count), [bare, setBare] = useState("");
  useLayoutEffect(() => { const el = rail.current, panel = el?.closest<HTMLElement>(".mx-side"), sheet = panel?.parentElement?.querySelector<HTMLElement>(":scope > .th-pic"), button = panel?.querySelector<HTMLElement>(".pn-whole");
    if (!side || !el || !panel || !sheet || !button) { setFits(count); setBare(""); return; }
    const fit = () => { el.classList.add("measure");
      const stops = [...el.children] as HTMLElement[], gap = parseFloat(getComputedStyle(el).rowGap) || 0, high = stops.map((one) => one.getBoundingClientRect().height);
      // A stop's words are the last thing in it: without them it is shorter by their height, the space over them and the gap before them.
      const less = stops.map((one) => { const said = one.querySelector<HTMLElement>(".pn-words"); return said ? said.getBoundingClientRect().height + (parseFloat(getComputedStyle(said).marginTop) || 0) + 2 : 0; });
      el.classList.remove("measure");
      // The rail's own box starts 6 above its first stop and is cut 1 under its last.
      // The dots take the space between them and the stops, less what they are drawn up into the rail, a line of at least 8, the 14 under it, and their own 22.
      const between = parseFloat(getComputedStyle(el.parentElement!).rowGap) || 0, dots = between + 28, under = between + 4 + button.offsetHeight + parseFloat(getComputedStyle(panel).paddingBottom), room = sheet.getBoundingClientRect().bottom - el.getBoundingClientRect().top - 7 - under;
      // With every stop of the story laid out, they may all show, some without their words, and then nothing is left out and there are no dots.
      const every = total <= stops.length ? fitted(high, less, gap, room) : null, all = every?.fits === stops.length, got = all ? every! : fitted(high, less, gap, room - dots);
      // The panel is as high as the sheet whenever the height is what decided what shows.
      el.style.maxHeight = got.fits < stops.length ? Math.ceil(got.height) + 7 + "px" : ""; panel.style.minHeight = (!all || got.bare.length) && got.height <= room - (all ? 0 : dots) ? sheet.offsetHeight + "px" : ""; setFits(got.fits); setBare(got.bare.join(",")); };
    fit(); const watch = new ResizeObserver(fit); watch.observe(panel); watch.observe(sheet); addEventListener("resize", fit);
    return () => { watch.disconnect(); removeEventListener("resize", fit); panel.style.minHeight = ""; }; }, [count, total, side, of]);
  return { rail, fits, bare };
}

// `side`: it is beside the rows, and not under its own. There it has the row's name at its top.
export function Open({ thread, all, side = false }: { thread: Thread; all: All; side?: boolean }) {
  const p = partsOf(thread, all), stops = useMemo(() => wholeOf(thread, p).reverse(), [thread, all]), [old] = oldest.use(), shown = inOrder(stops, old).slice(0, side ? most : look), { rail, fits, bare } = useRoom(shown.length, stops.length, side, thread.key + old), brief = useMemo(() => new Set(bare ? bare.split(",").map(Number) : []), [bare]); // eslint-disable-line react-hooks/exhaustive-deps
  const story = () => setSearch("/health", { pick: thread.key, show: "story" }, { push: true }), left = stops.length - Math.min(fits, shown.length);
  const report = thread.kind === "mine" && <button type="button" className="textbtn pn-report" onClick={() => go("/report", { problem: thread.id }, { step: true })}><Icon name="brief" size={15} />Make Report</button>;
  const order = stops.length > 1 && <Order />;
  return <div className="mx-brief bare pn pn-line">
    {side ? <><div className="pn-top"><h2>{words(thread.name)}</h2>{report}</div>{order}</> : (order || report) && <div className="pn-top">{order || <span />}{report}</div>}
    {/* A pressed stop opens where the whole of it is: on its own stop of the Whole Story. */}
    {shown.length > 0 && <ol ref={rail} className={"pn-rail" + (side ? " fit" : "")} data-more={left > 0 || undefined}>{shown.map((one, n) => <li key={one.key} className={"k-" + one.kind + (one.on ? " on" : "") + (brief.has(n) && n < fits ? " brief" : "")} style={n < fits ? undefined : { visibility: "hidden" }} data-last={n === fits - 1 || undefined}><StopMark kind={one.kind} />
      <StopNode s={one} onOpen={one.open ? () => { landing.set({ key: thread.key, open: one.key }); return story(); } : undefined} /></li>)}</ol>}
    {left > 0 && <span className="pn-dots"><span><i /><i /><i /><small>{left.toLocaleString("en-US")} More</small></span></span>}
    <Button primary className="pn-whole" onPress={story}><span>Whole Story</span><Icon name="next" size={15} /></Button>
  </div>;
}
