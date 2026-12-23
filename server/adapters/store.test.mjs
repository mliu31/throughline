// The one encrypted file everything is kept in: what goes in and comes back, the recovery key, large files and read-only openings.
import test from "node:test";
import assert from "node:assert/strict";
import { hkdfSync } from "node:crypto";
import { copyFileSync, existsSync, readdirSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import { bringIn, fileName, keeper, Locked, newKey, openStore, readKey } from "./store.mjs";
import { migrations } from "./migrations.mjs";
import { inStore, opened, personal, place, put } from "./store.test-help.mjs";

const key = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";
// Every store a test opens, here or in an app it starts, uses this key, so nothing is put in this computer's password store.
process.env.RECORDS_KEY = key;
// A store of its own for one test, closed and removed afterward.
async function tempStore(t, name = "store") {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-" + name + "-")), store = openStore(dir);
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  return { dir, store, files: store.files };
}
// Every byte the store leaves on the disk, its journal included.
const onDisk = async (dir) => Buffer.concat(await Promise.all(readdirSync(dir).filter((name) => name.startsWith(fileName)).map((name) => readFile(path.join(dir, name)))));
// The store's own rows, read straight from the file, to see how a file is kept.
const raw = (dir, sql) => {
  const db = new Database(path.join(dir, fileName), { readonly: true });
  try { db.pragma(`key = "raw:${Buffer.from(hkdfSync("sha256", key.replaceAll("-", ""), "throughline", "workspace", 32)).toString("hex")}"`); return db.prepare(sql).get(); }
  finally { db.close(); }
};
const largest = (dir) => Math.max(raw(dir, "select max(length(data)) as n from file").n || 0, raw(dir, "select max(length(data)) as n from piece").n || 0);

test("records are kept whole in one encrypted file, and only what changed is written", async (t) => {
  const { dir, store, files } = await tempStore(t);
  const value = { patient: "Sam Vale", demo: false, nodes: [{ id: "a", kind: "visit", title: "Öster Clinic \u0000 \ud83d\ude00", date: "2024-01-02", raw: { z: 1, a: [null, 1.50, ""] } }, { id: "b" }, { id: "b", twice: true }, { noId: 1 }],
    edges: [{ id: "e", from: "a", to: "b", label: "seen for" }], sources: { z: { name: "Z" }, a: { name: "A" } }, answers: [{ kind: "same", evidence: "a" }], briefs: {}, visitStories: { a: null }, later: undefined };
  assert.equal(store.load("personal"), null);
  store.save("personal", value);
  assert.equal(JSON.stringify(store.load("personal")), JSON.stringify(value), "back exactly as it went in, in the same order");
  assert.equal(store.save("personal", value), 0, "nothing changed, so nothing is written");
  const next = structuredClone(value);
  next.nodes[0].title = "North";
  delete next.sources.z;
  assert.equal(store.save("personal", next), 3, "the record, the source that left, and the one that moved up");
  assert.equal(JSON.stringify(store.load("personal")), JSON.stringify(next));
  assert.equal(store.load("demo"), null, "each workspace is apart");
  const scan = Buffer.from([0, 255, 1, 0, 68, 73]);
  files.write("paper/one", scan);
  files.write("paper/one", scan);
  assert.deepEqual([files.read("paper/one"), files.list("paper/").length, files.has("paper/two")], [scan, 1, false]);
  assert.throws(() => files.read("paper/two"), /not saved/);
  const bytes = await onDisk(dir);
  for (const words of ["SQLite format", "North", "Clinic", "paper/one", "visit", process.env.RECORDS_KEY]) assert.ok(!bytes.includes(words), words + " cannot be read from the file");
  assert.ok(store.check());
  // A save that breaks partway leaves what was there.
  const broken = structuredClone(next);
  broken.nodes[0].title = "Half";
  broken.nodes[1].loop = 1n;
  assert.throws(() => store.save("personal", broken));
  assert.equal(JSON.stringify(store.load("personal")), JSON.stringify(next));
  next.nodes[0].title = "South";
  store.save("personal", next);
  assert.equal(inStore(dir, (other) => other.load("personal")).nodes[0].title, "South", "another program reads what was just saved");
});

test("only the recovery key opens the records", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-key-")), key = newKey();
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  assert.match(key, /^([A-HJ-NP-Z2-9]{4}-){6}[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(readKey(" " + key.toLowerCase().replaceAll("-", " ") + "\n"), key, "typed back in any case and spacing");
  for (const bad of ["", null, key.slice(1), key + "A", key.slice(0, -1) + "0"]) assert.equal(readKey(bad), "");
  let kept = "";
  const keys = { read: () => kept, write: (text) => { kept = text; } };
  assert.equal(openStore(dir, { keys, create: false }), null, "looking does not make one");
  const store = openStore(dir, { keys });
  store.save("personal", { patient: "Sam" });
  assert.equal(store.key, kept);
  store.close();
  const mine = kept;
  // A new computer has the file and not the key.
  kept = "";
  assert.throws(() => openStore(dir, { keys }), Locked);
  assert.throws(() => openStore(dir, { keys, typed: newKey() }), Locked);
  assert.equal(kept, "", "a wrong key is not kept");
  const back = openStore(dir, { keys, typed: mine.toLowerCase() });
  assert.deepEqual([back.load("personal").patient, kept], ["Sam", mine]);
  back.close();
  // A computer that cannot keep a key must not lock anything away with it.
  const other = path.join(dir, "other");
  assert.throws(() => openStore(other, { keys: { read: () => "", write() {} } }), /could not keep the key/);
  assert.ok(!readdirSync(other).includes(fileName));
  if (process.platform === "win32") {
    const windows = keeper(dir, "");
    windows.write(key);
    assert.equal(windows.read(), key);
    assert.ok(!(await readFile(path.join(dir, "throughline.key"), "utf8")).includes(key.slice(0, 4)));
  }
});

test("a file of any size the app takes is kept in pieces, read back whole, moved in and backed up", (t) => {
  const bytes = Buffer.from(Array.from({ length: 95 }, (_, i) => i));
  // Moving in, with pieces of 10 bytes standing in for SQLite's limit of 1,000,000,000.
  const dir = place(t, "pieces");
  put(dir, "personal.json", JSON.stringify(personal));
  put(dir, "big.scan", bytes);
  put(dir, "imaging/2024 MRI/one.dcm", bytes.subarray(0, 30));
  const store = opened(t, dir, { moveIn: true, piece: 10 });
  assert.equal(bringIn(store, dir).files, 2);
  assert.deepEqual(store.files.read("paper/big"), bytes);
  assert.deepEqual(store.files.read("imaging/2024 MRI/one.dcm"), bytes.subarray(0, 30));
  assert.equal(largest(dir), 10, "no value is larger than a piece");
  // Written, written over with less, and removed, with nothing left of the larger one.
  store.files.write("letter/a.pdf", bytes);
  assert.deepEqual([store.files.read("letter/a.pdf"), store.files.list("letter/")[0].size], [bytes, 95]);
  store.files.write("letter/a.pdf", Buffer.from("short"));
  assert.equal(store.files.read("letter/a.pdf").toString(), "short");
  store.files.write("letter/b.pdf", Buffer.alloc(0));
  assert.equal(store.files.read("letter/b.pdf").length, 0);
  store.files.remove("paper/big");
  assert.equal(store.files.has("paper/big"), false);
  assert.equal(raw(dir, "select count(*) as n from piece where name in ('paper/big', 'letter/a.pdf')").n, 0);
  // A backup holds it whole.
  store.files.write("paper/big", bytes);
  const copy = place(t, "pieces-copy");
  copyFileSync(store.backup("manual"), path.join(copy, fileName));
  assert.deepEqual(inStore(copy, (back) => back.files.read("paper/big"), { create: false }), bytes);

  // A file kept whole by the version before reads the same after the upgrade.
  const older = place(t, "pieces-older");
  inStore(older, (kept) => kept.files.write("paper/old", bytes), { steps: migrations.filter((one) => one.version < 6) });
  assert.deepEqual(inStore(older, (kept) => kept.files.read("paper/old"), { piece: 10 }), bytes);
});

test("after a crash, the agent's read-only opening makes no file and says to open throughline", (t) => {
  const dir = place(t, "running"), crashed = place(t, "crashed");
  const app = opened(t, dir);
  app.save("personal", { nodes: [{ id: "n1" }], edges: [], sources: {}, recordRequests: [], answers: {} });
  // What the folder holds when the app stopped dead while it still had saving to finish: the file and its -wal, no -shm.
  for (const name of [fileName, fileName + "-wal"]) copyFileSync(path.join(dir, name), path.join(crashed, name));
  const before = readdirSync(crashed).sort();
  assert.ok(before.includes(fileName + "-wal"));
  assert.throws(() => openStore(crashed, { readonly: true }), /^Error: Throughline stopped before it finished saving\. Open it once, then try again\.$/);
  assert.deepEqual(readdirSync(crashed).sort(), before, "nothing was made beside it");
  // The app itself opens it, and finishes what was saved.
  const back = opened(t, crashed);
  assert.equal(back.load("personal").nodes.length, 1);
});

test("records on a network share open read-only, and leave nothing beside them", (t) => {
  const dir = place(t, "share");
  inStore(dir, (store) => store.save("personal", personal));
  const share = "\\\\localhost\\" + dir[0] + "$" + dir.slice(2);
  if (process.platform !== "win32" || !existsSync(share)) return t.skip("no network share on this computer");
  const before = readdirSync(dir).sort();
  assert.deepEqual(inStore(share, (store) => store.load("personal").nodes, { readonly: true }), personal.nodes);
  assert.deepEqual(readdirSync(dir).sort(), before);
});
