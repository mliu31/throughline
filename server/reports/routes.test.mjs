// The report routes take only words, and keep them only for a problem the app lists.
import test from "node:test";
import assert from "node:assert/strict";
import { enter } from "../../tests/enter.mjs";
import { app } from "../http/app-with-output.test-help.mjs";

test("a report's words and a shared report take only words, so the share page never shows a doctor anything else", async (t) => {
  const { dir, post } = await app(t), cookie = await enter(dir);
  const problem = (await post("entries", { kind: "problem", title: "Test Problem", text: "made up", date: "2020" }, cookie)).body.id;
  for (const words of [{ doctor: { a: 1 } }, { why: ["x", "y"] }, { short: 42 }, { questions: true }, "words", null]) {
    assert.deepEqual(await post("report-words", { problem, words }, cookie), { status: 400, body: { error: "Invalid request." } }, JSON.stringify(words));
  }
  const report = { title: "Test Problem", prepared: "Dec 21, 2026", why: "Dizzy", questions: ["Why?"], parts: [{ title: "Visits", rows: [{ when: "Jan 5, 2026", name: "Clinic", by: "Dr. Ana Ruiz" }], more: "" }] };
  for (const wrong of [{ title: { a: 1 } }, { why: ["a", "b"] }, { questions: "one" }, { questions: [{ a: 1 }] }, { parts: [{ title: "Visits", rows: [{ when: 5, name: "Clinic" }] }] }, { parts: "Visits" }]) {
    assert.deepEqual(await post("share", { problem, days: 7, report: { ...report, ...wrong } }, cookie), { status: 400, body: { error: "Invalid request." } }, JSON.stringify(wrong));
  }
  assert.equal((await post("share", { problem, days: "0x7", report }, cookie)).status, 400);
  assert.equal((await post("report-words", { problem, words: { doctor: "Dr. Ana Ruiz", why: "Dizzy" } }, cookie)).status, 200);
  const made = await post("share", { problem, days: "7", report }, cookie);
  assert.equal(made.status, 200);
  const page = await (await fetch(made.body.url)).text();
  assert.match(page, /<h1>Test Problem<\/h1>/);
  assert.doesNotMatch(page, /\[object Object\]/);
});

test("words and links are kept only for a problem the app lists, never one made up", async (t) => {
  const { dir, get, post } = await app(t), cookie = await enter(dir);
  const report = { title: "Asthma", prepared: "Dec 21, 2026", why: "Short of breath" };
  for (const problem of ["found:made-up", "found:dskrNQenosI2LI9FDbXnVV", "found:asthma", "not-a-problem"]) {
    assert.equal((await post("report-words", { problem, words: { why: "junk" } }, cookie)).status, 400, problem);
    assert.equal((await post("share", { problem, days: 7, report }, cookie)).status, 400, problem);
  }
  assert.deepEqual((await (await get("/api/state", { cookie })).json()).reportWords ?? {}, {});
  // One the records name is listed, and takes words and a link.
  await post("entries", { kind: "visit", title: "Clinic", date: "2024-01-02", diagnosis: "Asthma" }, cookie);
  const named = (await (await get("/api/events", { cookie })).json()).problems.find((problem) => problem.found);
  assert.equal(named?.title, "Asthma");
  assert.equal((await post("report-words", { problem: named.id, words: { why: "Short of breath" } }, cookie)).status, 200);
  assert.equal((await post("share", { problem: named.id, days: 7, report }, cookie)).status, 200);
  assert.deepEqual(Object.keys((await (await get("/api/state", { cookie })).json()).reportWords), [named.id]);
});
