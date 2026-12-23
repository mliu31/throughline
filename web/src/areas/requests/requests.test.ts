import assert from "node:assert/strict";
import { test } from "node:test";
import { asSent, bestWay, inOrder, knownDetails, mismatch, notSent, placesFor, readAddress, requestStatus, reviewOf, sentLine, wayChoices, wayKey, waysFor, whoIs, withPlace, wrongLetters } from "./rules.ts";
import type { Contact, RecordRequest, Source, State } from "../../lib/types.ts";

const today = "2026-03-10", person = { name: "Pat Sample", birthDate: "1990-12-20", otherNames: "", address: "1 Example St\nMadison, WI 53703", phone: "555-0100", email: "pat@example.com" };
const page = "https://www.lakeside.example/records", fax: Contact = { method: "fax", to: "(608) 555-0199", page }, email: Contact = { method: "email", to: "records@lakeside.example", page }, form: Contact = { method: "online form", to: "https://lakeside.example/ask", page };
const make = (id: string, contacts: Contact[] = [fax], more: Partial<RecordRequest> = {}): RecordRequest => ({ id, hospital: id + " Hospital", created: today, person, wants: { scans: true, chart: true }, delivery: "link", known: [], contact: "", signed: "typed", sent: [], due: "", contacts, ...more });
const asked = (date: string) => [{ kind: "request" as const, method: "fax" as const, date, to: "(608) 555-0199" }];
const review = (rows: RecordRequest[], more: Partial<Parameters<typeof reviewOf>[1]> = {}) => reviewOf(rows, { kind: "request", all: rows, mailFrom: "", typing: new Set(), today, ...more });

