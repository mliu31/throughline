import { useLayoutEffect } from "react";
import { api } from "../../lib/api.ts";
import { db, useDb } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import type { GatherItem } from "../../lib/types.ts";
import { go } from "../../nav.ts";
import type { PopupProps } from "../../popups.ts";
import { titleCase } from "../../../../shared/words.js";
import { Button, Disclosure, IconButton } from "../../ui/parts.tsx";
import { closePopup, DoneButton, failure, openPopup, Popup, PopupFoot } from "../../ui/popup.tsx";
import { advance, begin, connectAthenahealth, finish, followRefresh, showGap } from "./follow.ts";
import { personalOnly } from "./personal.tsx";
import { arrivedLines, byPortal, gapLines, nextSteps, refreshable, scansWords, statusWords } from "./rules.ts";
import "./connect.css";

// Refresh Data, unless a hospital's sign-in sent the person back (`returned`), or an import is over (`items`).
export const Refresh = personalOnly("Refresh Data", ({ returned, items, another }: PopupProps["refresh"]) =>
  items ? <Summary items={items} another={another} /> : returned ? <Following /> : <Choose />);
// Back from a sign-in, the refresh goes on by itself. The line across the top shows where it is, or the summary opens when it is over.
function Following() {
  useLayoutEffect(() => { closePopup(); followRefresh(); }, []);
  return <Popup title="Refresh Data" />;
}

// Pick one health system, one portal's, or all of them. A refresh that was left halfway can be started again here.
function Choose() {
  const systems = refreshable(useDb()), ready = systems.filter((system) => system.ready).map(({ id }) => id), portals = byPortal(systems);
  return <Popup title="Refresh Data" afterTitle={ready.length > 0 && <Button primary icon="refresh" className="refreshevery" title="Refresh all" aria-label="Refresh all" onPress={() => begin(ready)}>All</Button>}>
    {!systems.length ? <><p>Connect a health system’s portal first.</p><PopupFoot><Button primary icon="plus" onPress={() => openPopup("addData", {})}>Add Data</Button></PopupFoot></>
      : <>{portals.map(({ name: portal, systems: rows, together }) => <section key={portal} className="refreshgroup" aria-label={portal || undefined}>
        {/* A portal is named only when there is more than one. One whose sign-in holds for every practice says so, and has one button for them all. */}
        {portals.length > 1 && portal && <h3><span>{portal + " (" + rows.length + ")"}</span>{together.length > 1 && <><small>One Sign-In</small><Button icon="refresh" aria-label={"Refresh all " + together.length + " at " + portal} onPress={() => begin(together)}>All</Button></>}</h3>}
        <ul className="refreshlist">{rows.map(({ id, name, about, check, again, ready: can }) => <li key={id}><div><strong>{shown(titleCase(name))}</strong><small>{about}</small></div>
          {check ? <Button onPress={() => advance()}>Check It</Button> : can && <IconButton icon="refresh" label={(again ? "Refresh " : "Connect ") + name} onPress={() => begin([id])} />}</li>)}</ul></section>)}
        {!ready.length && <><p>Signing in to portals isn’t set up on this computer yet.</p>
          <Disclosure label="How to Set It Up"><p>Add <code>EPIC_CLIENT_ID</code> or <code>ATHENA_CLIENT_ID</code> to the <code>.env</code> file in the throughline folder, then restart it.</p></Disclosure></>}</>}
  </Popup>;
}

// Closes this popup first, so the letter opens on the Records page, not on top of it.
async function request(items: GatherItem[]) {
  const places = items.map(({ id, name }) => db().sources[id]?.name || name);
  await finish();
  await go("/records", {});
  openPopup("requestRecords", { places });
}
// Scans from a disc, a folder or a ZIP.
async function importScans() {
  await api("gather-clear", {});
  openPopup("importData", {});
}
// After every import: what came in, and what the portal could not send. One athenahealth sign-in can reach another practice.
function Summary({ items, another }: { items: GatherItem[]; another?: boolean }) {
  const state = useDb(), { ask, again, scans } = nextSteps(state, items), only = items.length === 1 && items[0]!;
  return <Popup title={only ? titleCase(only.name) : "Your Records"} canClose={false}>
    {/* One health system is named in the title. Several are named in the list. */}
    <ul className="gatherlist">{items.map((item) => <li key={item.id} className={item.status}>{!only && <strong>{shown(titleCase(item.name))}</strong>}
      {item.status !== "done" ? <span>{shown(statusWords(item))}</span> : <ul className="gathercounts">{arrivedLines(item).map((words) => <li key={words}>{words}</li>)}
        {gapLines(state, item).map(({ words, refused }) => <li key={words}><Button look="textbtn" onPress={() => showGap(item.id, refused)}>{shown(words)}</Button></li>)}</ul>}</li>)}</ul>
    {/* Portals send the report on a scan, never its images. They come by letter, or from a disc the person has. */}
    {scans > 0 && <p>{scansWords(scans)}{ask.length ? <><Button look="textbtn" onPress={() => request(ask)}>Request the images</Button> or <Button look="textbtn" onPress={importScans}>import them</Button>.</> : "Your records request already asks for them."}</p>}
    <PopupFoot>
      {another && <Button onPress={() => connectAthenahealth()}>Connect Another athenahealth Practice</Button>}
      {ask.length > 0 && !scans && <Button onPress={() => request(ask)}>Request Records</Button>}
      {again.length > 0 && <Button onPress={() => begin(again)}>Try Again</Button>}
      <DoneButton onPress={() => { finish().catch(failure); }} /></PopupFoot>
  </Popup>;
}
