import { useMemo, useRef } from "react";
import { api } from "../../lib/api.ts";
import { reload } from "../../lib/store.ts";
import { today } from "../../lib/text.ts";
import type { LetterKind, RecordRequest } from "../../lib/types.ts";
import { Field, TextArea } from "../../ui/form.tsx";
import { Button } from "../../ui/parts.tsx";
import { openPopup, Popup, PopupFoot } from "../../ui/popup.tsx";
import { all, change, useRequests } from "./flow.ts";
import { AskForm, unclicked } from "./parts.tsx";
import { Review } from "./Review.tsx";
import { ready } from "./rules.ts";
export { RequestRecords } from "./RequestRecords.tsx";

// The letters to read and send. Without `ids`, every one that is ready.
export function RequestReview({ ids }: { ids?: string[] }) {
  const letters = useRef(ids ?? all().filter((request) => ready(request, today())).map(({ id }) => id));
  return <Review ids={letters.current} kind="request" />;
}
// One letter of any kind: the request itself, a notice that the answer is late, or one that something is missing.
export function RequestLetter({ id, kind = "request" }: { id: string; kind?: LetterKind }) { const ids = useMemo(() => [id], [id]); return <Review ids={ids} kind={kind} />; }

// The request a popup is about, kept as it last was if the records change while it is open.
function useRequest(id: string) {
  const now = useRequests().find((request) => request.id === id), last = useRef<RecordRequest | undefined>(now);
  return last.current = now ?? last.current;
}
// The records came: bring them in, then either all of it is there or the hospital is asked for the rest.
export function RequestTrack({ id }: { id: string }) {
  const request = useRequest(id);
  if (!request) return null;
  const send = async (form: HTMLFormElement) => {
    await api("request-update", { id, missing: String(new FormData(form).get("missing")), action: "missing" });
    await reload();
    openPopup("requestLetter", { id, kind: "incomplete" });
  };
  return <Popup title={"Records from " + request.hospital}><div className="formactions"><Button icon="folder" onPress={() => openPopup("importData", {})}>Import Data</Button></div>
    <AskForm name="requestMissing" send={send} foot={(busy) => <><button className="btn" type="submit" disabled={busy} aria-busy={busy || undefined}>Ask for the Rest</button>
      <Button primary icon="check" onPress={() => change({ id, action: "done" }, "Request finished.")}>Everything Arrived</Button></>}>
      <Field label="Anything Missing?"><TextArea name="missing" value={request.missing || ""} /></Field></AskForm></Popup>;
}
export const RequestExtend = ({ id }: { id: string }) => <Popup title="They Asked for More Time">
  <p>HIPAA lets a hospital take up to 30 more days, once. It must write to you before the first deadline with the reason and the date it will finish.</p>
  <PopupFoot><Button primary onPress={() => change({ id, action: "extended" }, "The due date moved by 30 days.")}>Add 30 Days</Button></PopupFoot></Popup>;
export const RequestFaxCancel = ({ id }: { id: string }) => <Popup title="Cancel This Fax?">{unclicked}
  <PopupFoot><Button primary onPress={() => change({ id, action: "cancel-fax" }, "Fax canceled.")}>Cancel Fax</Button></PopupFoot></Popup>;
export function RequestDelete({ id }: { id: string }) {
  const request = useRequest(id);
  return request ? <Popup title={"Delete the Letter to " + request.hospital + "?"}>{request.fax?.waiting && unclicked}
    <PopupFoot><Button primary onPress={() => change({ id, action: "remove" }, "Letter deleted.")}>Delete Letter</Button></PopupFoot></Popup> : null;
}
