import assert from "node:assert/strict";
import { test } from "node:test";
import type { HealthEvent } from "../../lib/types.ts";
import type { Appointment } from "../journal/year.ts";
import { calendarOf, blankYear, fitOf } from "./calendar.ts";

// Made-up patients only.
const event = (e: Partial<HealthEvent> & { id: string; kind: HealthEvent["kind"]; start: string }): HealthEvent => ({ title: "", end: e.start, precision: "day", shown: e.start, dated: "happened", people: [], places: [], evidence: [], records: [], ...e });
const span = (...held: string[]) => ({ from: "2026-01-01", to: "2026-12-22", months: Array.from({ length: 12 }, (_, i) => ({ key: "2026-" + String(i + 1).padStart(2, "0"), name: "", count: 0 })), appointments: held.map((id): Appointment => ({ id, open: id, day: "", name: "", who: [], where: [], kind: "" })) });

const day = (months: ReturnType<typeof calendarOf>["months"], key: string) => months[+key.slice(5, 7) - 1]!.days[+key.slice(8) - 1]!;

test("each thing is on its day, with the appointment first, and nothing outside the twelve months", () => {
  const { months, counts } = calendarOf([event({ id: "n", kind: "note", title: "Notes", start: "2026-03-04" }), event({ id: "v", kind: "visit", people: ["Ana Ruiz, MD"], places: ["North Clinic"], start: "2026-03-04", visits: ["saved"] }), event({ id: "s", kind: "scan", title: "MRI KNEE", start: "2026-03-01" }), event({ id: "old", kind: "note", start: "2025-12-31" }), event({ id: "later", kind: "note", start: "2026-12-23" })], span("v"));
  assert.deepEqual(months.map((m) => m.days.filter((d) => d.marks.length).length), [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(day(months, "2026-03-04").marks.map((m) => [m.name, m.open, m.sub]), [["Dr. Ana Ruiz", "saved", ["North Clinic"]], ["Notes", "n", []]]);
  assert.deepEqual(day(months, "2026-03-04").marks.map((mark) => mark.kind), ["visit", "note"]);
  assert.equal(day(months, "2026-03-01").marks[0]!.name, "Knee MRI");
  assert.deepEqual(counts, [["visit", 1], ["scan", 1], ["note", 1]]);
});
test("every month has all its days, each under its weekday", () => {
  const { months } = calendarOf([], span());
  assert.deepEqual(months.map((m) => m.days.length), [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  // The 1st of January 2026 was a Thursday, and the 1st of March a Sunday.
  assert.deepEqual([months[0]!.pad, months[2]!.pad, months[0]!.days[0]!.key, months[11]!.days.at(-1)!.key], [4, 0, "2026-01-01", "2026-12-31"]);
});
test("a therapy session is drawn and counted as the treatment it is, and a visit that did not happen is not shown", () => {
  const { months, counts } = calendarOf([event({ id: "pt", kind: "treatment", title: "Physical Therapy", start: "2026-05-02" }), event({ id: "off", kind: "visit", title: "Checkup", start: "2026-05-03" })], span("pt"));
  assert.deepEqual([day(months, "2026-05-02").marks.map((m) => [m.id, m.kind]), day(months, "2026-05-03").marks], [[["pt", "treatment"]], []]);
  assert.deepEqual(counts, [["treatment", 1]]);
});
test("the same thing twice on a day is one line with a count, and still counts twice", () => {
  const { months, counts } = calendarOf([event({ id: "a", kind: "treatment", title: "Yoga", start: "2026-05-02", places: ["North Clinic"] }), event({ id: "b", kind: "treatment", title: "yoga", start: "2026-05-02", places: ["South Clinic"] }), event({ id: "c", kind: "treatment", title: "Yoga", start: "2026-05-09" })], span());
  assert.deepEqual(day(months, "2026-05-02").marks.map((m) => [m.id, m.count, m.sub]), [["a", 2, ["North Clinic", "South Clinic"]]]);
  assert.equal(day(months, "2026-05-09").marks[0]!.count, 1);
  assert.deepEqual(counts, [["treatment", 3]]);
});
test("what is known only to a month or a season, a treatment from before, and a scan known only by the day its page was written are on no day and not counted", () => {
  const { months, counts } = calendarOf([event({ id: "a", kind: "treatment", title: "Yoga", start: "2026-01-01", end: "2026-03-31", precision: "season", shown: "Winter 2026" }), event({ id: "b", kind: "note", title: "Plan", start: "2026-09-01", end: "2026-09-30", precision: "month", shown: "September 2026" }),
    event({ id: "c", kind: "scan", title: "MRI KNEE", start: "2026-09-24" }), event({ id: "d", kind: "treatment", title: "Pilates", start: "2025-11-03", end: "2026-02-01" }), event({ id: "e", kind: "scan", title: "MRI HIP", start: "2026-05-08", dated: "written" })], span());
  assert.deepEqual(months.flatMap((m) => m.days).filter((d) => d.marks.length).map((d) => [d.key, d.marks.map((m) => m.name)]), [["2026-09-24", ["Knee MRI"]]]);
  assert.deepEqual(counts, [["scan", 1]]);
});
test("the months go six across on a wide page and two on a phone, with every day a whole number of pixels", () => {
  assert.deepEqual([fitOf(742), fitOf(618), fitOf(301), fitOf(246)], [{ across: 6, pitch: 15 }, { across: 6, pitch: 12 }, { across: 2, pitch: 20 }, { across: 1, pitch: 20 }]);
  // Twelve in a row only where a day is 14 wide. With height to spare a day can be 22, or the months take two rows.
  assert.deepEqual([fitOf(1235), fitOf(1352), fitOf(1585), fitOf(1150, 16, true), fitOf(1585, 16, false, true)], [{ across: 6, pitch: 18 }, { across: 12, pitch: 14 }, { across: 12, pitch: 16 }, { across: 6, pitch: 22 }, { across: 6, pitch: 18 }]);
  // A window too short for two rows gets one row of smaller days, but never days under 8 wide, and never on a phone.
  assert.deepEqual([fitOf(1235, 16, false, false, true), fitOf(998, 16, false, false, true), fitOf(789, 16, false, false, true), fitOf(301, 16, false, false, true)], [{ across: 12, pitch: 12 }, { across: 12, pitch: 9 }, { across: 6, pitch: 16 }, { across: 2, pitch: 20 }]);
});
test("the empty year has every day of each of its twelve months, the 1st under its weekday", () => {
  const year = blankYear("2024-03-15");
  assert.deepEqual([year.length, year[0]!.key, year.at(-1)!.key], [12, "2023-04", "2024-03"]);
  const feb = year.find((month) => month.key === "2024-02")!;
  assert.deepEqual([feb.days.length, feb.pad, feb.days.at(-1)!.key], [29, 4, "2024-02-29"]);
});
test("each thing is counted once under its problem, problems in the order given and what has none last", () => {
  const home: Record<string, string> = { a: "back", b: "knee", c: "knee" };
  const { flows, months } = calendarOf([event({ id: "a", kind: "scan", title: "MRI", start: "2026-02-02" }), event({ id: "b", kind: "treatment", title: "Yoga", start: "2026-02-03" }), event({ id: "c", kind: "treatment", title: "Yoga", start: "2026-02-03" }), event({ id: "d", kind: "note", title: "Plan", start: "2026-02-04" })], span(), (id) => home[id] ?? "", ["knee", "back"]);
  assert.deepEqual(flows, [{ from: "knee", kind: "treatment", n: 2 }, { from: "back", kind: "scan", n: 1 }, { from: "", kind: "note", n: 1 }]);
  assert.deepEqual(day(months, "2026-02-03").marks.map((m) => [m.count, m.of]), [[2, ["knee"]]]);
});
