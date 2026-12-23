// Tests which visit a paper record goes under when the patient already has one for that day and place.

import test from "node:test";
import assert from "node:assert/strict";
import { fillVisit, sameSitting } from "./sitting.mjs";

test("a second paper from one sitting goes under the visit the first one made", () => {
  const visit = (id, more) => ({ id, kind: "visit", source: "journal", date: "2026-03-04", title: "Harbor Dental", clinicians: [], ...more });
  const nodes = [visit("a"), visit("b", { title: "Lake Clinic", clinicians: ["Ann Lee, MD"] }), visit("c", { source: "own-1" }), { id: "d", kind: "note", source: "journal", date: "2026-03-04", title: "Harbor Dental" }];
  const found = (paper) => sameSitting(nodes, { date: "2026-03-04", clinician: "", ...paper })?.id;
  assert.equal(found({ title: " harbor  dental " }), "a", "the same day and place, however it is typed");
  assert.equal(found({ title: "Harbor Dental", date: "2026-03-05" }), undefined, "another day is another visit");
  assert.equal(found({ title: "Harbor Dental Group" }), undefined, "another place is another visit");
  assert.equal(found({ title: "Harbor Dental", clinician: "Sam Cole, DDS" }), "a", "a visit that names nobody takes a paper that does");
  assert.equal(found({ title: "Lake Clinic", clinician: "Lee, Ann" }), "b", "the same clinician, written another way");
  assert.equal(found({ title: "Lake Clinic" }), "b", "a paper that names nobody");
  assert.equal(found({ title: "Lake Clinic", clinician: "Sam Cole, OT" }), undefined, "someone else seen that day is another visit");
  assert.equal(found({ title: "" }), undefined);
});

test("a later paper only adds what the visit did not say", () => {
  const visit = { clinicians: [], specialty: "Dental", mode: "" };
  assert.deepEqual(fillVisit(visit, { diagnosis: "Cavity" }, { clinician: "Sam Cole, DDS", specialty: "Imaging", mode: "In person", complaint: "Check-up", diagnosis: "Something else", treatment: " " }),
    { clinicians: ["Sam Cole, DDS"], specialty: "Dental", mode: "In person", story: { complaint: "Check-up", diagnosis: "Cavity" } });
  assert.deepEqual(fillVisit({ clinicians: ["Ann Lee, MD"] }, undefined, { clinician: "Sam Cole, DDS" }), { clinicians: ["Ann Lee, MD"], specialty: "", mode: "", story: {} });
});
