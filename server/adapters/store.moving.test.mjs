// How the store takes in what the older JSON version left behind, and what the app says when it cannot.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, linkSync, symlinkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bringIn, fileName, listBackups, openStore } from "./store.mjs";
import { migrations } from "./migrations.mjs";
import { inStore, opened, personal, place, put, root } from "./store.test-help.mjs";

// Every store a test opens, here or in an app it starts, uses this key, so nothing is put in this computer's password store.
process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";
const fileNames = (files) => files.list("").map(({ name }) => name);
// The folder holds nothing but the records file, its journal and the backups.
const onlyStore = (dir) => readdirSync(dir).filter((name) => !name.startsWith(fileName) && name !== "backups");

test("what was saved before the database moves in whole, and the older files go only after a locked backup", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-older-")), personal = { patient: "Sam", nodes: [{ id: "p", kind: "scan", title: "Letter" }], edges: [], sources: {}, answers: [] };
  const put = async (name, data) => { await mkdir(path.dirname(path.join(dir, name)), { recursive: true }); await writeFile(path.join(dir, name), data); };
  await put("personal.json", JSON.stringify(personal));
  await put("jeff.json", JSON.stringify({ a: { hip: 0.5 } }));
  await put("p.scan", Buffer.from([1, 2, 3]));
  await put("imaging/2024 MRI/one.dcm", "DICM");
  await put("requests/r-request.pdf", "%PDF");
  await put("drafts/d.json", "{}");
  await put("drafts/notes.txt", "not brought in");
  await put("health-systems.json.gz", "public");
  // A new file takes them in at its first layout, so every upgrade step runs on them too.
  const store = openStore(dir, { moveIn: true }), files = store.files;
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const done = bringIn(store, dir);
  assert.deepEqual([done.files, JSON.stringify(store.load("personal")), store.get("jeff:personal")], [4, JSON.stringify(personal), { model: null, answers: { a: { hip: 0.5 } }, failed: {} }]);
  assert.deepEqual(fileNames(files), ["draft/d.json", "imaging/2024 MRI/one.dcm", "letter/r-request.pdf", "paper/p"]);
  assert.deepEqual(files.read("paper/p"), Buffer.from([1, 2, 3]));
  // Nothing unencrypted is left of what came in, and a locked copy was made first. What was not brought in stays.
  assert.deepEqual(readdirSync(dir).filter((name) => !name.startsWith(fileName)).sort(), ["backups", "drafts", "health-systems.json.gz"]);
  assert.deepEqual(readdirSync(path.join(dir, "drafts")), ["notes.txt"]);
  assert.deepEqual(listBackups(dir).map(({ reason }) => reason), ["moved-in"]);
  assert.equal(bringIn(store, dir), null, "once");
  // Records that are already here are never written over by an older file. It is set aside, encrypted.
  await put("personal.json", JSON.stringify({ ...personal, patient: "Someone" }));
  assert.deepEqual(bringIn(store, dir).setAside, ["personal.json"]);
  assert.equal(store.load("personal").patient, "Sam");
  assert.ok(!readdirSync(dir).includes("personal.json"));
});

test("an older version opened again after the move never stops the app, and what it saved is set aside encrypted", (t) => {
  const dir = place(t, "again");
  put(dir, "personal.json", JSON.stringify(personal));
  put(dir, "sessions.json", "{}");
  inStore(dir, (store) => bringIn(store, dir), { moveIn: true });
  // The older app signs someone in, adds a paper and a visit, and stops.
  put(dir, "sessions.json", JSON.stringify({ abc: { profile: "personal" } }));
  put(dir, "personal.json", JSON.stringify({ ...personal, nodes: [...personal.nodes, { id: "n2", title: "Added in the older app" }] }));
  put(dir, "p2.scan", "%PDF paper");
  const store = opened(t, dir, { moveIn: true }), done = bringIn(store, dir);
  assert.deepEqual(done.setAside, ["personal.json", "p2.scan"]);
  // A count, never a name: an older scan's folder says what it was of.
  assert.match(done.note, /left 2 files here that are not in your records\. They were not added.*encrypted/);
  assert.doesNotMatch(done.note, /personal|p2|scan/);
  assert.deepEqual(store.load("personal").nodes.map((n) => n.id), ["n1"], "nothing was merged");
  const kept = store.files.list("set-aside/").map(({ name }) => name);
  assert.equal(kept.length, 2);
  assert.match(store.files.read(kept.find((name) => name.endsWith("/personal.json"))).toString(), /Added in the older app/);
  assert.equal(store.files.read(kept.find((name) => name.endsWith("/p2.scan"))).toString(), "%PDF paper");
  assert.deepEqual(onlyStore(dir), [], "nothing unencrypted is left, and the sign-ins are gone");
  // Only a list of sign-ins: it goes, and nothing is said.
  put(dir, "sessions.json", "{}");
  assert.deepEqual(bringIn(store, dir), { records: [], files: 0 });
  assert.deepEqual(onlyStore(dir), []);
});

