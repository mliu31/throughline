import assert from "node:assert/strict";
import { test } from "node:test";
import { latest } from "./latest.ts";
import { arrivedLines, byPortal, current, gapLines, matchAbout, nextMove, nextSteps, pauseAfter, progress, refreshable, scansWords, searchWords, setUpWords, statusWords } from "./rules.ts";
import type { GatherItem, State } from "../../lib/types.ts";

const item = (id: string, status: GatherItem["status"], more: Partial<GatherItem> = {}): GatherItem => ({ id, name: "Hospital " + id, status, ...more });
const made = (more: object = {}) => ({ nodes: [], edges: [], sources: {}, configured: {}, refreshedAt: {}, recordRequests: [], gather: null, ...more }) as unknown as State;
const run = (...items: GatherItem[]) => ({ items, finished: false });

test("the line across the top says where a refresh is, and goes away when it is over", () => {
  assert.equal(progress(null), null);
  assert.equal(progress({ items: [item("A", "done")], finished: true }), null);
  assert.deepEqual(progress(run(item("A", "done"), item("B", "importing"), item("C", "waiting"), item("D", "skipped"))),
    { words: "Importing from Hospital B. 2 of 4 done.", done: 2, of: 4, filled: 50, moving: true });
  assert.deepEqual([progress(run(item("A", "waiting")))!.words, progress(run(item("A", "waiting")))!.filled], ["Opening Hospital A. 0 of 1 done.", 12]);
  assert.deepEqual([progress(run(item("A", "signing")))!.words, progress(run(item("A", "signing")))!.moving], ["Sign-in to Hospital A is not finished. 0 of 1 done.", false]);
  assert.match(progress(run(item("A", "confirm")))!.words, /^Waiting for you to check the patient name from Hospital A/);
  assert.equal(current(run(item("A", "waiting"), item("B", "confirm")))!.id, "B", "what is going on comes before what is next");
});

test("a refresh moves along by itself, but never takes the person out of an open popup", () => {
  const moves = (run: State["gather"]) => [nextMove(run, false), nextMove(run, true)];
  assert.deepEqual(moves(null), ["stop", "stop"]);
  assert.deepEqual(moves(run(item("A", "done"), item("B", "importing"))), ["ask", "ask"]);
  assert.deepEqual(moves(run(item("A", "failed"), item("B", "waiting"))), ["open", "hold"]);
  assert.deepEqual(moves({ items: [item("A", "done")], finished: true }), ["show", "hold"]);
  assert.deepEqual([moves(run(item("A", "signing"))), moves(run(item("A", "confirm"), item("B", "waiting")))], [["stop", "stop"], ["stop", "stop"]], "these wait for the person");
  assert.deepEqual([1, 2, 3, 4, 50].map(pauseAfter), [4000, 8000, 15000, 15000, 15000]);
});

test("a finished import says what came in and what did not, and why", () => {
  assert.deepEqual(arrivedLines(item("A", "done", { added: 1, records: 1 })), ["1 new record"]);
  assert.deepEqual(arrivedLines(item("A", "done", { added: 46, records: 1461 })), ["46 new records", "1,415 records refreshed"]);
  assert.deepEqual([statusWords(item("A", "failed", { message: "It did not answer." })), statusWords(item("A", "confirm"))], ["It did not answer.", "Needs your check"]);
  const db = made({ sources: { A: { name: "Hospital A", vendor: "Epic", coverage: { Goal: "0 retrieved · incomplete (500)" } } } });
  assert.deepEqual(gapLines(db, item("A", "done", { incomplete: true })), [{ words: "1 search didn’t finish. The portal had a problem sending this. Refresh to try again.", refused: false }]);
  assert.deepEqual(gapLines(db, item("A", "done")), [], "a whole import has no gaps");
  assert.deepEqual(gapLines(db, item("B", "done", { incomplete: true })), [], "a health system no longer in the list has no page to open");
});

test("what to do next leaves out places already asked, and skipped ones", () => {
  const db = made({ missingScans: { A: 2, B: 1 }, recordRequests: [{ hospital: "hospital a" }, { hospital: "Hospital B", done: "2026-01-02" }] });
  const { ask, again, scans } = nextSteps(db, [item("A", "done"), item("B", "done"), item("C", "failed"), item("D", "skipped"), item("E", "done")]);
  assert.deepEqual([ask.map(({ id }) => id), again, scans], [["B", "C"], ["C", "D"], 3]);
  assert.deepEqual([scansWords(1), scansWords(1200)], ["1 imaging report arrived without its images. ", "1,200 imaging reports arrived without their images. "]);
});