test("a request says what is left to do", () => {
  assert.deepEqual(requestStatus(make("a"), today), { step: "write", text: "" });
  assert.equal(requestStatus(make("a", [], { testPatient: true }), today).text, "Has the test patient’s name");
  const due = (date: string) => requestStatus(make("a", [], { sent: asked("2026-02-08"), due: date }), today);
  assert.deepEqual([due("2026-03-11"), due(today), due("2026-03-08")], [{ step: "wait", text: "Answer due in 1 day" }, { step: "wait", text: "Answer due today" }, { step: "late", text: "Overdue by 2 days" }]);
  assert.equal(requestStatus(make("a", [], { done: today, fax: { status: "pending", waiting: true, to: "", date: today, kind: "request" } }), today).step, "done");
  assert.equal(sentLine({ kind: "late", method: "email", date: "2026-03-01", to: "a@b.example", delivered: "yes" }), "Overdue notice sent Mar 1, 2026 by email to a@b.example. Delivered.");
  assert.equal(sentLine({ kind: "request", method: "online form", date: "2026-03-01", to: "lakeside.example" }), "Sent Mar 1, 2026 by online form");
});
test("what the patient has to do comes first, and only one button leads", () => {
  const late = make("late", [], { sent: asked("2026-01-01"), due: "2026-02-01" }), wait = make("wait", [], { sent: asked(today), due: "2026-04-09" }), done = make("done", [], { sent: asked(today), done: today });
  const faxed = make("faxed", [], { fax: { status: "pending", waiting: true, to: "", date: today, kind: "request" } }), write = make("write"), all = [done, wait, write, late, faxed], found = inOrder(all, today);
  assert.deepEqual([found.yours, found.unsent, found.waiting, found.done].map((list) => list.map(({ id }) => id)), [["faxed", "late", "write"], ["write"], ["wait"], ["done"]]);
  assert.equal(found.lead?.id, "late");
  assert.equal(inOrder([...all, make("more")], today).lead, undefined, "Review All leads instead");
});
test("places come from the records, drafts and unsent letters, once each", () => {
  const source = (name: string, more = {}): Source => ({ name, ...more });
  const db = { sources: { a: source("Lakeside"), b: source("Northside"), test: source("Practice", { sandbox: true }) }, agentDrafts: [{ id: "d", created: today, hospital: "LAKESIDE", wants: { scans: true, chart: true }, contacts: [] }],
    recordRequests: [make("x", [], { hospital: "Northside", sent: asked(today), due: "2026-04-09" }), make("y", [], { hospital: "Hillside" })] };
  assert.deepEqual(placesFor(db, undefined, today), [{ name: "Lakeside", why: "", on: true }, { name: "Northside", why: "Already requested", on: false }, { name: "Hillside", why: "", on: true }]);
  assert.deepEqual(placesFor(db, ["a"], today).filter(({ on }) => on).map(({ name }) => name), ["Lakeside"], "a source can be named by its id");
  const list = placesFor(db, ["hillside"], today);
  assert.equal(withPlace(list, "lakeside")[0]!.on, true);
  assert.equal(withPlace(list, "northside")[1]!.on, false, "one already asked is never asked twice");
  assert.deepEqual(withPlace(list, "New Place").at(-1), { name: "New Place", why: "", on: true });
});
test("the details are filled in from what is known, never from a test patient", () => {
  const db = { sources: {}, patient: "My workspace", onRecord: { name: "Pat Q Sample", birthDate: "1990-12-20" }, portalReach: { phone: "555-0100", email: "pat@example.com" } } as Pick<State, "sources" | "patient" | "birthDate" | "contactDetails" | "portalReach" | "onRecord">;
  const { details, complete } = knownDetails(db);
  assert.deepEqual([details.name, details.birthDate, details.phone, details.address, complete], ["Pat Q Sample", "1990-12-20", "555-0100", "", false]);
  assert.equal(knownDetails({ ...db, contactDetails: person }).complete, true);
  const practice = { ...db, onRecord: undefined, patient: "Test Person", birthDate: "1980-01-01", sources: { t: { name: "Practice", sandbox: true, lastSync: today } } };
  assert.deepEqual([knownDetails(practice).details.name, knownDetails(practice).details.birthDate], ["", ""]);
});
test("a letter that does not match the records is noticed before it is sent", () => {
  const record = { name: "Pat Quinn Sample", birthDate: "1990-12-20" };
  assert.equal(mismatch(person, record), undefined);
  assert.equal(mismatch({ ...person, name: "Pat Newname", otherNames: "Sample" }, record), undefined);
  assert.deepEqual(mismatch({ ...person, birthDate: "1990-01-20" }, record), { name: "", birthDate: "1990-12-20" });
  assert.equal(whoIs({ name: "", birthDate: "1990-12-20" }), "you were born Dec\u00a020,\u00a01990");
  const wrong = (id: string, more = {}) => make(id, [fax], { person: { ...person, birthDate: "1990-01-20" }, ...more });
  assert.deepEqual(wrongLetters([wrong("a")], record, today), { words: "This letter says you were born Jan\u00a020,\u00a01990. Your records say you were born Dec\u00a020,\u00a01990.", fix: "Fix This Letter", hospitals: ["a Hospital"] });
  assert.match(wrongLetters([wrong("a"), wrong("b"), make("c")], record, today)!.words, /^Your letters to a Hospital and b Hospital say you were born/);
  assert.equal(wrongLetters([wrong("a", { sent: asked(today) })], record, today), undefined, "never again on one that was sent");
});
test("the surest way is picked, and the patient picks when none is sure", () => {
  const many: Contact = { method: "fax", to: "1", page, note: "Pick yours.", options: [{ to: "1", quote: "Records 1 Main St Rockford, IL 61104" }, { to: "2", quote: "Records 2 Main St Madison, WI 53703" }] };
  assert.equal(bestWay(make("a", [fax, form]))?.method, "online form");
  assert.equal(bestWay(make("a", [fax, form]), { kind: "late" })?.method, "fax", "their form only takes new requests");
  assert.equal(bestWay(make("a", [fax, email]), { mail: true })?.method, "email");
  assert.equal(bestWay(make("a", [fax]), { faxes: 0 }), undefined);
  assert.equal(bestWay(make("a", [many]))?.to, "2", "the one in the patient's state");
  assert.equal(bestWay(make("a", [many], { person: { ...person, address: "" } })), undefined);
  assert.equal(bestWay(make("a", [fax], { way: { method: "mail", to: "" } }))?.method, "mail");
  assert.deepEqual(wayChoices(waysFor(make("a", [many])), false).map(({ title }) => title), ["Choose your location", "Fax 1 · Rockford, IL", "Fax 2 · Madison, WI", "Print and mail it", "Another address…"]);
  assert.deepEqual(waysFor(make("a", [], { contact: "x@y.example", way: { method: "email", to: "x@y.example" } })).map(wayKey), ["email|x@y.example", "mail|"]);
});
test("a website, an email address and a fax number are told apart", () => {
  assert.deepEqual([readAddress(" roi@x.example "), readAddress("1-608-555-0199"), readAddress("x.example")], [{ method: "email", to: "roi@x.example" }, { method: "fax", to: "(608) 555-0199" }, { website: "x.example" }]);
  for (const typed of ["", "555-0199", "hello there"]) assert.throws(() => readAddress(typed), /Enter a website/);
});
test("a review sends what it shows, with two free faxes a day", () => {
  const three = review([make("a"), make("b"), make("c")]);
  assert.deepEqual([three.send, three.terms, three.cards.map(({ way, spent }) => [way?.method, spent])], ["Send 2 Faxes", true, [["fax", false], ["fax", false], [undefined, true]]]);
  assert.equal(review([make("a"), make("b", [email])], { mailFrom: "me@x.example" }).send, "Send 2 Requests");
  const mixed = review([make("a"), make("b", [email])]);
  assert.deepEqual([mixed.send, mixed.cards.map(({ terms }) => terms)], ["", [true, false]], "one fax by itself says what the fax service does beside it");
  const used = make("z", [fax], { fax: { status: "pending", waiting: true, to: "", date: today, kind: "request" } });
  assert.deepEqual(review([make("a"), make("b")], { all: [used] }).cards.map(({ way }) => way?.method), ["fax", undefined]);
  assert.equal(review([used, make("s", [], { sent: asked(today) })]).finished, true);
  assert.deepEqual(review([make("a"), make("b"), make("l", [], { lookup: { looking: true } })], { typing: new Set(["a"]) }).cards.map(({ state, way }) => [state, way?.method]), [["open", undefined], ["open", "fax"], ["looking", undefined]]);
  // A notice can go again on another day, but not twice in one.
  const late = (date: string) => review([make("a", [fax], { sent: [...asked("2026-01-01"), { kind: "late", method: "email", date, to: "a@b.example" }] })], { kind: "late" }).cards[0]!.state;
  assert.deepEqual([late(today), late("2026-03-01")], ["sent", "open"]);
});
test("a letter that went out counts as sent before the records say so", () => {
  const kind = "request" as const, request = make("a"), emailed = asSent(request, { kind, method: "email", to: "a@b.example", date: today }), faxed = asSent(request, { kind, method: "fax", to: "1", date: today });
  assert.deepEqual([requestStatus(emailed, today).step, requestStatus(faxed, today).step], ["wait", "fax"]);
  assert.deepEqual(review([emailed, faxed]).cards.map(({ state, way }) => [state, way]), [["sent", undefined], ["waiting", undefined]], "neither is offered again");
  assert.equal(review([asSent(make("l", [email], { sent: asked("2026-01-01"), due: "2026-02-01" }), { kind: "late", method: "email", to: "a@b.example", date: today })], { kind: "late" }).finished, true);
});
test("letters that did not go are said once, and nothing when all went", () => {
  const one = { hospital: "Lakeside", why: "The line is busy." };
  assert.deepEqual([notSent([]), notSent([one]), notSent([one, { ...one, hospital: "Northside" }])], ["", "The letter to Lakeside did not go out. The line is busy.", "2 Letters Did Not Go Out"]);
});