test("a cut-off or empty list of sign-ins counts as empty; records that cannot be read stop the move plainly", (t) => {
  for (const [label, text] of [["empty", ""], ["cut off", '{"abc": {"prof']]) {
    const dir = place(t, "torn");
    put(dir, "personal.json", JSON.stringify(personal));
    put(dir, "sessions.json", text);
    put(dir, "jeff.json", text);
    const store = opened(t, dir, { moveIn: true });
    assert.deepEqual(bringIn(store, dir)?.records, ["personal.json", "jeff.json"], label);
    assert.deepEqual([store.get("sessions"), store.load("personal").nodes.length], [{}, 1], label);
    assert.deepEqual(onlyStore(dir), [], label);
  }
  const dir = place(t, "torn-records");
  put(dir, "personal.json", JSON.stringify(personal).slice(0, 30));
  put(dir, "p.scan", "paper");
  assert.throws(() => openStore(dir, { moveIn: true }), (error) => error.message === "The older records file personal.json cannot be read, so nothing was moved into the encrypted file. It was left as it was.");
  assert.ok(existsSync(path.join(dir, "personal.json")) && existsSync(path.join(dir, "p.scan")), "both were left as they were");
});

test("what the older version left half written is thrown away, and nothing unencrypted is left", (t) => {
  const dir = place(t, "unfinished");
  put(dir, "personal.json", JSON.stringify(personal));
  put(dir, "personal.json.tmp", JSON.stringify(personal));
  put(dir, "jeff.json.tmp", "{}");
  put(dir, "drafts/d.json", "{}");
  put(dir, "drafts/0b5c1f47-0000-4000-8000-000000000000.tmp", "{}");
  put(dir, "imaging/2024 MRI/a.dcm", "DICM");
  put(dir, "imaging/2024 MRI/scan.json.tmp", "[]");
  put(dir, "imaging/.waiting-1234/part.dcm", "DICM waiting");
  const store = opened(t, dir, { moveIn: true });
  const done = bringIn(store, dir);
  assert.deepEqual([done.records, done.files, done.setAside], [["personal.json"], 2, undefined]);
  assert.deepEqual(store.files.list("").map(({ name }) => name), ["draft/d.json", "imaging/2024 MRI/a.dcm"], "only what was finished came in");
  assert.deepEqual(onlyStore(dir), []);
});

test("the folder two earlier versions moved the older files into is settled too", (t) => {
  const dir = place(t, "before-sqlite");
  put(dir, "personal.json", JSON.stringify(personal));
  put(dir, "p.scan", "paper");
  const store = opened(t, dir, { moveIn: true });
  bringIn(store, dir);
  // What is in the store already goes. Records it cannot tell came in are set aside, and nothing is left.
  put(dir, "before-sqlite/personal.json", JSON.stringify(personal));
  put(dir, "before-sqlite/sessions.json", "{}");
  put(dir, "before-sqlite/p.scan", "paper");
  put(dir, "before-sqlite/q.scan", "another paper");
  put(dir, "before-sqlite/imaging/.waiting-1/x.dcm", "DICM");
  const done = bringIn(store, dir);
  assert.deepEqual(done.setAside, ["before-sqlite/personal.json", "before-sqlite/q.scan"]);
  assert.deepEqual(onlyStore(dir), []);
});

