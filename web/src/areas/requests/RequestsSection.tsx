import { api } from "../../lib/api.ts";
import { reload, useDb } from "../../lib/store.ts";
import { countLabel, shown, today } from "../../lib/text.ts";
import type { RecordRequest, State } from "../../lib/types.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Button, Fold, IconButton } from "../../ui/parts.tsx";
import { note, openPopup } from "../../ui/popup.tsx";
import { change, start, useRequests, useWatching } from "./flow.ts";
import { LetterLink } from "./parts.tsx";
import { inOrder, requestStatus, sentLine, whole } from "./rules.ts";

const Bin = ({ hospital, onPress }: { hospital: string; onPress: () => unknown }) => <IconButton icon="trash" label="Delete" aria-label={"Delete the request to " + hospital} onPress={onPress} />;
// Each letter that went out, on its own line. A phone number never breaks in two.
const Sent = ({ request }: { request: RecordRequest }) => request.sent.length > 0 && <p className="meta">{request.sent.map((item, i) => <span key={i}>{i > 0 && <br />}
  {shown(sentLine(item)).split(/(\(\d{3}\) \d{3}-\d{4})/).map((part, j) => j % 2 ? <span className="phone" key={j}>{part}</span> : part)}</span>)}</p>;

function Row({ request, lead = false }: { request: RecordRequest; lead?: boolean }) {
  const { id, hospital, fax } = request, { step, text } = requestStatus(request, today());
  const arrived = <Button icon="check" onPress={() => openPopup("requestTrack", { id })}>Records Arrived</Button>;
  const more = !request.extended && <Button look="textbtn" onPress={() => openPopup("requestExtend", { id })}>They Asked for More Time</Button>;
  // Nothing to do but wait, or nothing left to do: what it is, what can be done about the request, and the letter itself apart from both.
  if (step === "wait" || step === "done") return <li className={"recordrequest " + step}>
    <div className="sendhead"><strong>{shown(hospital)}</strong>{step === "wait" && request.due && <span>Due {request.due === today() ? "Today" : whole(request.due)}</span>}</div><Sent request={request} />
    <div className="requestfoot"><div className="formactions">{step === "wait" ? <>{arrived}{more}</> : <Button look="textbtn" onPress={() => change({ id, action: "reopen" }, "Request reopened.")}>Reopen</Button>}</div><LetterLink id={id} /></div></li>;
  const faxNote = !fax || fax.waiting ? "" : fax.status === "failed" ? "The fax to " + fax.to + " did not go through." + (fax.detail ? " The fax service said: " + fax.detail : "") : "The link to send your fax expired.";
  const remove = () => openPopup("requestDelete", { id });
  // A letter in the test patient's name is written again, to the same place.
  const rewrite = () => { start.once = { add: hospital }; openPopup("requestRecords", { places: [hospital] }); };
  return <li className={"recordrequest " + step}><div><strong>{shown(hospital)}</strong>{text && <span className="requeststatus">{shown(text)}</span>}</div>
    <Sent request={request} />
    {faxNote && <p className="scanwarning">{shown(faxNote)}</p>}
    <div className="formactions">
      {/* Review and Send already said what the email is for. */}
      {step === "fax" && <><span className="requeststatus">Check Email</span><Bin hospital={hospital} onPress={request.sent.length ? () => openPopup("requestFaxCancel", { id }) : remove} /></>}
      {step === "write" && <>{request.practice ? <LetterLink id={id} /> : request.testPatient ? <Button onPress={rewrite}>Write It Again</Button>
        : <Button look={lead ? "btn" : "textbtn"} primary={lead} onPress={() => openPopup("requestReview", { ids: [id] })}>Review</Button>}<Bin hospital={hospital} onPress={remove} /></>}
      {step === "late" && <><Button primary={lead} onPress={() => openPopup("requestLetter", { id, kind: "late" })}>Review Overdue Notice</Button>{arrived}{more}</>}
    </div></li>;
}
function DraftRow({ draft: { id, hospital, wants } }: { draft: State["agentDrafts"][number] }) {
  const remove = async () => { await api("request-draft-remove", { id }); await reload(); note("Draft deleted."); };
  return <li className="recordrequest write"><div><strong>{shown(hospital)}</strong><span className="requeststatus">Draft from your agent</span></div>
    {!(wants.scans && wants.chart) && <p className="meta">Asks for {wants.scans ? "original scans" : "your full medical record"} only</p>}
    <div className="formactions"><Button look="textbtn" onPress={() => openPopup("requestRecords", { places: [hospital] })}>Review</Button><Bin hospital={hospital} onPress={remove} /></div></li>;
}
const Folded = ({ label, requests }: { label: string; requests: RecordRequest[] }) => requests.length > 0 && <Fold className="requestfold" summary={<><Icon name="next" size={14} /><span>{shown(label)}</span></>}>
  <ul>{requests.map((request) => <Row key={request.id} request={request} />)}</ul></Fold>;

// "Records Requests (3)" and the ones still to be answered, at the top of the Records page. Nothing when there are none.
export function RequestsSection() {
  const db = useDb(), requests = useRequests(), drafts = db.agentDrafts || [];
  useWatching();
  if (!requests.length && !drafts.length) return null;
  const { yours, unsent, lead, waiting, done } = inOrder(requests, today()), count = yours.length + drafts.length;
  return <section className="requests" aria-label="Records requests">
    {count > 0 && <div className="requesttodo"><div className="requesthead"><h2>{shown("Records Requests (" + count + ")")}</h2>
      {unsent.length > 1 && <Button primary onPress={() => openPopup("requestReview", { ids: unsent.map(({ id }) => id) })}>{shown("Review All" + (unsent.length < count ? " (" + unsent.length + ")" : ""))}</Button>}</div>
      <ul>{drafts.map((draft) => <DraftRow key={draft.id} draft={draft} />)}{yours.map((request) => <Row key={request.id} request={request} lead={request === lead} />)}</ul></div>}
    <Folded label={"Waiting for " + countLabel(waiting.length, "Health System") + " to Answer"} requests={waiting} />
    <Folded label={"Finished Requests (" + done.length + ")"} requests={done} /></section>;
}
