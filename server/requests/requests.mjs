// Rules about one records request that are not its letter or its state: whether it can still be written again, whose name
// must never reach a real hospital, where an email may go, what binds a review to its send, and faxes kept apart.
import { createHash } from "node:crypto";
import { emailAddress as address } from "./drafts.mjs";
import { line } from "./letters.mjs";
import { stateOf } from "./request-states.mjs";

export const unsent = (request) => ["draft", "ready"].includes(stateOf(request));

// Sandbox records belong to a made-up patient. A letter with that name must never reach a real hospital.
export const testPatient = (db, { person }) => Object.values(db.sources).some((source) => source.sandbox && source.lastSync) && person.name.toLowerCase() === String(db.patient || "").toLowerCase();
function realPatient(db, request) {
  if (testPatient(db, request)) throw Error("This letter has the sandbox test patient’s name. Write a new one with your own name before you send anything.");
}
export const checkedAddress = (value) => {
  const to = line(value, 160);
  if (!address.test(to)) throw Error("Enter the records office’s email address.");
  return to;
};

const sha = (value) => createHash("sha256").update(value).digest("hex");
// What Review and Send shows, bound to how and where it goes. Send carries it back, and nothing goes out if it no longer matches.
export const reviewDigest = (sealed, method, to) => sha([sealed, method, String(to ?? "")].join("\n"));

// Faxes that reached the service after the patient said they sent the letter another way. The request stays as it is. Each
// fax that goes out is added to what was sent, and each that failed, or whose link ran out unclicked, is forgotten.
// Requests saved before there could be more than one keep theirs in `spareFax`.
export const spareFaxes = (request) => [...(request.spareFaxes || []), ...(request.spareFax ? [request.spareFax] : [])];
export const spareWaiting = (request) => spareFaxes(request).length > 0;
function setSpares(request, list) {
  delete request.spareFax;
  if (list.length) request.spareFaxes = list; else delete request.spareFaxes;
}
const keepSpare = (request, fax) => setSpares(request, [...spareFaxes(request), fax]);

// What the service uses besides the rules above.
export { keepSpare, realPatient, setSpares, sha };