test("the app shows the store's own words when it cannot start, and stops", (t) => {
  const newer = place(t, "newer");
  inStore(newer, (store) => store.save("personal", personal), { steps: [...migrations, { version: migrations.at(-1).version + 1, up() {} }] });
  const torn = place(t, "torn-start");
  put(torn, "personal.json", "{\"patient\": \"Sam");
  for (const [dir, said] of [[newer, "These records were saved by a newer throughline. Update it, then open them again."], [torn, "The older records file personal.json cannot be read, so nothing was moved into the encrypted file. It was left as it was."]]) {
    const ran = spawnSync(process.execPath, ["server/server.mjs"], { cwd: root, encoding: "utf8", timeout: 60000,
      env: { ...process.env, ASTER_DATA: dir, PORT: "59131", SHARE_PORT: "59132", VIEWER_PORT: "59133", RECORDS_LOOKUP: "off", DIRECTORY_REFRESH: "off", JEFF_COMMAND: "" } });
    assert.equal(ran.status, 1);
    assert.equal(ran.stderr.trim(), said);
    assert.doesNotMatch(ran.stdout + ran.stderr, /Sam|store\.mjs/);
  }
});

test("after a move the -wal is emptied", (t) => {
  const dir = place(t, "wal");
  put(dir, "personal.json", JSON.stringify(personal));
  put(dir, "p.scan", Buffer.alloc(3 * 1048576, 1));
  const store = opened(t, dir, { moveIn: true });
  bringIn(store, dir);
  assert.equal(statSync(path.join(dir, fileName + "-wal")).size, 0);
  assert.equal(store.files.read("paper/p").length, 3 * 1048576);
});

test("links in the data folder are never followed: what they lead to is left as it was, and set-aside is kept once", (t) => {
  const dir = place(t, "links"), outside = place(t, "outside");
  put(outside, "mine.txt", "USER FILE");
  put(outside, "inner/photo.jpg", "USER PHOTO");
  put(dir, "personal.json", JSON.stringify(personal));
  mkdirSync(path.join(dir, "imaging", "study"), { recursive: true });
  linkSync(path.join(outside, "mine.txt"), path.join(dir, "imaging", "study", "hard.dcm"));
  symlinkSync(path.join(outside, "inner"), path.join(dir, "imaging", "linked"), "junction");
  inStore(dir, (store) => bringIn(store, dir), { moveIn: true });
  assert.deepEqual([readFileSync(path.join(outside, "mine.txt"), "utf8"), readFileSync(path.join(outside, "inner", "photo.jpg"), "utf8")], ["USER FILE", "USER PHOTO"]);
  // The older version writes the same file again after each start: it is set aside once, and said once.
  const notes = [1, 2].map(() => { put(dir, "imaging/later/x.dcm", "LATER"); return inStore(dir, (store) => [bringIn(store, dir)?.note, store.files.list("set-aside/").length], { moveIn: true }); });
  assert.deepEqual(notes.map(([, n]) => n), [1, 1]);
  assert.match(notes[0][0], /left 1 file here/);
  rmSync(path.join(dir, "imaging", "linked"));
});

test("older files beside a records file that holds nothing are taken in and upgraded; one that holds records sets them aside", (t) => {
  const old = { patient: "Sam", nodes: [{ id: "n1", title: "Visit" }], edges: [], sources: { epic: { name: "Epic sandbox", coverage: { Encounter: "2 retrieved · incomplete (403)" } } } };
  // An earlier version opened the file, then failed to move the older files in.
  const empty = place(t, "empty");
  openStore(empty).close();
  writeFileSync(path.join(empty, "personal.json"), JSON.stringify(old));
  const store = opened(t, empty, { moveIn: true });
  assert.deepEqual(bringIn(store, empty)?.records, ["personal.json"]);
  const moved = store.load("personal");
  assert.deepEqual([moved.nodes.length, moved.sources.epic.coverage.Encounter.complete], [1, false], "taken in, and upgraded");
  assert.equal(existsSync(path.join(empty, "personal.json")), false, "and the older file is gone once it is in");

  const full = place(t, "full");
  const kept = openStore(full);
  kept.save("personal", { nodes: [{ id: "mine" }], edges: [], sources: {}, recordRequests: [], answers: {} });
  kept.close();
  writeFileSync(path.join(full, "personal.json"), JSON.stringify(old));
  const other = opened(t, full, { moveIn: true });
  assert.deepEqual(bringIn(other, full).setAside, ["personal.json"]);
  assert.deepEqual(other.load("personal").nodes.map((n) => n.id), ["mine"], "what was there is untouched");
  assert.equal(existsSync(path.join(full, "personal.json")), false, "and the older file is kept only encrypted");
});
