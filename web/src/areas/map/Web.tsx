import { drag, select } from "d3";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Events } from "../../lib/types.ts";
import { held, hub, lineOf, type Placed, type Spot, small, turned } from "./arrange.ts";
import { Line, Mark, nearOf, Stage } from "./Mark.tsx";
import { orbit } from "./orbit.ts";
import { layout } from "./shelves.ts";
import { webOf } from "./webPlan.ts";
import { eventName, foundWords, guessWords, legendOf } from "./words.ts";

// The places are worked out once, and again only when there is something new to place.
let last: { key: string; height: number; at: Map<string, Spot> } = { key: "", height: 0, at: new Map() };
function placed(...what: Parameters<typeof layout>) {
  const key = JSON.stringify(what);
  if (last.key !== key) last = { key, ...layout(...what) };
  return last;
}
// Every problem and what ties them together. Anything can be pulled aside for now, and its lines follow.
export function Web({ built, selected, width, pick, onProblem, onPick, onEvent }:
  { built: Events; selected: string[]; width: number; pick: string | null; onProblem: (id: string) => void; onPick: (id: string) => void; onEvent: (problem: string, id: string) => void }) {
  const at = selected.join("\n"), plan = useMemo(() => webOf(built, selected, width), [built, at, width]); // eslint-disable-line
  const { key, height, at: places } = placed(plan.nodes.map(({ id, main, wide, text, up, down }) => ({ id, main, wide, text, up, down })), plan.ties, width, plan.before);
  // Pulled places belong to one layout. Another filter, or another width, starts from its own.
  const [moved, setMoved] = useState<{ key: string; spots: Placed[] } | null>(null), [pulling, setPulling] = useState(false);
  const spots = moved?.key === key ? moved.spots : plan.nodes.map((n): Placed => ({ ...n, ...places.get(n.id)! })), by = new Map(spots.map((p) => [p.id, p]));
  const lines = useMemo(() => plan.ties.map(([a, b]) => ({ ends: [a, b] as [string, string], ...lineOf(by.get(a)!, by.get(b)!, spots, [width, height]) })), [key, moved]); // eslint-disable-line
  // One visit can be a dot over several problems. Pointing at it marks it on all of them.
  const [over, setOver] = useState("");
  const stage = useRef<HTMLDivElement>(null), now = useRef({ key, spots, ties: plan.ties, width, height });
  useEffect(() => { now.current = { key, spots, ties: plan.ties, width, height }; });
  const ids = plan.nodes.map((n) => n.id).join("\n");
  useEffect(() => {
    const marks = select(stage.current!).selectAll<SVGGElement, unknown>(".hm-node");
    let from = { x: 0, y: 0, left: 0, top: 0 }, going = false;
    // A finger keeps scrolling the page. A press that moves less than 4 pixels is still a press.
    marks.call(drag<SVGGElement, unknown>().touchable(() => false).clickDistance(4).container(() => stage.current!)
      .on("start", function (e) { const p = now.current.spots.find(({ id }) => id === this.dataset.node)!; from = { x: p.x, y: p.y, left: e.x, top: e.y }; going = false; })
      .on("drag", function (e) {
        const dx = e.x - from.left, dy = e.y - from.top, id = this.dataset.node!, { key, spots, ties, width, height } = now.current;
        if (!going && Math.hypot(dx, dy) < 4) return;
        going = true;
        setPulling(true);
        const next = turned(spots.map((p) => p.id === id ? held({ ...p, x: from.x + dx, y: from.y + dy }, width, height) : p), ties, id);
        now.current = { ...now.current, spots: next };
        setMoved({ key, spots: next });
      }).on("end", () => setPulling(false)));
    return () => { marks.on(".drag", null); };
  }, [ids]);

  const found = plan.nodes.some((n) => n.found && !n.guess), guesses = plan.nodes.some((n) => n.guess), lit = nearOf(plan.ties, plan.nodes.map((n) => n.id), pick);
  return <><div className={"hm-web" + (pulling ? " pulling" : "")} ref={stage}><Stage width={width} height={height} label="My Problems">
    {lines.map(({ ends, path }) => <Line key={ends.join(" ")} d={path} on={!!pick && ends.includes(pick)} quiet={lit.size < plan.nodes.length} />)}
    {plan.nodes.map((n) => {
      const p = by.get(n.id)!, toward = lines.filter(({ ends }) => ends[0] === n.id).map((line) => line.toward);
      return <g key={n.id}>
        <Mark id={n.id} kind={n.kind} found={n.found} guess={n.guess} label={[n.full, n.guess ? guessWords : n.found && foundWords, n.sub].filter(Boolean).join(", ")} name={n.lines.name} sub={n.lines.sub} x={p.x} y={p.y} r={n.main ? hub : small} above={p.flip} on={pick === n.id} dim={!lit.has(n.id)} onOpen={() => n.main ? onProblem(n.id) : onPick(n.id)} />
        {/* The small dots over a problem are what is on its chart, oldest first, clear of its name and its lines. */}
        {n.main && <g transform={`translate(${p.x} ${p.y})`} className={lit.has(n.id) ? undefined : "dim"}>{orbit(plan.dots.get(n.id)!, toward).map(([e, x, y]) =>
          <g key={e.id} className={"hm-dot k-" + e.kind + (over === e.id ? " same" : "")} onMouseEnter={() => setOver(e.id)} onMouseLeave={() => setOver("")} onClick={() => onEvent(n.id, e.id)}><title>{[eventName(e), e.shown].filter(Boolean).join("\n")}</title><circle cx={x} cy={y} r="9" fill="transparent" /><circle className="dot" cx={x} cy={y} r="6" /></g>)}</g>}</g>;
    })}</Stage></div>
    {(plan.events.length > 0 || found || guesses) && <div className="hm-key">{found && <span className="found"><i />{foundWords}</span>}{guesses && <span className="found guess"><i />{guessWords}</span>}{legendOf(plan.events).map(([name, kind]) => <span key={kind} className={"k-" + kind}><i />{name}</span>)}</div>}</>;
}
