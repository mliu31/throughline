import assert from "node:assert/strict";
import { test } from "node:test";
import { eventName, peopleOf } from "./words.ts";
import type { HealthEvent } from "../../lib/types.ts";

const event = (kind: HealthEvent["kind"], title: string, people: string[] = []) => ({ kind, title, people, places: [] as string[] }) as unknown as HealthEvent;
test("a clinician reads the same on the chart and on the details, with no middle initial", () => {
  assert.equal(eventName(event("visit", "", ["Ana B Ruiz, MD"])), "Dr. Ana Ruiz");
  assert.deepEqual(peopleOf(event("visit", "", ["Ana B. Ruiz, MD", "Ana Ruiz, MD"])), ["Dr. Ana Ruiz"], "and only once");
  assert.deepEqual(peopleOf(event("treatment", "Exercises", ["Sam T. Lee"])), ["Sam Lee"]);
});
test("a single letter that is part of a title stays", () => {
  assert.equal(eventName(event("explanation", "Vitamin D Deficiency")), "Vitamin D Deficiency");
  assert.equal(eventName(event("treatment", "Hepatitis B Vaccine")), "Hepatitis B Vaccine");
});
test("a visit goes by its own name, and by who was seen only when it has none", () => {
  assert.equal(eventName(event("visit", "Neck Pain", ["Ana Ruiz, MD"])), "Neck Pain");
  assert.equal(eventName(event("visit", "", ["Ana Ruiz, MD"])), "Dr. Ana Ruiz");
});
