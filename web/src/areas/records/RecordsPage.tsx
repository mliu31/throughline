import { useSearch } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { titleCase } from "../../../../shared/words.js";
import { api } from "../../lib/api.ts";
import { db, reload, useDb } from "../../lib/store.ts";
import { shown, today } from "../../lib/text.ts";
import { arrived, arriving, setSearch } from "../../nav.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Button } from "../../ui/parts.tsx";
import { note, openPopup } from "../../ui/popup.tsx";
import { RequestsSection } from "../requests/RequestsSection.tsx";
import { Added, CallSection, KeptSection } from "./CallSection.tsx";
import { unfolded } from "./kept.ts";
import { Outline } from "./Outline.tsx";
import { landing, oldestRefresh, recordSystems, type System } from "./received.ts";
import { LooseRecords, Panel } from "../timeline/OpenEntry.tsx";
import { looseId } from "../timeline/panels.ts";
import { useListed } from "../timeline/useListed.ts";
import "../timeline/timeline.css";

const AddData = () => <Button icon="plus" primary onPress={() => openPopup("addData", {})}>Add Data</Button>;
export function RecordsActions() {
  const db = useDb(), oldest = oldestRefresh(db);
  return <div className="recordactions">{db.demo ? <small>Sample records</small> : oldest && <small>{"Last refreshed " + oldest}</small>}
    <div className="pageactions"><AddData /><Button icon="refresh" onPress={() => db.demo ? openPopup("workspace", {}) : openPopup("refresh", {})}>Refresh Data</Button></div></div>;
}

async function connect(source: string) {
  const { demo, configured } = db();
  if (demo) return openPopup("workspace", {});
  if (!configured[source]) return openPopup("setUpSystem", { what: source });
  location.assign((await api("connect", { source })).url);
}
async function remove(id: string) {
  await api("health-system-remove", { id });
  await reload();
  note("Health system removed.");
}
const SystemCard = ({ system: { key, title, name, place, about, refreshed, waits, removable, groups } }: { system: System }) => <section className="records-source" id={"records-" + key}>
  <div className="records-source-head"><div><h2>{shown(title)}</h2>{(place || about.length > 0) && <p>{place && <span className="place">{shown(place)}</span>}{about.map((part) => <span key={part}>{shown(part)}</span>)}</p>}</div>
    {refreshed && <small className="refreshed">{"Last refreshed " + refreshed}</small>}
    {waits && <div className="formactions">{removable && <Button look="textbtn" onPress={() => remove(key)}>Remove</Button>}<Button aria-label={"Connect " + shown(name)} onPress={() => connect(key)}>Connect</Button></div>}</div>
  {groups.map(({ name: group, rows }) => <div key={group} className="recordrows">{group && <h3 className="recordgroup">{shown(titleCase(group))}</h3>}
    {rows.map((row) => "kept" in row ? <KeptSection key={row.id} row={row} /> : <CallSection key={row.id} row={row} />)}</div>)}
</section>;

// Records just added: their lists open, the page centers on the first, and they glow for a moment.
function useArrivals(systems: System[]) {
  const [arrival] = arriving.use(), [added, setAdded] = useState<readonly string[]>([]);
  useLayoutEffect(() => {
    if (arrival?.page !== "/records") return;
    const { unfold, spots } = landing(systems, arrival.ids, unfolded.has);
    if (unfold.length) unfolded.add(unfold);
    setAdded(spots);
    arrived();
  }, [arrival, systems]);
  useEffect(() => {
    if (!added.length) return;
    const timer = setTimeout(() => setAdded([]), 2400);
    return () => clearTimeout(timer);
  }, [added]);
  return added;
}
// An address that names a health system opens the page there. The name then leaves the address, so coming back to the page finds it
// where it was left.
function useJump(systems: System[]) {
  const { source } = useSearch({ from: "/records" });
  useEffect(() => {
    if (!source) return;
    const key = ["paper", "imaging"].includes(source) ? "files" : source;
    // After the router's own scroll to the top of a page just opened.
    const frame = requestAnimationFrame(() => {
      if (systems[0]?.key !== key) document.getElementById("records-" + key)?.scrollIntoView();
      void setSearch("/records", { source: undefined });
    });
    return () => cancelAnimationFrame(frame);
  }, [source]);
}

// Records that are under no visit, after the health systems, the latest first as the page is: each can be linked to one from here.
function Unlinked() {
  const { all } = useListed(), loose = useMemo(() => [...all.loose.filter((n) => n.date).reverse(), ...all.loose.filter((n) => !n.date)], [all]);
  if (!loose.length) return null;
  return <section className="records-source tl-loose" id="records-unlinked"><Panel id={looseId} className="unlinked-records" summary={<><h2>Not Linked to a Visit ({loose.length.toLocaleString("en-US")})</h2><span className="visit-chevron"><Icon name="next" size={16} /></span></>}><LooseRecords records={loose} /></Panel></section>;
}

export function RecordsPage() {
  const db = useDb(), systems = useMemo(() => recordSystems(db, today()), [db]), page = useRef<HTMLDivElement>(null), added = useArrivals(systems);
  useJump(systems);
  if (!systems.length) return <><div className="records-start"><p>Add the hospitals and clinics you have been to. Each one needs your portal sign-in to import.</p><div className="formactions"><AddData /></div></div><RequestsSection /></>;
  return <div className="records-layout"><div ref={page}><RequestsSection /><div className="records-by-source"><Added.Provider value={added}>{systems.map((system) => <SystemCard key={system.key} system={system} />)}</Added.Provider><Unlinked /></div></div>
    <Outline systems={systems} page={page} /></div>;
}
