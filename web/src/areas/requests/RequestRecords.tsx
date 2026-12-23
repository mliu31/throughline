import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { api } from "../../lib/api.ts";
import { db, reload, useDb } from "../../lib/store.ts";
import { fmt, line, shown, today } from "../../lib/text.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Field, Input, TextArea } from "../../ui/form.tsx";
import { IconButton } from "../../ui/parts.tsx";
import { clearFailure, failure, openPopup, Popup, popupName, useOnClose } from "../../ui/popup.tsx";
import { all, find, start } from "./flow.ts";
import { AskForm, Lines, Warning } from "./parts.tsx";
import { knownDetails, mismatch, placesFor, practicing, same, whoIs, withPlace, type Details } from "./rules.ts";
import { Signature } from "./Signature.tsx";

// Only what differs from the records is replaced.
const corrected = (was: Details): Details => { const right = mismatch(was, db().onRecord); return { ...was, name: right?.name || was.name, birthDate: right?.birthDate || was.birthDate }; };
const unsigned = "Sign in the box, or type your name instead.";

// Hospitals from the list on this computer. A name that is not in it can be added as typed.
interface Found { name: string; match?: string; place?: string }
function useMatches(typed: string) {
  const [found, setFound] = useState<{ typed: string; list: Found[] } | null>(null);
  useEffect(() => {
    if (typed.length < 2) return setFound(null);
    let current = true;
    const wait = setTimeout(async () => {
      const list = await api<Found[]>("health-systems?q=" + encodeURIComponent(typed)).catch((): Found[] => []);
      if (current) setFound({ typed, list: list.filter((one, i) => list.findIndex(({ name }) => same(one.name, name)) === i).slice(0, 5) });
    }, 150);
    return () => { current = false; clearTimeout(wait); };
  }, [typed]);
  return typed.length < 2 ? null : found;
}

