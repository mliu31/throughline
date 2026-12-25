// My Health: every problem and every kind of care as a line of time, with the one that is picked beside them. A row's Whole Story and
// Problem Suggestions are pages of their own inside it, and Back returns to where the person came from. All of it is drawn from the same events.
import { useRouterState, useSearch } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { changed, loadEvents, useDb } from "../../lib/store.ts";
import { arrived, arriving, goBack, setSearch, type HealthSearch } from "../../nav.ts";
import { Button } from "../../ui/parts.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { Wait } from "../../ui/Wait.tsx";
import { useAll } from "../overview/parts.tsx";
import { Drafts } from "../timeline/Drafts.tsx";
import { useSuggestions } from "../timeline/useSuggestions.ts";
import { ConfirmPage } from "./Confirm.tsx";
import { Rows } from "./List.tsx";
import { landing } from "./parts.tsx";
import { holds } from "./stops.ts";
import { everyOf, threadsOf } from "./threads.ts";
import { seeking } from "../timeline/panels.ts";
import { WholePage } from "./Whole.tsx";
import "./health.css";

// Beside the title on My Health's first page only: a Whole Story and Problem Suggestions are pages for reading and answering.
export function HealthActions() {
  const { demo } = useDb(), inside = useRouterState({ select: (s) => !!(s.location.search as HealthSearch).show });
  if (inside) return null;
  return <div className="pageactions">{demo && <Button look="textbtn" onPress={() => openPopup("scribe", {})}>Try Synthetic Transcript</Button>}<Button icon="plus" onPress={() => openPopup("entry", {})}>Add Entry</Button></div>;
}

export function HealthPage() {
  const { all, error } = useAll(), db = useDb(), { pick = "", show } = useSearch({ from: "/health" });
  const threads = useMemo(() => all ? threadsOf(all.built, all.nodes, all.problems, all.loops, all.day) : null, [all]);
  // A page of its own starts at its top, and Back returns the list to where it was left.
  const leftAt = useRef(0);
  useLayoutEffect(() => { if (show) { leftAt.current = scrollY; scrollTo(0, 0); } else scrollTo(0, leftAt.current); }, [show]);
  // Where a record went after it was linked is shown only by Problem Suggestions, so anywhere else the wish to see it ends.
  const [seeks] = seeking.use();
  useEffect(() => { if (seeks && show !== "confirm") seeking.set(null); }, [seeks, show]);
  // The computer reads new records in the background, so its suggestions arrive while the page is open.
  useSuggestions(db.suggesting);
  // Someone came for one thing that happened. It opens on its own stop of a Whole Story: its problem's, or on no problem its kind of care's.
  // What is on neither is shown by Problem Suggestions, where it waits, or as its records.
  const [coming] = arriving.use(), sought = coming?.page === "/health" ? coming.ids[0] ?? "" : "", home = useMemo(() => sought && threads ? [...threads.mine, ...threads.found, ...threads.care].find((one) => holds(one, sought)) : undefined, [sought, threads]);
  useEffect(() => { if (!home) return; landing.set({ key: home.key, open: sought }); arrived(); void setSearch("/health", { pick: home.key, show: "story" }, { step: true }); }, [home, sought]);
  if (!all || !threads) return error ? <section className="hm-card hm-empty"><h2>My Health Didn’t Open</h2><Button onPress={() => { const ready = loadEvents(); changed(); return ready; }}>Try Again</Button></section> : <Wait page label="Opening My Health" />;
  if (home) return <Wait page label="Opening My Health" />;
  const every = everyOf(threads), back = () => goBack(() => setSearch("/health", { show: undefined })), picked = every.find((one) => one.key === pick);
  if (show === "story" && picked) return <div className="hx"><WholePage key={picked.key} thread={picked} all={all} threads={threads} onBack={back} /></div>;
  // With nothing that is a problem or a kind of care yet, everything that happened is the page.
  return <div className="hx"><Drafts />{!threads.mine.length && !threads.care.length ? <ConfirmPage all={all} /> : show === "confirm" ? <ConfirmPage all={all} onBack={back} /> : <Rows all={all} threads={threads} pick={pick} />}</div>;
}
