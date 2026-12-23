import { useMemo, useState, type ReactNode } from "react";
import { useDb } from "../../lib/store.ts";
import { calm, dayOf, line, orderDetails, shown, sourceName } from "../../lib/text.ts";
import type { RecordNode } from "../../lib/types.ts";
import type { PopupProps } from "../../popups.ts";
import { BoxIcon, Button } from "../../ui/parts.tsx";
import { DoneButton, FormError, openPopup, Popup, PopupFoot } from "../../ui/popup.tsx";
import { entryOf, placeIdOf } from "./entries.ts";
import { linkable, offeredRecords, offeredVisits, visitsIn } from "./linking.ts";
import { apartIn, recordName } from "./naming.ts";
import { linkRecords, moreLabel } from "./panels.ts";
import { entryLine } from "./timeline.ts";
import { useListed } from "./useListed.ts";
import "./timeline.css";

const atOnce = 30;
// A long list to choose from: a box to find one in, the first of them, and the rest behind a button.
function Choices<T>({ label, offered, typed, onType, none, children }: { label: string; offered: T[]; typed: string; onType: (words: string) => void; none: string; children: (item: T) => ReactNode }) {
  const [most, setMost] = useState(atOnce);
  return <><input type="search" className="tl-find" aria-label={label} placeholder="Name or date" autoComplete="off" autoFocus value={typed} onChange={(e) => { onType(e.target.value); setMost(atOnce); }} />
    <div className="tl-choices">{offered.slice(0, most).map(children)}{!offered.length && <p>{none}</p>}
      {offered.length > most && <Button look="textbtn" onPress={() => setMost(most + 100)}>{moreLabel(offered.length, most + 100)}</Button>}</div></>;
}
// What was ordered or found, as on a visit's own rows, so records with the same name can be told apart.
const detail = (n: RecordNode) => orderDetails(n) || (!n.reportType && ["test", "treatment", "background"].includes(n.kind) && n.text !== n.title ? n.text : "");
// Records that have no visit, ticked and linked to this one together. The ones from about the same day come first.
export function LinkRecords({ visitId }: PopupProps["linkRecords"]) {
  const db = useDb(), { held, all } = useListed(), loose = useMemo(() => linkable(held, all), [held, all]), apart = useMemo(() => apartIn(loose), [loose]), visit = entryOf(all.entries, visitId);
  const [typed, setTyped] = useState(""), [ticked, setTicked] = useState<readonly string[]>([]);
  const offered = useMemo(() => offeredRecords(db, loose, visit?.start || "", typed), [db, loose, visit, typed]), chosen = ticked.filter((id) => loose.some((n) => n.id === id));
  const about = <p className="meta">{shown(entryLine(visit))}</p>;
  if (!loose.length) return <Popup title="Link Records" canClose={false}>{about}<p>Every record already has a visit.</p><PopupFoot><DoneButton /></PopupFoot></Popup>;
  return <Popup title="Link Records">{about}
    <Choices label="Find a Record" offered={offered} typed={typed} onType={setTyped} none="No record matches.">{(n) => <label key={n.id}><input type="checkbox" checked={chosen.includes(n.id)} onChange={(e) => setTicked(e.target.checked ? [...chosen, n.id] : chosen.filter((id) => id !== n.id))} />
      <BoxIcon kind={n.kind} /><span><strong>{shown(recordName(n))}</strong><small>{shown(line(detail(n) || line(...new Set([sourceName(db, n), calm(n.author)])), apart.get(n.id)))}</small></span><time>{dayOf(n)}</time></label>}</Choices>
    <div className="formsubmit"><FormError /><Button primary waits disabled={!chosen.length} onPress={() => linkRecords(visitId, [...chosen], all.copies)}>{chosen.length > 1 ? "Link " + chosen.length + " Records" : "Link Record"}</Button></div></Popup>;
}

// Which visit a record belongs to. The ones from about the same day come first.
export function PlaceVisit({ recordId }: PopupProps["placeVisit"]) {
  const db = useDb(), { all } = useListed(), record = db.nodes.find((n) => n.id === recordId), [typed, setTyped] = useState(""), [chosen, setChosen] = useState("");
  const same = all.copies.get(recordId) || [recordId], now = visitsIn(all.entries).find((entry) => entry.records.some((n) => same.includes(n.id))), others = useMemo(() => all.entries.filter((entry) => entry !== now), [all, now]);
  // Where it was before the patient moved it: the visit read from it, or wherever the hospital had it.
  const moved = db.visitPlacements?.[recordId]?.visitId, homeOf = (id: string) => db.nodes.find((n) => n.paper === id)?.id || "", home = homeOf(recordId);
  const offered = useMemo(() => offeredVisits(others, record?.date || "", typed), [others, record, typed]), there = !!chosen && others.some((entry) => placeIdOf(entry) === chosen);
  return <Popup title={now ? "Move to Another Visit" : "Link to a Visit"}><p className="meta">{shown(record && line(recordName(record), dayOf(record)))}</p>
    <Choices label="Find a Visit" offered={offered} typed={typed} onType={setTyped} none={typed ? "No visit matches." : "No other visits yet."}>
      {({ id, title, when, about }) => <label key={id} className="tl-visit"><input type="radio" name="visit" checked={chosen === id} onChange={() => setChosen(id)} /><span><strong>{shown(title)}</strong>{about && <small>{shown(about)}</small>}</span><time>{when}</time></label>}</Choices>
    <div className="formsubmit"><FormError /><Button look="textbtn" className="tl-new" icon="plus" onPress={() => openPopup("visitForm", { link: recordId }, { back: true })}>Add New Visit</Button>{moved && moved !== home && <Button look="textbtn" waits onPress={() => linkRecords(home, [recordId], all.copies, homeOf)}>Put It Back</Button>}<Button primary waits disabled={!there} onPress={() => linkRecords(chosen, [recordId], all.copies)}>{now ? "Move Record" : "Link Record"}</Button></div></Popup>;
}