// Which places to ask, and who is asking. Everything else is known. Nothing is sent from here: it writes the letters, then shows them.
export function RequestRecords({ places: only }: { places?: string[] }) {
  const now = useDb();
  useEffect(() => { if (db().demo) openPopup("workspace", {}); }, []);
  return now.demo ? null : <Ask only={only} />;
}
function Ask({ only }: { only?: string[] }) {
  const { onRecord } = useDb(), [{ again, once }] = useState(() => ({ ...start }));
  const [places, setPlaces] = useState(() => { const list = placesFor({ ...db(), recordRequests: all() }, again?.places ?? only, today()); return once?.add ? withPlace(list, once.add) : list; });
  const [adding, setAdding] = useState(false), [typed, setTyped] = useState(""), found = useMatches(typed.trim());
  const [known, setKnown] = useState(() => knownDetails(db()).complete);
  const [details, setDetails] = useState(() => { const { details } = knownDetails(db()); return once?.fix ? corrected(details) : details; });
  // A hospital turns down a request that does not match its files, so a difference shows as soon as a field is left, not while it is typed.
  const [checked, setChecked] = useState(details), off = mismatch(checked, onRecord);
  const [signature, setSignature] = useState({ typed: !!again?.signed.typed, inked: false });
  const box = useRef<HTMLInputElement>(null), add = useRef<HTMLButtonElement>(null), canvas = useRef<HTMLCanvasElement>(null), yours = useRef<HTMLFieldSetElement>(null), said = useRef("");
  useEffect(() => { start.once = null; }, []);
  useOnClose(() => { if (popupName() !== "requestReview") start.again = null; });

  const open = adding || !places.some(({ why }) => !why);
  const addPlace = (name: string) => {
    flushSync(() => { setPlaces((was) => withPlace(was, name)); setTyped(""); setAdding(false); });
    add.current?.focus();
  };
  const change = (name: keyof Details, value: string) => {
    const next = { ...details, [name]: value };
    setDetails(next);
    if (name === "birthDate") setChecked(next);
  };
  // What the boxes were last filled in with. A new set draws them again; until then, what is typed in them is left alone.
  const [filled, setFilled] = useState({ with: details, turn: 0 });
  const boxFor = (name: keyof Details, type = "text", required = true) => <Input name={name} type={type} required={required} value={filled.with[name]} onInput={(e) => change(name, e.currentTarget.value)} />;
  // Its button goes away once pressed, so the keyboard goes back to what was put right.
  const fix = () => {
    const next = corrected(details);
    flushSync(() => { setDetails(next); setChecked(next); setFilled({ with: next, turn: filled.turn + 1 }); });
    yours.current?.querySelector<HTMLElement>(known ? ".detailcard button" : '[name="name"]')?.focus();
  };
  const edit = () => { flushSync(() => setKnown(false)); yours.current?.querySelector<HTMLInputElement>('[name="name"]')?.focus(); };
  const warning = off && <Warning words={"Your records say " + whoIs(off) + "."} fix="Use This Instead" onFix={fix} />;

  // While drawing, the message leaves its line behind. Closing the gap would move the box under the pen and bend the signature.
  const inked = () => {
    if (said.current === unsigned) failure(said.current = "\u00a0");
    setSignature((was) => was.inked ? was : { ...was, inked: true });
  };
  const type = () => {
    if (said.current) { clearFailure(); said.current = ""; }
    setSignature((was) => ({ ...was, typed: !was.typed }));
  };
  const send = async (form: HTMLFormElement) => {
    said.current = "";
    setChecked(details);
    if (practicing(db()) && same(details.name.trim(), db().patient)) throw Error("Use your own legal name. " + db().patient + " is the test patient.");
    const signed = { typed: signature.typed, image: signature.inked && !signature.typed ? canvas.current!.toDataURL("image/png") : "" };
    if (!signed.image && !signed.typed) {
      said.current = unsigned;
      // The box is last on the form. Go there once the message has made its room.
      setTimeout(() => { const popup = form.closest(".dialog"); if (popup) popup.scrollTop = popup.scrollHeight; });
      throw Error(unsigned);
    }
    const { ids } = await api("request-create", { name: details.name, birthDate: details.birthDate, otherNames: details.otherNames, address: details.address, phone: details.phone, email: details.email,
      typedSignature: signed.typed, signature: signed.image, others: [...places.filter(({ on }) => on).map(({ name }) => name), typed], scans: true, chart: true, listScans: true });
    await reload();
    start.again = { places: ids.flatMap((id) => find(id)?.hospital ?? []), signed };
    openPopup("requestReview", { ids }, { back: true });
  };
  const enter = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (typed.trim()) addPlace(typed.trim());
  };
  const match = (name: string, label: string, detail = "") => <li key={label}><button type="button" onClick={() => addPlace(name)}><strong>{shown(label)}</strong>{detail && <small>{shown(detail)}</small>}</button></li>;

  return <Popup title="Request Records" back={only && !again ? undefined : () => openPopup("addData", {})}>
    <AskForm name="recordRequest" send={send} foot={(busy) => <button className="btn primary" type="submit" disabled={busy || (!places.some(({ on }) => on) && !typed.trim())} aria-busy={busy || undefined}>Review</button>}>
      <fieldset className={"softpanel places" + (open ? " adding" : "")} aria-label="Hospitals and Clinics">
        <div className="placelist">{places.map(({ name, why, on }) => <label className="choice" key={name}><input type="checkbox" name="place" value={name} checked={on} disabled={!!why}
          onChange={(e) => { const now = e.target.checked; setPlaces((was) => was.map((place) => place.name === name ? { ...place, on: now } : place)); }} /><span>{shown(name)}{why && <> <small>{why}</small></>}</span></label>)}</div>
        <button type="button" className="addplace" ref={add} onClick={() => { flushSync(() => setAdding(true)); box.current?.focus(); }}><Icon name="plus" size={18} />Add Another</button>
        <input type="search" data-place ref={box} autoComplete="off" aria-label="Hospital or clinic" placeholder="Hospital or clinic" value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={enter}
          onBlur={() => { if (!typed.trim()) setAdding(false); }} />
        <ul className="placematches">{found?.list.map(({ name, match: from, place }) => match(name, name, line(from, place)))}
          {found && !found.list.some(({ name }) => same(name, found.typed)) && match(found.typed, "Add “" + found.typed + "”")}</ul></fieldset>
      {/* Asked once. After that, one look is enough, and the pencil opens the fields. */}
      <fieldset className={"softpanel yourdetails" + (known ? " known" : "")} aria-label="Your Details" ref={yours} onBlur={() => setChecked(details)}>
        {known && <div className="detailcard"><p><strong>{shown(details.name)}</strong><br /><span>Born {fmt(details.birthDate, true)}</span><br /><Lines text={details.address} /><br />{shown(details.phone)}<br />{shown(details.email)}</p>
          <IconButton icon="pen" size={16} label="Edit" onPress={edit} /></div>}
        <div className="detailfields" key={filled.turn}><Field label="Full Legal Name">{boxFor("name")}</Field><Field label="Date of Birth">{boxFor("birthDate", "date")}</Field><Field label="Phone">{boxFor("phone", "tel")}</Field>
          {!known && warning}
          <Field label="Email">{boxFor("email", "email")}</Field><Field label="Mailing Address"><TextArea name="address" value={filled.with.address} onInput={(e) => change("address", e.currentTarget.value)} /></Field>
          <Field label="Other Names on Your Records (Optional)">{boxFor("otherNames", "text", false)}</Field></div>
        {known && warning}</fieldset>
      <Signature canvas={canvas} name={details.name} value={signature} before={again?.signed} onInk={inked} onClear={() => setSignature((was) => ({ ...was, inked: false }))} onType={type} />
    </AskForm></Popup>;
}
