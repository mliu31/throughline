import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-ignore plain JavaScript
import { everyday, namesFor, suggest } from "./suggest.mjs";
// @ts-ignore plain JavaScript
import { problemOf as problemIn } from "./problems.mjs";

const problemOf = problemIn as (record: object) => string;
const raw = (code: string) => ({ code: { coding: [{ system: "http://hl7.org/fhir/sid/icd-10-cm", code }] } });
const on = (chances: Record<string, number>, more: object = {}) =>
  suggest({ visit: { id: "v", title: "Visit" }, passages: ["x"], problems: [], tagged: new Set(), ...more }, (_: string, name: string) => chances[name]).map((found: { title: string }) => found.title);

test("an illness has to be surer than an everyday problem", () => {
  assert.deepEqual(on({ "gout": 0.89, "foot problem": 0.71 }), ["Foot problem"]);
  assert.deepEqual(on({ "gout": 0.9, "foot problem": 0.71 }), ["Gout", "Foot problem"]);
  assert.deepEqual(on({ "shingles": 0.95, "skin problem": 0.99 }), ["Shingles"], "the illness says it, so the general name is left out");
  assert.deepEqual(on({ "POTS": 0.95 }, { dismissed: ["pots"] }), [], "a no is a no");
});

test("an illness has one name, whether a hospital's code or Jeff found it", () => {
  for (const [code, title, name] of [["B02.9", "Zoster without complications", "Shingles"], ["M10.9", "Gout, unspecified", "Gout"], ["K80.20", "Calculus of gallbladder", "Gallstones"], ["G90.A", "Postural orthostatic tachycardia syndrome", "POTS"], ["E28.2", "PCOS", "Polycystic ovaries"]])
    assert.equal(problemOf({ title, raw: raw(code!) }), name);
  assert.equal(problemOf({ title: "Ovarian cyst", raw: raw("N83.20") }), "Ovarian cyst", "one with no plain name keeps the hospital's");
  assert.equal(problemOf({ title: "gout" }), "Gout");
});

test("no name is asked twice", () => {
  assert.equal(new Set(everyday.map((name: string) => name.toLowerCase())).size, everyday.length);
  assert.equal(namesFor([{ title: "Gout" }, { title: "SHINGLES" }]).length, everyday.length, "a patient's own problem with the same name is the same question");
});
