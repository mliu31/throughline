import assert from "node:assert/strict";
import { test } from "node:test";
import type { Events, HealthEvent } from "../../lib/types.ts";
import { agoWords, askedIn, episodesOf, loopsOf, passageOf, rangeWords, spanOf, standingOf } from "./standing.ts";

// Made-up patients only.
type Given = Partial<HealthEvent> & { id: string; kind: HealthEvent["kind"]; said?: string; rule?: string; wrote?: string; maybe?: boolean };
function built(given: Given[], problem = "Knee Pain"): Events {
  const events = given.map(({ said = "", rule = "note-heading", wrote = "", maybe: _maybe, ...e }): HealthEvent => ({ title: "", start: "2026-01-05", end: e.start ?? "2026-01-05", precision: "day", shown: "Jan 5, 2026", dated: "happened", people: [], places: ["North Clinic"], records: ["r-" + e.id], evidence: [{ id: "x-" + e.id, record: "r-" + e.id, rule, quote: said, said, wrote }], ...e }));
  return { events, records: [], problems: [{ id: problem, title: problem, date: "2024-03-01" }], links: [], asks: [], left: [], charts: { [problem]: { events: given.filter((e) => !e.maybe).map((e) => e.id), suggested: given.filter((e) => e.maybe).map((e) => e.id), asks: [], left: [] } } };
}
const said = (all: Events) => (e: HealthEvent) => e.evidence.map((x) => ({ text: x.said, own: x.rule.startsWith("my-") }));

