import assert from "node:assert/strict";
import { test } from "node:test";
import type { About, Look } from "./about.ts";
import { pageOf, pageWith } from "./paging.ts";
import { foldRows, monthsIn, planPicture, yearsOf, type Mark, type Row } from "./picture.ts";

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
test("twenty entries at a time, and never more", () => {
  const pages = (total: number) => { const out = []; for (let at: number | null = 0; at !== null;) { const page: ReturnType<typeof pageOf> = pageOf(upTo(total), at); out.push(page.items.length); at = page.after; } return out; };
  assert.deepEqual([pages(1), pages(20), pages(21), pages(55)], [[1], [20], [20, 1], [20, 20, 15]]);
  const last = pageOf(upTo(55), 40);
  assert.deepEqual([last.from, last.to, last.total, last.before, last.after], [41, 55, 55, 20, null]);
  assert.deepEqual([pageOf([], 0).total, pageOf(upTo(5), 90).from, pageOf(upTo(42), 40).from], [0, 1, 41]);
});
test("the page an entry is on holds it, wherever it is", () => {
  for (const total of [1, 12, 13, 42, 53]) for (const i of upTo(total)) assert.ok(pageOf(upTo(total), pageWith(i - 1, total)).items.includes(i));
});

const p = (id: string, look: Look = "mine") => ({ id, title: id + " pain", look, records: new Set<string>() });
const marks: Mark[] = [["a", "2020-02-03"], ["b", "2022-05-01"], ["c", "2022-05-01"], ["d", "2022-05-02"], ["e", "2023-11-30"], ["f", "2023"], ["g", ""]].map(([id, day]) => ({ id: id!, day: day!, when: day!, title: "Visit " + id }));
const about: About = { problems: [p("knee"), p("ear", "found"), p("skin", "found")], on: new Map([["a", ["knee"]], ["b", ["knee", "ear"]], ["c", ["ear"]], ["d", ["ear"]], ["e", []]].map(([id, on]) => [id as string, new Set(on)])), maybe: new Map([["b", new Set(["knee"])]]), of: new Map() };
const none = { dates: "", from: "", to: "" }, plan = (change: Partial<Parameters<typeof planPicture>[0]> = {}) => planPicture({ shown: marks, ever: marks, all: marks, about, problem: "", dates: none, today: "2026-12-20", room: 400, ...change });
const inYear = (year: string) => marks.filter(({ day }) => day.startsWith(year));

test("a row for each problem with an entry, the patient's own first, then what has no tag", () => {
  const { rows, columns, months } = plan();
  assert.deepEqual([months, columns.map((c) => c.name)], [false, ["2020", "2021", "2022", "2023"]]);
  assert.deepEqual(rows.map((row) => [row.title, row.look, row.dots.map((dot) => dot.id)]), [["Knee Pain", "mine", ["a", "b"]], ["Ear Pain", "found", ["b", "c", "d"]], ["Not Tagged Yet", "", ["f", "e"]]]);
  assert.equal(rows.at(-1)!.bar, null);
  assert.deepEqual(plan({ problem: "ear" }).rows.map((row) => row.id), ["ear"]);
  assert.deepEqual(plan({ shown: [] }).rows, []);
});
test("the dots are the entries of the list, whatever it is filtered by", () => {
  for (const shown of [marks, marks.slice(1, 3), inYear("2022")]) {
    const drawn = new Set(plan({ shown }).rows.flatMap((row) => row.dots.map((dot) => dot.id)));
    assert.deepEqual([...drawn].sort(), shown.filter((mark) => mark.day).map((mark) => mark.id));
  }
});
test("dots stay in their own year and never sit on the same spot", () => {
  const { rows, columns } = plan(), ear = rows[1]!.dots.map((dot) => dot.x), year = columns[2]!;
  assert.ok(ear.every((x, i) => x > year.x && x < year.x + year.width && (!i || x - ear[i - 1]! > 5)));
  const many = upTo(60).map((i) => ({ id: "x" + i, day: "2021-12-31", when: "", title: "Visit" })), crowd = plan({ shown: many, ever: many, all: [...marks, ...many] }).rows[0]!.dots.map((dot) => dot.x);
  assert.ok(crowd.every((x) => x > 100 && x < 200));
});
test("one year opens into its months, and a bar runs off the edge where the problem goes on", () => {
  const { months, columns, rows, width } = plan({ shown: inYear("2022"), dates: { ...none, dates: "2022" } });
  assert.deepEqual([months, columns.length, columns[0]!.name, columns[11]!.name, width], [true, 12, "Jan", "Dec", 576]);
  assert.deepEqual(rows.map((row) => row.id), ["knee", "ear"]);
  assert.deepEqual([rows[0]!.bar!.from, rows[0]!.bar!.to === rows[0]!.dots[0]!.x], [0, true]);
  assert.equal(rows[0]!.dots[0]!.label!.words, "Visit b");
  // A name too long for its place is left to the dot, never cut off.
  const long = plan({ shown: inYear("2022").map((mark) => ({ ...mark, title: "A visit with quite a long name" })), dates: { ...none, dates: "2022" } });
  assert.ok(long.rows.every((row) => row.dots.every((dot) => !dot.label && dot.title.endsWith("long name"))));
  // Names that would run into each other go over and under, and the third is left out.
  assert.deepEqual(rows[1]!.dots.map((dot) => dot.label && dot.label.above), [false, true, undefined]);
});
test("a short stretch shows months, a long or open one years", () => {
  const recent = plan({ dates: { ...none, dates: "recent" } }).columns;
  assert.deepEqual([recent.length, recent[0]!.name, recent[0]!.under, recent[1]!.under, recent[12]!.name, recent[12]!.under], [13, "Dec", "2025", "2026", "Dec", ""]);
  const days = (from: string, to: string) => plan({ dates: { dates: "choose", from, to } }).columns.map((c) => c.name + c.under);
  assert.deepEqual([days("2022-04-10", "2022-05-03"), days("2021-01-01", "2023-02-01"), days("2022-01-01", "")], [["Apr2022", "May"], ["2021", "2022", "2023"], ["2022", "2023"]]);
});
test("a day known only by its year or month sits where the list has it", () => {
  assert.deepEqual([monthsIn("2020") - 2020 * 12, monthsIn("2020-03") - 2020 * 12, yearsOf(marks)], [0, 2.5, ["2020", "2022", "2023"]]);
});
test("about eight problems show, then one button for the rest, which is never for one or two", () => {
  const rows = (n: number): Row[] => [...upTo(n).map((i) => ({ id: "p" + i, title: "", look: "" as const, dots: [], bar: null })), { id: "", title: "Not Tagged Yet", look: "" as const, dots: [], bar: null }];
  const fold = (n: number, open = false) => { const { rows: shown, problems, folds } = foldRows(rows(n), open); return [shown.length, problems, folds, shown.at(-1)!.id]; };
  assert.deepEqual([fold(1), fold(10), fold(21), fold(21, true), fold(40)], [[2, 1, false, ""], [11, 10, false, ""], [9, 21, true, ""], [22, 21, true, ""], [9, 40, true, ""]]);
});
test("a dot is hollow on a row it is only suggested for, and only there", () => {
  const { rows } = plan(), hollow = rows.flatMap((row) => row.dots.filter((dot) => dot.maybe).map((dot) => [row.id, dot.id]));
  assert.deepEqual(hollow, [["knee", "b"]]);
});
