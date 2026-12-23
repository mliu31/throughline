import assert from "node:assert/strict";
import { test } from "node:test";
import { problemChoices, visitChoices } from "./choices.ts";
import { appointmentsIn, kindOf } from "./year.ts";
import type { Events, HealthEvent, Kind, RecordNode } from "../../lib/types.ts";

const node = (id: string, kind: Kind, more: Partial<RecordNode> = {}): RecordNode => ({ id, kind, title: id, text: "", author: "", source: "journal", ...more });
const visit = (id: string, date: string, more: Partial<RecordNode> = {}) => node(id, "visit", { date, completed: true, source: "north", ...more });

test("problems of the same name are one choice, and each starts with a capital", () => {
  assert.deepEqual(problemChoices([node("a", "problem", { title: "sore knee" }), node("b", "condition", { title: "Sore Knee" }), node("c", "note")]), [{ id: "", title: "No problem linked" }, { id: "a", title: "Sore knee" }]);
});
test("a visit is told apart by its date, its reason when its name says nothing, and more only when two look alike", () => {
  const choices = visitChoices([
    visit("a", "2023-06-02", { title: "Outpatient", reasons: ["X-Ray Exam"] }), visit("b", "2024-01-05", { title: "knee check", clinicians: ["Ana Ruiz, MD"] }), visit("c", "2024-01-05", { title: "Knee Check", specialty: "Sports Medicine" }),
    visit("d", "2024-02-01", { title: "Canceled one", facts: [["Status", ["Cancelled"]]] }), visit("e", "2023-06-02", { title: "Outpatient", reasons: ["X-Ray Exam"] })]);
  assert.deepEqual(choices.map(({ id }) => id), ["b", "c", "a"]);
  assert.equal(choices[2]!.title, "Jun 2, 2023 · X-Ray Exam");
  assert.match(choices[0]!.title, /^Jan 5, 2024 · Knee Check · .*Ruiz/);
  assert.equal(choices[1]!.title, "Jan 5, 2024 · Knee Check · Sports Medicine");
});
// Made-up events, the way schema.mjs hands them out.
const ev = (id: string, kind: HealthEvent["kind"], start: string, more: Partial<HealthEvent> & { rule?: string } = {}): HealthEvent => {
  const { rule = "visit", ...rest } = more;
  return { id, kind, title: id, start, end: start, precision: "day", shown: start, dated: "", people: [], places: [], evidence: [{ id: id + "x", record: "r", rule, quote: "", said: "", wrote: start }], records: ["r"], ...rest };
};
const built = (events: HealthEvent[], more: Partial<Events> = {}): Events => ({ records: [], events, problems: [], links: [], asks: [], left: [], charts: {}, ...more });

test("an appointment is a visit or a therapy session on a known day that took place", () => {
  const events = [ev("a", "visit", "2026-02-03"), ev("b", "visit", "2026-02-03", { title: "Same day, second visit" }), ev("c", "treatment", "2026-03-01", { rule: "labeled-visit" }),
    ev("d", "treatment", "2026-03-01", { rule: "prescription" }), ev("e", "treatment", "2026-01-05", { rule: "note-heading", end: "2026-04-01" }), ev("f", "visit", "2026-05", { precision: "month" }),
    ev("g", "visit", "2026-04-04", { visits: ["v"] }), ev("h", "note", "2026-04-05"), ev("i", "visit", "2025-12-31")];
  const nodes = [visit("v", "2026-04-04", { encounterStatus: "cancelled" })];
  assert.deepEqual(appointmentsIn(built(events), nodes, 2026).map(({ id }) => id), ["a", "b", "c"]);
});
test("how an appointment happened is given only when its saved visit says", () => {
  const saved = (more: Partial<RecordNode>) => [visit("v", "2026-01-01", more)];
  assert.deepEqual([kindOf(saved({ mode: "Virtual" })), kindOf(saved({ visitTypes: ["Office Visit"] })), kindOf(saved({ mode: "In person" })), kindOf(saved({ title: "Knee" })), kindOf([])],
    ["Phone or Video", "In Person", "In Person", "", ""]);
});
