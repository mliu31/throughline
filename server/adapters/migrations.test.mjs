// The upgrade steps that bring an older records file up to date, including what they do to what was saved in it.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bringIn, listBackups, openStore } from "./store.mjs";
import { migrations } from "./migrations.mjs";
import { afterwards, ended, inStore, opened, place, program, workspace } from "./store.test-help.mjs";

// Every store a test opens, here or in an app it starts, uses this key, so nothing is put in this computer's password store.
process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

test("an older file is backed up, then upgraded step by step in one go, or not at all", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-migrate-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const value = { patient: "Sam", nodes: [{ id: "a", kind: "visit", title: "Clinic" }], edges: [{ id: "e", from: "a", to: "a", label: "x" }], sources: {} };
  inStore(dir, (store) => store.save("personal", value), { steps: [] });
  // A step that fails leaves the file as it was, at its old version, and says why.
  const broken = [...migrations.slice(0, 1), { version: 3, about: "breaks", up() { throw Error("step broke"); } }];
  assert.throws(() => openStore(dir, { steps: broken }), (error) => /could not be updated/.test(error.message) && error.cause.message === "step broke");
  assert.deepEqual(inStore(dir, (store) => store.load("personal"), { steps: [] }), value, "nothing changed");
  assert.deepEqual(listBackups(dir).map(({ reason }) => reason), ["before-v3"], "the backup came first");
  // The real steps run once, and opening again runs none.
  assert.deepEqual(inStore(dir, (store) => store.load("personal")), value);
  assert.equal(listBackups(dir).length, 2);
  assert.equal(inStore(dir, (store) => store.load("personal")).patient, "Sam");
  assert.equal(listBackups(dir).length, 2, "an upgraded file is not upgraded again");
  // A file from a newer version is never opened by an older one.
  assert.throws(() => openStore(dir, { steps: migrations.slice(0, 1) }), /newer throughline/);
});

test("programs opening an older file at once wait for one upgrade and one backup", async (t) => {
  const dir = place(t, "together");
  const coverage = Object.fromEntries(Array.from({ length: 5 }, (_, i) => ["S" + i, "1 retrieved"]));
  inStore(dir, (store) => store.save("personal", { ...workspace(4000, "t".repeat(400)), sources: { epic: { name: "Epic sandbox", coverage } } }), { steps: [] });
  const go = path.join(dir, "go");
  const opener = () => program(t, `
    import { existsSync } from "node:fs";
    const [dir, go] = process.argv.slice(2);
    console.log("ready");
    const wait = () => { if (!existsSync(go)) return setTimeout(wait, 1); try { store.openStore(dir).close(); console.log("opened"); } catch (error) { console.log("failed: " + error.message); } };
    wait();`, [dir, go]);
  const openers = [opener(), opener(), opener()];
  await Promise.all(openers.map((child) => new Promise((done) => child.stdout.once("data", done))));
  writeFileSync(go, "");
  const said = await Promise.all(openers.map(ended));
  assert.deepEqual(said.map(({ out }) => out.trim()), ["opened", "opened", "opened"]);
  assert.deepEqual(listBackups(dir).map(({ reason }) => reason), ["before-v" + migrations.at(-1).version], "one backup");
  const sources = inStore(dir, (store) => store.load("personal").sources);
  assert.deepEqual([sources.epic.name, sources.epic.coverage.S0], ["Epic Hospital System", { got: 1, complete: true, reasons: [] }]);
});

test("records from the older JSON files go through every upgrade step", (t) => {
  const dir = place(t, "older-json");
  writeFileSync(path.join(dir, "personal.json"), JSON.stringify({ patient: "Sam", nodes: [], edges: [], sources: { epic: { name: "Epic sandbox", coverage: { Encounter: "2 retrieved · incomplete (403)" } } } }));
  writeFileSync(path.join(dir, "jeff.json"), JSON.stringify({ somehash: { "knee problem": 0.9 }, due: ["r1"] }));
  const store = openStore(dir, { moveIn: true });
  afterwards(t, () => store.close());
  assert.deepEqual(bringIn(store, dir), { records: ["personal.json", "jeff.json"], files: 0 });
  const { epic } = store.load("personal").sources;
  assert.equal(epic.name, "Epic Hospital System");
  assert.deepEqual(epic.coverage.Encounter, { got: 2, complete: false, reasons: [{ code: "http", status: 403 }] });
  assert.equal(store.get("jeff"), undefined);
  assert.deepEqual(store.get("jeff:personal"), { model: null, answers: { somehash: { "knee problem": 0.9 } }, failed: {}, due: ["r1"] });
  assert.ok(!existsSync(path.join(dir, "personal.json")) && !existsSync(path.join(dir, "jeff.json")));
});

test("old coverage lines that do not say they came back whole read as incomplete after the upgrade", (t) => {
  const dir = place(t, "coverage");
  const lines = { a: "2 retrieved · incomplete", b: "failed", c: "", d: "1 retrieved · INCOMPLETE (403)", e: "2 of 3 retrieved", f: "12 retrieved", g: "0 retrieved · incomplete (403)" };
  const old = openStore(dir, { steps: [] });
  old.save("personal", { nodes: [], edges: [], sources: { epic: { name: "Epic", coverage: lines } }, recordRequests: [], answers: {} });
  old.close();
  const coverage = opened(t, dir).load("personal").sources.epic.coverage;
  const complete = Object.fromEntries(Object.entries(coverage).map(([name, value]) => [name, value.complete]));
  assert.deepEqual(complete, { a: false, b: false, c: false, d: false, e: true, f: true, g: false });
  assert.deepEqual(coverage.d.reasons, [{ code: "http", status: 403 }]);
  assert.deepEqual(coverage.b.reasons, [{ code: "unreadable" }]);
});