test("only a health system with a portal can refresh", () => {
  const db = made({ configured: { A: true, B: true }, refreshedAt: { A: "2026-03-04T18:00:00.000Z" }, gather: run(item("B", "confirm")),
    sources: { A: { name: "A", vendor: "Epic", lastSync: "2026-03-01T18:00:00.000Z" }, B: { name: "B", vendor: "Epic" }, C: { name: "C", vendor: "Epic", lastSync: null }, D: { name: "D", manual: true } } });
  assert.deepEqual(refreshable(db).map(({ id, ready, check, again, about }) => [id, ready, check, again, about]), [
    ["A", true, false, true, "Last refreshed Mar 4, 2026"], ["B", true, true, false, "Waiting for you to check the patient name"], ["C", false, false, false, "Not set up on this computer"]]);
  // A file added by hand is not a refresh: a portal never signed in to is still not connected.
  assert.equal(refreshable(made({ configured: {}, refreshedAt: { C: "2026-03-04T18:00:00.000Z" }, sources: { C: { name: "C", vendor: "Epic", lastSync: null } } }))[0]!.about, "Not connected yet");
});

test("the list is by portal, Epic first, and only a portal with one sign-in for every practice refreshes them together", () => {
  const db = made({ configured: { A: true, B: true, D: true, E: true }, refreshedAt: {}, sources: { A: { name: "A", vendor: "athenahealth" }, B: { name: "B", vendor: "Epic" }, C: { name: "C", vendor: "Other" }, D: { name: "D", vendor: "athenahealth" }, E: { name: "E", vendor: "Epic" }, F: { name: "F", vendor: "athenahealth" } } });
  assert.deepEqual(byPortal(refreshable(db)).map(({ name, systems, together }) => [name, systems.map(({ id }) => id).join(""), together.join("")]), [["Epic", "BE", ""], ["athenahealth", "ADF", "AD"], ["Other", "C", ""]]);
});

test("the search says what it found", () => {
  const found = [{ id: "1", name: "One" }];
  assert.deepEqual([searchWords("", []), searchWords(" a ", []), searchWords("ab", []), searchWords("ab", found), searchWords("ab", Array(1200).fill(found[0]))],
    ["", "Type at least two letters.", "No matches. Try fewer words, or the name on your portal.", "1 match", "1,200 matches"]);
  assert.equal(matchAbout({ id: "1", name: "One", match: "Elm Clinic", place: "Springfield", locations: 1200 }), "Elm Clinic · Springfield · 1,200 locations");
  assert.equal(matchAbout({ id: "1", name: "One", place: "Springfield", locations: 1 }), "Springfield");
});

test("an older answer never replaces a newer one, and a slow or failed one says so", async () => {
  const heard: string[] = [], asked: string[] = [], wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const search = latest(async (about: string) => { asked.push(about); await wait(about === "slow" ? 60 : about === "never" ? 1000 : 5); if (about === "bad") throw Error("no"); return about; }, { pause: 10, limit: 100 });
  const find = (about: string) => search.run(about, { answered: (answer) => heard.push(answer), failed: () => heard.push("failed " + about) });
  const slow = find("slow");
  await wait(30);
  await Promise.all([slow, find("typing"), find("new")]);
  assert.deepEqual([heard, asked], [["new"], ["slow", "new"]], "a question typed over before the pause is never asked");
  await find("bad");
  await find("never");
  assert.deepEqual(heard, ["new", "failed bad", "failed never"]);
  const closed = find("new");
  search.stop();
  await closed;
  assert.equal(heard.length, 3, "nothing is said after the popup closes");
});

test("a health system that cannot be signed in to here says what is missing", () => {
  const db = made({ sources: { A: { name: "Hospital A", vendor: "Epic", platform: "epic" }, epic: { name: "Test System", vendor: "Epic" } } });
  assert.deepEqual([setUpWords(db, "A").title, setUpWords(db, "A").variable, setUpWords(db, "epic").variable, setUpWords(db, "athenahealth").variable], ["Set Up Hospital A", "EPIC_CLIENT_ID", "EPIC_CLIENT_ID", "ATHENA_CLIENT_ID"]);
  assert.equal(setUpWords({ ...db, sandbox: true }, "A").title, "Test Systems Only");
  assert.deepEqual((["test", "personal"] as const).map((workspace) => setUpWords({ ...db, sandbox: true, workspace }, "epic").title), ["Set Up Test System", "Test Systems Only"]);
});
