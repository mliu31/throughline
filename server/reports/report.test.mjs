// A shared report's page, for links made now and links made before reports.
import test from "node:test";
import assert from "node:assert/strict";
import { share as shareReport, sharePage } from "./report.mjs";

test("a link made before reports still opens as the brief it was", () => {
  const old = { title: "Sore <Wrist>", created: "2026-12-01T00:00:00Z", expires: "2026-12-31T00:00:00Z", snapshot: { patient: "Rosa Vale", demo: false, sections: [{ title: "What we tried", text: "A splint & rest", refs: ["a"] }], records: [{ id: "a", title: "Hand X-Ray", date: "2026-11-02", text: "No fracture." }] } }, html = sharePage(old);
  for (const words of ["Sore &lt;Wrist&gt;", "A splint &amp; rest", 'href="#r0">Hand X-Ray', "No fracture."]) assert.ok(html.includes(words), words);
  // One made now keeps its problem, so it can be found again, and its words exactly as they were.
  const db = { demo: false, nodes: [], shares: [] }, report = { title: "Headaches", prepared: "Dec 20, 2026", parts: [{ title: "Visits", rows: [{ when: "Jan 5, 2026", name: "Dr. Ana Ruiz", by: "North Clinic" }], more: "and 6 earlier visits" }], questions: [] };
  const made = shareReport(db, { problem: "found:headaches0000000000000", report, days: 1 }, { id: "s", hash: "h", now: Date.parse("2026-12-20"), found: (id) => id === "found:headaches0000000000000" });
  assert.deepEqual([db.shares.length, made.problem, made.expires, sharePage(made)], [1, "found:headaches0000000000000", "2026-12-21T00:00:00.000Z", sharePage(structuredClone(made))]);
  assert.match(sharePage(made), /and 6 earlier visits/);
});
