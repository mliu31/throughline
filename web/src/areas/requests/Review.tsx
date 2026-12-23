import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { api } from "../../lib/api.ts";
import { reload, useDb } from "../../lib/store.ts";
import { shown, today } from "../../lib/text.ts";
import type { LetterKind, RecordRequest } from "../../lib/types.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Select, useKeepKeyboard } from "../../ui/form.tsx";
import { Button, Fold } from "../../ui/parts.tsx";
import { clearFailure, closePopup, DoneButton, failure, goBack, openPopup, Popup, popupName, useOnClose } from "../../ui/popup.tsx";
import { Wait } from "../../ui/Wait.tsx";
import { afterSending, alone, deliver, find, link, onScreen, opened, openedKey, say, sending, stale, start, trouble, useRequests, useWatching, type Letter } from "./flow.ts";
import { LetterLink, Lines, Outside, Warning } from "./parts.tsx";
import { host, other, place, readAddress, reviewOf, wayChoices, wayKey, wrongLetters, type Card, type Way } from "./rules.ts";

const Paragraph = ({ text }: { text: string }) => <p><Lines text={text.trim()} /></p>;
// The same words as the PDF that goes out, top to bottom.
function Paper({ request, kind }: { request: RecordRequest; kind: LetterKind }) {
  const letter = request.preview?.[kind]?.letter;
  if (!letter) return null;
  return <><div className="letterpaper"><Paragraph text={letter.from} /><Paragraph text={letter.date} /><Paragraph text={letter.to} /><strong>{shown(letter.title)}</strong>
    {[letter.identity, ...letter.body, "Sincerely,"].map((text, i) => <Paragraph key={i} text={text} />)}
    {letter.signed === "drawn" && <img alt="Your signature" src={link("request-signature", request.id)} />}{letter.signed === "typed" && <Paragraph text={"/s/ " + request.person.name} />}{letter.signed === "gone" && <p className="meta">Your signature</p>}
    <Paragraph text={letter.closing} />
    {letter.list.length > 0 && <><strong>Scans I already know about</strong><Paragraph text={letter.listNote} /><ul>{letter.list.map((scan, i) => <li key={i}>{shown(scan)}</li>)}</ul></>}</div>
    <p><LetterLink id={request.id} kind={kind} label="Open as PDF" /></p></>;
}
function Contents({ request, way, kind, open }: { request: RecordRequest; way?: Way; kind: LetterKind; open: boolean }) {
  const words = request.preview?.[kind], email = way?.method === "email";
  if (!words) return null;
  return <Fold className="requestfold outgoing" open={open} summary={<><Icon name="next" size={14} /><span>{email ? "Read the Email" : way?.method === "fax" ? "Read the Fax" : "Read the Letter"}</span></>}>
    {email && <><div className="letterpaper"><strong>{shown(words.email.subject)}</strong><Paragraph text={words.email.text} /></div><p className="meta">Attached letter</p></>}
    <Paper request={request} kind={kind} />
    {kind !== "request" && <><p className="meta">Your original request goes with it</p><Paper request={request} kind="request" /></>}</Fold>;
}
// Where an address was found is one click away, with anything that makes it doubtful.
function Source({ request, way }: { request: RecordRequest; way?: Way }) {
  const from = way ? way.from : request.contacts?.[0];
  if (!from) return null;
  return <><p className="meta">{way?.many && <span className="town">{shown(place(way.quote))}</span>}Listed on <Outside to={from.page}>{host(from.page)}</Outside></p>
    {request.lookup?.anyState && <p className="scanwarning">Hospitals in other states can share this name. Check that this website is yours.</p>}
    {way && !way.many && from.note && <p className="scanwarning">{shown(from.note)}</p>}
    {way && from.otherSite && <p className="scanwarning">This address belongs to a different website than the page. Check it before you send.</p>}</>;
}
// Why there is no address yet, when the hospital's website was read and did not say.
function NoAddress({ request: { contacts, lookup = {} } }: { request: RecordRequest }) {
  if (contacts?.length) return null;
  const site = lookup.site && <Outside to={lookup.page || "https://" + lookup.site}>{lookup.site.replace(/^www\./, "")}</Outside>;
  return lookup.error ? <p>{shown(lookup.error)}</p> : lookup.reason === "refused" ? <p>{site} can only be opened by hand. Look there for “medical records”.</p> : lookup.reason === "none" ? <p>No records office is listed on {site}.</p> : null;
}
const FaxTerms = () => <p className="meta">GotFreeFax, a free service in Canada, emails you a link. The fax goes out when you click it. <Outside to="https://www.gotfreefax.com/privacy.aspx">Privacy</Outside> and <Outside to="https://www.gotfreefax.com/terms.aspx">terms</Outside></p>;
const Trouble = ({ words }: { words?: string }) => words ? <p className="scanwarning" role="alert">{shown(words)}</p> : null;

