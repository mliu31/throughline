import { memo, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api.ts";
import { db, reload, useDb } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import { Field } from "../../ui/form.tsx";
import { Button } from "../../ui/parts.tsx";
import { clearFailure, note, openPopup, Popup } from "../../ui/popup.tsx";
import { Wait } from "../../ui/Wait.tsx";
import { connect } from "./follow.ts";
import { latest } from "./latest.ts";
import { personalOnly } from "./personal.tsx";
import { enough, matchAbout, searchWords, type Match } from "./rules.ts";

// What the line under the box holds while a search is on its way: the app's mark stands in for it.
const searching = "searching";
const ask = (typed: string) => api<Match[]>("health-systems?platform=epic&q=" + encodeURIComponent(typed));
// One button goes all the way to the portal's sign-in. Each health system is in the list once.
async function connectTo({ id, name }: Match) {
  if (!db().sources[id]) {
    await api("health-system", { id, name });
    await reload();
  }
  await connect(id, { back: true });
}
const Found = memo(({ item, connected }: { item: Match; connected: boolean }) => <li><div><strong>{shown(item.name)}</strong><small>{shown(matchAbout(item))}</small></div>
  {connected ? <span className="meta">Connected</span> : <Button primary aria-label={"Connect " + item.name} onPress={() => connectTo(item)}>Connect</Button>}</li>);

export const EpicSearch = personalOnly("Find Your Epic Hospital", function EpicSearch(_: object) {
  const { sources, sandbox } = useDb(), [found, setFound] = useState<Match[]>([]), [words, setWords] = useState(""), [failed, setFailed] = useState(false);
  const [search] = useState(() => latest((typed: string) => enough(typed) ? ask(typed) : Promise.resolve([])));
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    box.current?.focus();
    // The list takes a second to open. Start before the first letter.
    ask("").catch((error: Error) => note(error.message));
    return () => search.stop();
  }, [search]);
  const find = (typed: string) => void search.run(typed, {
    started: () => { if (enough(typed)) setWords(searching); },
    answered: (now) => { setFound(now); setWords(searchWords(typed, now)); setFailed(false); },
    // The search runs in throughline itself. If it stops answering, say so instead of searching forever.
    failed: () => { setFound([]); setWords("The search didn’t answer. Check that throughline is still running, then type again."); setFailed(true); },
  });
  // In test mode, Epic's sandbox comes first, so the whole way through can be tried with a test patient.
  const test = sandbox && !failed && sources.epic;
  return <Popup title="Find Your Epic Hospital" back={() => openPopup("healthSystem", {})}>
    <Field label="Search by hospital, clinic or city"><input ref={box} id="healthsystem" type="search" autoComplete="off" placeholder="St. Jude Children’s Research Hospital" aria-describedby="healthsystem-count" onChange={(e) => { clearFailure(); find(e.target.value); }} /></Field>
    {words === searching ? <Wait line id="healthsystem-count">Searching</Wait> : <p id="healthsystem-count" className="meta" role="status">{words}</p>}
    <ul id="healthsystem-results" className="healthsystems">
      {test && <li><div><strong>{shown(test.name)}</strong><small>{"Epic test system\u2003sign in with a sandbox test patient"}</small></div><Button primary aria-label={"Connect " + test.name} onPress={() => connect("epic", { back: true })}>Connect</Button></li>}
      {/* Hospitals that share one sign-in share an id, so the place in the list is part of the key. */}
      {found.map((item, i) => <Found key={item.id + " " + i} item={item} connected={!!sources[item.id]?.lastSync} />)}</ul>
  </Popup>;
});
