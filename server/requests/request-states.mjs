// Where a records request stands, and the only ways it can move. Every change to a request is one of the events here, checked
// first, so a request is never in two states at once: an email cannot go out while a fax waits for the patient's click.
//
//   draft ──choose──▶ ready            (a letter is written; ready once it has somewhere to go)
//   draft, ready ──send──▶ sending ──settle──▶ sent           (by email)
//                                   └─settle─▶ waiting ──delivered──▶ sent    (a free fax waits for the patient's click)
//                                   └─abort──▶ back where it was             (nothing went out)
//   waiting ──cancelFax / faxFailed──▶ back where it was      (failed, or its link ran out unclicked)
//   draft, ready, waiting ──remove──▶ cancelled (deleted)
//   draft, ready, sending, waiting ──record──▶ sent           (the patient sent it themselves)
//   sent ──extend──▶ extended          (HIPAA allows one)
//   sent, extended ──followUp──▶ sending ──▶ sent, extended or waiting again
//   sent, extended ──finish──▶ done ──reopen──▶ sent or extended
//
// The state is read from what a request keeps (the letters sent, a fax, a send under way in `outbox`), never kept beside it,
// so requests saved before this file existed read the same, and the two can never disagree.

// How long the link in the fax service's email works.
export const faxDays = 5;
export const states = ["draft", "ready", "sending", "waiting", "sent", "extended", "done", "cancelled"];
const today = () => new Date().toLocaleDateString("en-CA");
const addDays = (day, count) => new Date(Date.parse(day) + count * 86400000).toISOString().slice(0, 10);

export const wasSent = (request) => (request.sent || []).some((item) => item.kind === "request");
// A free fax waits until the patient clicks the link the fax service emails them. The link works for five days, but only the
// service knows whether it was clicked, so a fax waits until the service has said it went, failed or was never clicked.
export const faxWaiting = ({ fax }) => fax?.status === "pending";
// Whether a fax's link ran out more than a day ago, so a fax the service still says has not gone was never clicked: one clicked
// at the last moment has had a whole day to go out.
export const linkRanOut = (fax, day = today()) => day > addDays(fax.date, faxDays + 1);
// Where a request stands once nothing is on its way.
const resting = (request) => wasSent(request) ? (request.extended ? "extended" : "sent") : request.way || request.contact ? "ready" : "draft";
export function stateOf(request, day = today()) {
  if (request.outbox) return "sending";
  if (request.done) return "done";
  if (faxWaiting(request)) return "waiting";
  return resting(request);
}

const unsent = ["draft", "ready"], answering = ["sent", "extended"];
const busy = { sending: "This letter is being sent now.", waiting: "A fax for this request is waiting for you to click the link in your email.", done: "This request is finished. Reopen it first." };
const notYet = "Send the request before a follow-up.", notLate = "This request is not overdue yet.", already = "This request was already sent.", stays = "This request was sent, so it stays in your list.", noFax = "No fax is waiting for this request.";
// Each event: the states it can start from, where it leads, and what a person reads when it cannot happen now.
// `when` narrows a state that means two things (a fax waiting for the request itself, or for a follow-up).
export const events = {
  write: { from: unsent, to: "draft or ready", refused: { ...Object.fromEntries([...answering, "waiting", "sending"].map((state) => [state, "You already have an open request to this hospital."])) } },
  choose: { from: [...unsent, ...answering], to: "ready, sent or extended", refused: {} },
  send: { from: unsent, to: "sending", refused: { sent: already, extended: already } },
  followUp: { from: answering, to: "sending", refused: { draft: notYet, ready: notYet } },
  settle: { from: ["sending"], to: "sent, extended or waiting", refused: Object.fromEntries(states.map((state) => [state, "Nothing is being sent for this request."])) },
  abort: { from: ["sending"], to: "where it was", refused: Object.fromEntries(states.map((state) => [state, "Nothing is being sent for this request."])) },
  record: { from: [...unsent, "sending", "waiting"], when: (request) => !wasSent(request), to: "sent", refused: { sent: already, extended: already, waiting: already, sending: already } },
  recordFollowUp: { from: [...answering, "sending", "waiting"], when: wasSent, to: "sent or extended", refused: { draft: notYet, ready: notYet, sending: notYet, waiting: notYet } },
  delivered: { from: ["waiting"], to: "sent or extended", refused: Object.fromEntries(states.map((state) => [state, noFax])) },
  faxFailed: { from: ["waiting"], to: "where it was", refused: Object.fromEntries(states.map((state) => [state, noFax])) },
  cancelFax: { from: ["waiting"], to: "where it was", refused: { draft: noFax, ready: noFax, sent: noFax, extended: noFax } },
  extend: { from: ["sent"], to: "extended", refused: { draft: "Send the request before asking for more time.", ready: "Send the request before asking for more time.", extended: "HIPAA allows only one extension." } },
  missing: { from: answering, to: "the same", refused: { draft: "Send the request first.", ready: "Send the request first." } },
  finish: { from: answering, to: "done", refused: { draft: "Send the request first.", ready: "Send the request first." } },
  reopen: { from: ["done"], to: "sent or extended", refused: Object.fromEntries(states.map((state) => [state, "This request is still open."])) },
  remove: { from: [...unsent, "waiting"], when: (request) => !wasSent(request), to: "cancelled", refused: { sent: stays, extended: stays, done: stays, waiting: stays } },
};

// Whether `event` can happen to this request now. The words say why not, and what to do.
export function refusal(request, event, day = today(), state = stateOf(request, day)) {
  const rule = events[event];
  if (!rule) return "Unknown request action.";
  if (rule.from.includes(state) && (!rule.when || rule.when(request))) return "";
  return rule.refused[state] || busy[state] || "This request cannot do that now.";
}
// A follow-up says the request was sent, and a notice that it is late says the answer is late. A letter that would not be true
// is refused, whatever else the request is doing. `due` is the day the answer is due (letters.mjs dueDate).
export function letterRefusal(request, kind, day = today(), due = "") {
  if (kind === "request") return "";
  if (!wasSent(request)) return notYet;
  return kind === "late" && due >= day ? notLate : "";
}