const setWay = async (id: string, way: { method: string; to: string }) => { await api("request-update", { id, action: "way", method: way.method, to: way.to }); await reload(); };
// One box for whatever the patient has: a website, an email address or a fax number. What is typed stays until it is saved.
function Where({ request: { id }, now, done }: { request: RecordRequest; now: boolean; done: () => void }) {
  const box = useRef<HTMLInputElement>(null), running = useRef(false);
  useEffect(() => { if (now) box.current?.focus(); }, [now]);
  const use = async () => {
    if (running.current) return;
    running.current = true;
    clearFailure();
    try {
      const typed = readAddress(box.current!.value);
      if ("website" in typed) { await api("request-find", { id, website: typed.website }); await reload(); } else await setWay(id, typed);
      say(id);
      done();
    } catch (error) { say(id, (error as Error).message); } finally { running.current = false; }
  };
  const enter = (e: KeyboardEvent) => { if (e.key !== "Enter") return; e.preventDefault(); void use(); };
  return <div className="whererow"><input data-where ref={box} aria-label="Their website, email or fax number" placeholder="Website, email or fax" onKeyDown={enter} /><Button onPress={use}>Use</Button></div>;
}

const hints: Partial<Record<Way["method"], string>> = { email: "The email is in your downloads. Open it and press Send.", "online form": "Fill in their form, and attach the letter if it asks for one.", mail: "Print it and mail it. Certified mail proves the date." };
// The buttons for one letter, and what is said beside them. A review of one letter keeps both in its foot.
function useLetter({ request, way, typing, spent, terms, ways }: Card, kind: LetterKind, single: boolean, locked: boolean) {
  const { mailFrom } = useDb(), [troubles] = trouble.use(), [done] = opened.use(), tried = !!way && done.has(openedKey(request.id, kind, way)), { id } = request, asking = typing || (ways.length === 1 && !way);
  if (!way) return { asking, tried, go: null, said: <>{spent && <p>Two free faxes have gone out today. This one can go tomorrow.</p>}{!asking && <Trouble words={troubles[id]} />}</> };
  const verb = { fax: "Send Fax", email: mailFrom ? "Send Email" : "Open in Email App", mail: "Open the Letter", "online form": "Open Their Form" }[way.method as "fax" | "email" | "mail" | "online form"];
  // What the row shows is what is sent.
  const send = () => { clearFailure(); return deliver([{ request, kind, way }]); };
  const sent = async () => {
    clearFailure();
    const letter = { kind, method: way.method, to: way.method === "online form" ? host(way.to) : way.to, date: today() };
    await api("request-update", { id, action: "sent", ...letter });
    await afterSending([{ id, ...letter }]);
  };
  return { asking, tried, said: <>{tried && <p>{hints[way.method]}</p>}<Trouble words={troubles[id]} />{terms && way.method === "fax" && <FaxTerms />}</>,
    go: <div className="formactions"><Button look={tried ? "textbtn" : "btn"} primary={!tried && single} waits disabled={locked} onPress={send}>{verb}</Button>{tried && <Button primary icon="check" onPress={sent}>I Sent It</Button>}</div> };
}
interface RowProps { card: Card; kind: LetterKind; single: boolean; busy: boolean; locked: boolean; moving?: string; onMove: (id: string, value: string) => void; onTyped: (id: string) => void; unchecked: boolean }
function OpenRow({ card, kind, single, busy, locked, moving, onMove, onTyped }: RowProps) {
  const { request, way, ways, typing } = card, { id, hospital } = request, { asking, tried, go, said } = useLetter(card, kind, single, locked), [troubles] = trouble.use();
  // Their own form asks its own questions. The letter only matters once it is open and wants one attached.
  const online = way?.method === "online form", letter = !(online && !tried) && !!request.preview?.[kind];
  return <li data-request={id} data-method={way?.method || ""} data-to={way?.to || ""}>
    {!single && <div className="sendhead"><strong>{shown(hospital)}</strong>{go}</div>}
    {(ways.length > 1 || way || typing) && <Select data-way="" aria-label={"How to send it to " + hospital} disabled={busy} choices={wayChoices(ways, !!way || typing)} value={moving ?? (typing ? other : wayKey(way))} onChange={(value) => onMove(id, value)} />}
    {asking && <><NoAddress request={request} /><Where request={request} now={typing} done={() => onTyped(id)} /><Trouble words={troubles[id]} /></>}
    {asking && !typing && <div className="formactions"><Button look="textbtn" onPress={() => onMove(id, "mail|")}>Print and Mail It Instead</Button></div>}
    {!single && said}
    {((!typing && !!(way ? way.from : request.contacts?.[0])) || letter) && <div className="sendmeta">{!typing && <Source request={request} way={way} />}{letter && <Contents request={request} way={way} kind={kind} open={single && !online} />}</div>}
  </li>;
}
function Row(props: RowProps) {
  const { card: { request, state }, single, unchecked } = props, name = !single && <strong>{shown(request.hospital)}</strong>;
  if (state === "waiting" || state === "sent") return <li data-request={request.id} className="over">{name}<p role="status"><Icon name={state === "waiting" ? "clock" : "check"} size={16} />
    <span>{state === "waiting" ? "Click the link GotFreeFax emailed to " + request.person.email + ". The fax goes out then." : "Sent"}</span></p></li>;
  if (state === "looking" || unchecked) return <li data-request={request.id}>{name}<Wait line now className="looking">Finding their records office</Wait></li>;
  return <OpenRow {...props} />;
}
// One letter's way out sits in the popup's foot, under everything it says.
function SingleFoot({ card, kind, locked, terms }: { card: Card; kind: LetterKind; locked: boolean; terms: boolean }) {
  const { said, go, asking } = useLetter(card, kind, true, locked), [troubles] = trouble.use();
  return terms || go || card.spent || (!asking && troubles[card.request.id]) ? <div className="popupfoot sendfoot">{terms && <FaxTerms />}{said}{go}</div> : null;
}

