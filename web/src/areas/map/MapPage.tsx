import { useRouterState, useSearch } from "@tanstack/react-router";
import { type MouseEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { titleCase } from "../../../../shared/words.js";
import { api } from "../../lib/api.ts";
import { changed, loadEvents, nodeOf, reload, useEvents } from "../../lib/store.ts";
import type { Events } from "../../lib/types.ts";
import { go, type MapSearch, setSearch } from "../../nav.ts";
import { Button } from "../../ui/parts.tsx";
import { openPopup, popupOpen } from "../../ui/popup.tsx";
import { Wait } from "../../ui/Wait.tsx";
import { Since, useAll } from "../overview/parts.tsx";
import { Checks, Found } from "./Checks.tsx";
import { opened } from "./onMap.ts";
import { openNodes, Peek } from "./Peek.tsx";
import { Picker } from "./Picker.tsx";
import { ProblemPage } from "./Problem.tsx";
import type { Answer } from "./questions.ts";
import { charted, namedIn, oneEach } from "./records.ts";
import { Web } from "./Web.tsx";

// The problems the address asks for that there are (one problem arrives as a word, not a list), and the one problem on screen when there is only one.
function onScreen({ problems }: Events, search: MapSearch) {
  const known = [search.problem ?? []].flat().filter((id) => problems.some((p) => p.id === id)), selected = known.length === problems.length && known.length > 1 ? [] : known;
  return { selected, id: selected.length === 1 ? selected[0]! : problems.length === 1 ? problems[0]!.id : "" };
}
// The title row is drawn before the page is, so it reads the address itself.
export function MapActions() {
  const { events } = useEvents(), search = useRouterState({ select: (s) => s.location.search }) as MapSearch, id = events ? onScreen(events, search).id : "", empty = !!events && !!id && !charted(events, id).length;
  // With nothing on its chart there is nothing to report. Add Entry is beside the title, on every view.
  return <div className="pageactions">{id && !empty && <Button primary icon="brief" onPress={() => go("/report", { problem: id })}>Make Report</Button>}</div>;
}

const Empty = ({ title, children }: { title: string; children: ReactNode }) => <div className="hm-card hm-empty"><h2>{title}</h2>{children}</div>;
export function MapPage() {
  const { events: built, error } = useEvents();
  return <div id="healthmap">{!built && !error ? <Wait page label="Opening your Health Map" />
    : !built ? <Empty title="Your Map Didn’t Open"><Button onPress={() => { const ready = loadEvents(); changed(); return ready; }}>Try Again</Button></Empty>
    : !built.problems.length ? <Empty title="What Are You Dealing With?"><Button primary icon="plus" onPress={() => openPopup("entry", { kind: "problem" })}>Add New Problem</Button></Empty>
    : <OpenMap built={built} />}</div>;
}

const isNarrow = () => innerWidth <= 760;
// The width there is to draw in. After a resize it is read once things are still, since every width has its own places.
function useRoom() {
  const [stage, setStage] = useState<HTMLDivElement | null>(null), [room, setRoom] = useState({ width: 0, narrow: isNarrow() });
  useLayoutEffect(() => {
    if (!stage) return;
    let wait: ReturnType<typeof setTimeout>;
    const read = () => setRoom((was) => !stage.clientWidth || was.width === stage.clientWidth && was.narrow === isNarrow() ? was : { width: stage.clientWidth, narrow: isNarrow() });
    read();
    const watcher = new ResizeObserver(() => { clearTimeout(wait); wait = setTimeout(read, 120); });
    watcher.observe(stage);
    return () => { clearTimeout(wait); watcher.disconnect(); };
  }, [stage]);
  return { stage, setStage, ...room };
}
// The corner for the details that hides the least of what is lit.
function cornerFor(stage: HTMLElement, card: HTMLElement) {
  const a = stage.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = card, lit = [...stage.querySelectorAll(".hm-node:not(.dim)")].map((n) => [n.getBoundingClientRect(), n.classList.contains("on") ? 5 : 1] as const);
  const hides = (where: string) => {
    const left = where.includes("left") ? a.left + 16 : a.right - 16 - w, top = where.includes("low") ? a.bottom - 12 - h : a.top + 12;
    return lit.reduce((sum, [b, weight]) => sum + weight * Math.max(0, Math.min(left + w, b.right) - Math.max(left, b.left)) * Math.max(0, Math.min(top + h, b.bottom) - Math.max(top, b.top)), 0);
  };
  return ["", " left", ...h > a.height - 24 ? [] : [" low", " left low"]].map((where) => [hides(where), where] as const).sort((x, y) => x[0] - y[0])[0]![1];
}
const node = (id: string) => `[data-node="${CSS.escape(id)}"]`;

function OpenMap({ built }: { built: Events }) {
  const search = useSearch({ from: "/map" }), { problems } = built, { selected, id } = onScreen(built, search), problem = problems.find((p) => p.id === id), at = id || selected.join("\n"), events = useMemo(() => id ? charted(built, id) : [], [built, id]);
  const { all } = useAll(), standing = all?.problems.find((one) => one.id === id), [open, setOpen] = opened.use(), e = open.at === at ? built.events.find((x) => x.id === open.pick) : undefined, pick = e?.id ?? null;
  const { stage, setStage, width, narrow } = useRoom(), page = useRef<HTMLDivElement>(null), card = useRef<HTMLElement>(null), [corner, setCorner] = useState(""), [under, setUnder] = useState(0);

  // Where the keyboard goes once what was asked for is drawn. If it is not there soon, it never will be.
  const next = useRef({ what: "", until: 0 }), [, draw] = useReducer((n: number) => n + 1, 0);
  const focus = (what: string) => { next.current = { what, until: Date.now() + 3000 }; draw(); };
  useEffect(() => {
    const { what, until } = next.current, el = what && Date.now() < until && page.current?.querySelector<HTMLElement>(what);
    if (el) { next.current.what = ""; el.focus({ preventScroll: true }); }
  });
  useLayoutEffect(() => {
    const dot = stage?.querySelector(".hm-node.on");
    if (!stage || !dot || !card.current) return;
    // On a phone the details cover the bottom of the screen, so what was tapped moves up above them. The page gets that much longer, so it can.
    setUnder(narrow ? card.current.offsetHeight + 24 : 0);
    if (narrow) window.scrollBy(0, Math.max(0, dot.getBoundingClientRect().bottom + 12 - card.current.getBoundingClientRect().top));
    else setCorner(cornerFor(stage, card.current));
  }, [stage, pick, width, narrow, at, built, under]);

  const close = () => setOpen((was) => ({ ...was, pick: null })), closeTo = (which: string) => { close(); focus(node(which)); };
  const pickOne = (which: string) => { if (pick === which) return closeTo(which); setOpen((was) => ({ ...was, at, pick: which })); focus(".hm-peek h2"); };
  // Heard before the page's own parts hear it, so one press closes one thing: a popup or an open list goes first.
  useEffect(() => {
    if (!pick) return;
    const escape = (press: globalThis.KeyboardEvent) => { if (press.key === "Escape" && !popupOpen() && !document.body.classList.contains("drawer") && !(press.target as Element).closest(".picker[open]")) closeTo(pick); };
    document.addEventListener("keydown", escape, true);
    return () => document.removeEventListener("keydown", escape, true);
  }, [pick]); // eslint-disable-line
  // The problems on screen are in the address, so Back returns to the ones before.
  const show = (ids: string[], push: boolean, what: string | null = null) => { setOpen((was) => ({ ...was, at: ids.join("\n"), pick: what })); return setSearch("/map", { problem: ids.length ? ids : undefined, all: undefined }, { push }); };
  const openProblem = async (which: string) => { const ready = show([which], true); focus(".hm-bar summary"); await ready; window.scrollTo(0, 0); };
  // The map stays on a problem while it becomes the patient's own under a new id: both are in the address until the old one is gone.
  const answerFound = async (which: string, yes: boolean) => {
    const { problem: mine } = await api("found-problem", { id: which, yes });
    if (mine) await setSearch("/map", { problem: [which, mine] });
    await loadEvents();
    setOpen((was) => ({ ...was, at: mine ?? "", pick: null }));
    await setSearch("/map", { problem: mine ? [mine] : undefined, all: undefined });
    void reload();
    focus(".hm-bar summary");
  };
  const save = async (body: Answer | Answer[]) => { for (const one of [body].flat()) await api("answer", one); await loadEvents(); };
  // Where the records name a found problem. On a chart with nothing to show, this is all there is.
  const named = problem?.found ? oneEach(built, namedIn(built, problem), (node) => nodeOf(node)) : [], sources = problem && named.length > 0 && <Button look={events.length ? "textbtn" : "btn"} icon={events.length ? undefined : "note"} onPress={() => openNodes(titleCase(problem.title), named)}>{named.length > 1 ? "Open " + named.length + " Records" : "Open Record"}</Button>;
  const away = (press: MouseEvent) => { if (pick && !(press.target as Element).closest(".hm-peek, .hm-node, .hm-dot")) close(); };
  const bar = <div className="hm-bar">
    <Picker problems={problems} selected={selected} only={id} onChange={(ids) => show(ids, false)} />
    {selected.length > 0 && problems.length > 1 && <Button look="textbtn" onPress={() => { const ready = show([], true); focus(".hm-bar summary"); return ready; }}>All Problems</Button>}
    {standing && <Since s={standing} />}
    {problem && !problem.found && <span className="hm-resolve"><Button look="textbtn" onPress={() => openPopup("resolution", { id })}>{problem.resolvedOn ? "Edit Resolution Date" : "Mark Resolved"}</Button></span>}
    {problem?.found && events.length > 0 && <span className="hm-resolve">{sources}</span>}</div>;
  const asks = problem?.found ? <Found key={id} onAnswer={(yes) => answerFound(id, yes)} /> : problem && <Checks key={id} problem={id} title={problem.title} built={built} all={!!search.all} onAll={() => setSearch("/map", { all: true })} left={open.left} onLeft={(left) => setOpen((was) => ({ ...was, left }))}
    save={async (body) => { await save(body); focus(".hm-check button"); }} />;
  // One problem is its own chart, with who was seen under it. Several, or all of them, are the map.
  if (problem && all && standing && events.length) return <div ref={page}><ProblemPage s={standing} all={all} bar={bar} save={save} start={pick} onStarted={close}>{asks}</ProblemPage></div>;
  return <div ref={page} style={pick && narrow ? { paddingBottom: under } : undefined}><section className="hm-card">{bar}
    <div className="hm-stage" ref={setStage} onClick={away}>
      {width > 0 && (problem ? <div className="hm-empty">{problem.found ? <><h2>No Visits to Show</h2>{sources}</> : <h2>Nothing Here Yet</h2>}</div>
        : <Web built={built} selected={selected} width={width} pick={pick} onProblem={openProblem} onPick={pickOne} onEvent={(which, event) => { void show([which], true, event); focus(".hm-peek h2"); }} />)}
      {width > 0 && e && !problem && <Peek key={e.id} e={e} built={built} problem="" where={narrow ? "" : corner} box={card} onClose={() => closeTo(e.id)} save={save} />}</div></section>
    {asks}</div>;
}