test("visits and treatments at one place within three months are one stretch of care, and a later return is another", () => {
  const all = built([{ id: "a", kind: "visit", start: "2024-04-10", people: ["Ana Ruiz, MD"] }, { id: "b", kind: "treatment", title: "Physical Therapy", start: "2024-04-10", end: "2024-07-17", people: ["Sam Lee, PT"] }, { id: "c", kind: "visit", start: "2024-07-17", people: ["Ana Ruiz, MD"], said: "Symptoms are improving. Return as needed." },
    { id: "s", kind: "scan", title: "MRI KNEE", start: "2024-05-01" }, { id: "d", kind: "visit", start: "2026-08-13", shown: "Aug 13, 2026", people: ["Ana Ruiz, MD"] }]);
  const [later, first] = episodesOf(all, "Knee Pain", "2026-12-21");
  assert.deepEqual([first!.name, first!.when, first!.who, first!.what, first!.events.length], ["Dr. Ana Ruiz", "Apr 10 to Jul 17, 2024", ["Dr. Ana Ruiz", "Sam Lee, PT"], ["Physical Therapy"], 4]);
  assert.equal(first!.said, "Symptoms are improving.");
  assert.deepEqual([later!.when, later!.events.length], ["Aug 13, 2026", 1]);
});
test("what the patient wrote with no name and no place stands alone, and says how it ended in their own words", () => {
  const mine = { rule: "my-history", places: ["My Notes"], precision: "season" };
  const all = built([{ id: "a", kind: "treatment", title: "Physical Therapy", start: "2020-06-01", end: "2020-08-31", shown: "Summer 2020", said: "Worked with a coach at the pool, the best help so far.", ...mine }, { id: "b", kind: "treatment", title: "Physical Therapy", start: "2020-09-01", end: "2020-11-30", shown: "Fall 2020", said: "Went to a class at the gym.", ...mine },
    { id: "c", kind: "treatment", title: "Yoga", start: "2026-01-01", end: "2026-03-31", shown: "Winter 2026", people: ["Jo Park"], said: "Doing yoga with a teacher.", wrote: "Winter 2026-Pres", ...mine }]);
  const [now, school, best] = episodesOf(all, "Knee Pain", "2026-12-21", (e) => e.id === "a" ? ["Things got better until the pool closed.", "We swam laps."] : e.id === "b" ? ["The teacher says it is stiffness."] : []);
  assert.deepEqual([best!.name, best!.when, best!.said, best!.mine, best!.ongoing], ["Physical Therapy", "Summer 2020", "Worked with a coach at the pool, the best help so far. Things got better until the pool closed.", true, false]);
  assert.equal(school!.said, "");
  assert.deepEqual([now!.name, now!.ongoing, now!.when], ["Jo Park", true, "Since Winter 2026"]);
  assert.deepEqual(standingOf(all, "Knee Pain", "2026-12-21").seeing.map((one) => one.name), ["Jo Park"]);
});
test("a follow-up with a time is next until the records show a return, and says when it was due", () => {
  const visit: Given = { id: "v", kind: "visit", start: "2026-08-13", shown: "Aug 13, 2026", people: ["Ana Ruiz, MD"], said: "Doing well. Follow up in 4-8 weeks." };
  const [loop] = loopsOf(built([visit]), said(built([visit])), "2026-12-21");
  assert.deepEqual([loop!.title, loop!.due, loop!.late, loop!.from, loop!.quote], ["Follow Up With Dr. Ana Ruiz", "Sep 10 to Oct 8, 2026", true, ["Dr. Ana Ruiz", "North Clinic"], "Follow up in 4-8 weeks."]);
  assert.equal(loopsOf(built([visit]), said(built([visit])), "2026-09-01")[0]!.late, false);
  const back = built([visit, { id: "w", kind: "visit", start: "2026-10-01", people: ["Ana Ruiz, MD"] }]);
  assert.deepEqual(loopsOf(back, said(back), "2026-12-21"), []);
});
test("a test a clinician advised is next until a scan of that kind is on the problem, and the patient's own notes never advise one", () => {
  const visit: Given = { id: "v", kind: "visit", start: "2025-03-11", shown: "Mar 11, 2025", people: ["Noor Vance, PA"], said: "I would recommend an MRI to look closer. He will return for follow up after the MRI." };
  const open = built([visit, { id: "x", kind: "scan", title: "X-RAY KNEE", start: "2025-03-20" }]);
  assert.deepEqual(loopsOf(open, said(open), "2026-12-21").map((l) => [l.title, l.due]), [["Get an MRI", ""]]);
  const done = built([visit, { id: "m", kind: "scan", title: "MRI KNEE WITHOUT CONTRAST", start: "2025-04-02", maybe: true }]);
  assert.deepEqual(loopsOf(done, said(done), "2026-12-21"), []);
  const own = built([{ id: "n", kind: "note", rule: "my-note", start: "2025-03-11", said: "Maybe consider an MRI someday. We recommend each other books." }]);
  assert.deepEqual(loopsOf(own, said(own), "2026-12-21"), []);
});
test("wording with no time and no test is not advice", () => {
  const all = built([{ id: "v", kind: "visit", start: "2026-08-13", people: ["Ana Ruiz, MD"], said: "Follow return to play. Just call and schedule an appointment. Return to starting position and repeat." }]);
  assert.deepEqual(loopsOf(all, said(all), "2026-12-21"), []);
});
test("why someone came is never shown as how it went", () => {
  const all = built([{ id: "a", kind: "visit", start: "2019-05-06", people: ["Jo Reed, DPT"], said: "He presents to clinic with c/o ankle pain, no better with rest. No increase in pain after the session." }, { id: "b", kind: "visit", start: "2023-06-15", places: ["South Clinic"], people: ["Lee Shaw, PhD"], said: "He is concerned about his sleep since the fall." }]);
  assert.deepEqual(episodesOf(all, "Knee Pain", "2026-12-21").map((one) => one.said), ["", "No increase in pain after the session."]);
  const wrist = built([{ id: "t", kind: "visit", start: "2025-03-11", people: ["Noor Vance, PA"], said: "He presents with wrist pain.  Right wrist swelling, concerning for a small fracture." }]);
  assert.deepEqual(episodesOf(wrist, "Knee Pain", "2026-12-21").map((one) => [one.said, one.thought]), [["", "Right wrist swelling, concerning for a small fracture."]]);
});
test("a note of the patient's own opens on the note, where the words are", () => {
  const all = built([{ id: "v", kind: "visit", start: "2026-08-13", people: ["Ana Ruiz, MD"], visits: ["visit-1"] }, { id: "n", kind: "note", rule: "my-note", start: "2026-08-01", end: "2026-08-31", precision: "month", said: "Telehealth 3-5 weeks out" }]);
  const texts = (e: HealthEvent) => e.evidence.map((x) => ({ text: x.said, own: x.rule.startsWith("my-") }));
  assert.deepEqual(loopsOf(all, texts, "2026-12-21").map((l) => [l.title, l.open, l.own, l.from]), [["Follow Up With Dr. Ana Ruiz", "n", true, ["My Notes"]]]);
  assert.deepEqual(passageOf("# Plan\n- sleep more\n\t- Telehealth 3-5 weeks out\n- run\n- eat\n- rest", "Telehealth 3-5 weeks out", 1, 1), { lines: ["sleep more", "Telehealth 3-5 weeks out", "run"], at: 1 });
  assert.equal(passageOf("nothing here", "Telehealth"), null);
});
test("the last twelve months still hold in January what happened the summer before", () => {
  const all = built([{ id: "v", kind: "visit", start: "2026-08-13", people: ["Ana Ruiz, MD"] }, { id: "s", kind: "scan", title: "MRI", start: "2026-10-07" }]);
  const rolling = spanOf(all, [], "2027-01-15");
  assert.deepEqual([rolling.appointments.length, rolling.scans, rolling.months.length, rolling.months[0]!.name, rolling.months.find((m) => m.count)?.name], [1, 1, 12, "Feb", "Aug"]);
});
test("only what the patient filed under Questions is a question they asked, with the answer after or under it", () => {
  assert.deepEqual(askedIn("- Sleep\n\t- Doing more harm than good? She is a specialist\n- Questions\n\t- does my knee need a brace?\n\t\t- no, it needs strength\n\t\t- why is that?\n\t- Ice after? Go for a walk\n\t- [folder](https://example.com/a?b=1)\n3. swimming?"),
    [{ question: "Does my knee need a brace?", answer: "no, it needs strength" }, { question: "Ice after?", answer: "Go for a walk" }]);
  assert.deepEqual(askedIn("## Update\nIs it worse?\n## Questions\n- Do I need new shoes?\n## Notes\n- Really?"), [{ question: "Do I need new shoes?", answer: "" }]);
  assert.deepEqual(askedIn("### Questions from coach\n- What is the diagnosis?"), []);
});
test("dates and spans of time read plainly", () => {
  assert.deepEqual([rangeWords("2024-04-10", "2024-07-17"), rangeWords("2025-12-01", "2026-01-05"), rangeWords("2026-01-05", "2026-01-05")], ["Apr 10 to Jul 17, 2024", "Dec 1, 2025 to Jan 5, 2026", "Jan 5, 2026"]);
  assert.deepEqual([agoWords(3), agoWords(56), agoWords(240), agoWords(800)], ["3 Days", "8 Weeks", "8 Months", "2 Years"]);
});