// The pause before anything leaves: every email and fax in full, sent one at a time or together.
export function Review({ ids, kind }: { ids: string[]; kind: LetterKind }) {
  const db = useDb(), requests = useRequests(), [busy] = sending.use(), [typing, setTyping] = useState<ReadonlySet<string>>(new Set()), [moves, setMoves] = useState<Record<string, string>>({});
  // An address from an earlier day is read again first, and cannot be used until then.
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(() => new Set(kind === "request" ? stale(ids).map(({ id }) => id) : []));
  const [first] = useState(unchecked);
  // While letters from before are still going out, what went wrong with them stays.
  useLayoutEffect(() => {
    if (!sending.get()) trouble.set({});
    const letters = onScreen.letters = new Set(ids.map((id) => id + kind));
    return () => { if (onScreen.letters === letters) onScreen.letters = new Set(); };
  }, [ids, kind]);
  useEffect(() => {
    if (!first.size) return;
    let here = true;
    (async () => {
      for (const id of first) await api("request-find", { id });
      await reload();
      setUnchecked(new Set());
    })().catch((error) => { if (here) { if (start.again) goBack(); else closePopup(); } failure(error); });
    return () => { here = false; };
  }, [first]);
  const list = useRef<HTMLUListElement>(null);
  useKeepKeyboard(list, busy || Object.keys(moves).length > 0);
  useWatching();
  useOnClose(() => { if (popupName() !== "requestRecords") start.again = null; });
  const rows = ids.map(find).filter((request) => !!request), gone = !rows.length;
  useEffect(() => { if (gone) closePopup(); }, [gone]);
  if (gone) return null;

  const drop = (id: string) => setTyping((was) => new Set([...was].filter((one) => one !== id)));
  // The way shown on screen is the way used, so nothing is sent while a new one is being saved.
  const move = async (id: string, value: string) => {
    clearFailure();
    say(id);
    if (value === other) return setTyping((was) => new Set([...was, id]));
    const at = value.indexOf("|");
    setMoves((was) => ({ ...was, [id]: value }));
    try { await setWay(id, { method: value.slice(0, at), to: value.slice(at + 1) }); drop(id); } catch (error) { failure(error); } finally { setMoves((was) => { const { [id]: now, ...rest } = was; return now === value ? rest : was; }); }
  };
  const { cards, sendable, single, finished, terms, send } = reviewOf(rows, { kind, all: requests, mailFrom: db.mailFrom || "", typing, today: today() });
  const checking = (card: Card) => unchecked.has(card.request.id), locked = busy || Object.keys(moves).length > 0;
  const sendAll = () => { clearFailure(); return deliver(sendable.filter((card) => !checking(card) && alone(card.way!)).map(({ request, way }): Letter => ({ request, kind, way: way! }))); };
  const wrong = kind === "request" ? wrongLetters(rows, db.onRecord, today()) : undefined;
  // The letters are written again with the right details, so the patient signs them again.
  const fix = () => { start.again = null; start.once = { fix: true }; openPopup("requestRecords", { places: wrong!.hospitals }); };
  return <Popup title={single ? rows[0]!.hospital : finished ? "Requests" : "Review and Send"} canClose={!finished} back={finished ? false : undefined}>
    {wrong && <Warning words={wrong.words} fix={wrong.fix} onFix={fix} />}
    <ul className="sendlist" ref={list}>{cards.map((card) => <Row key={card.request.id} card={card} kind={kind} single={single} busy={busy} locked={locked} moving={moves[card.request.id]} onMove={move} onTyped={drop} unchecked={checking(card)} />)}</ul>
    {finished ? <div className="popupfoot sendfoot"><DoneButton /></div>
      : single ? cards[0]!.state === "open" && !checking(cards[0]!) && <SingleFoot card={cards[0]!} kind={kind} locked={locked} terms={terms} />
      : send && !unchecked.size && <div className="popupfoot sendfoot">{terms && <FaxTerms />}<Button primary waits disabled={locked} onPress={sendAll}>{send}</Button></div>}
  </Popup>;
}
