// The import form matches what a paper says against the places and visits already saved.
import test from "node:test";
import assert from "node:assert/strict";

test("a place on the page becomes the place the patient already has, spelled their way", async () => {
  const { matchPlace } = await import("../web/src/areas/import/matching.ts");
  const places = [{ name: "UW Health" }, { name: "MHMC" }, { name: "The Imaging Center at Cedar Hollow" }];
  assert.equal(matchPlace("UW Health 1 Main St Medical Center Orthopedics", places), "UW Health", "a name inside a longer one");
  assert.equal(matchPlace("uw health", places), "UW Health", "any case");
  assert.equal(matchPlace("Orthopaedics at MHMC", places), "MHMC", "an acronym on the page");
  assert.equal(matchPlace("Mercy-Hillcrest Medical Center", places), "MHMC", "the words an acronym stands for");
  assert.equal(matchPlace("Rate overall condition today", places), "", "nothing when nothing fits");
  assert.equal(matchPlace("Health Partners", places), "", "one shared word is not the same place");
});
test("a paper visit may already be saved: the same day, and the same place or clinician", async () => {
  const { samePerson, samePlace, sameVisits } = await import("../web/src/areas/import/matching.ts");
  assert.ok(samePerson("Robin Vale, PA", "Vale, Robin PA-C"), "order and credentials do not matter");
  assert.ok(!samePerson("Physician", "Physician"), "a role alone is not a name");
  assert.ok(!samePerson("Robin Vale, PA", "Ann Vale, MD"), "a shared last name is not enough");
  assert.ok(samePlace("MHMC", "Orthopaedics at MHMC") && !samePlace("UW Health", "MHMC"));
  const db = { sources: { journal: { name: "My journal" }, epic: { name: "Epic Hospital System" } }, nodes: [
    { id: "mine", kind: "visit", source: "journal", date: "2023-03-15", title: "MHMC", clinicians: ["Robin Vale, PA"] },
    { id: "portal", kind: "visit", source: "epic", date: "2023-03-16", title: "Office Visit", department: "EMC Family Medicine", clinicians: ["Ann Lee, MD"] },
  ] };
  const ids = (visit) => sameVisits(db, visit).map(({ visit: { id }, why }) => id + ":" + why.join("+"));
  assert.deepEqual(ids({ date: "2023-03-15", place: "Orthopaedics at MHMC", clinician: "Vale, Robin" }), ["mine:place+clinician"]);
  assert.deepEqual(ids({ date: "2023-03-15", place: "EMC Family Medicine", clinician: "" }), ["portal:place"], "a portal's day can be off by one");
  assert.deepEqual(ids({ date: "2023-03-14", place: "MHMC", clinician: "" }), [], "your own visits need the same day");
  assert.deepEqual(ids({ date: "2023-03-15", place: "UW Health", clinician: "Josef Tofte, MD" }), [], "the same day alone is not a match");
});
