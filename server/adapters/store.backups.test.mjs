// The store's backups: making them, putting one back, and what happens with a damaged file, a crash, a wrong clock or a second program.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { backupFolder, fileName, listBackups, openStore, restoreBackup } from "./store.mjs";
import { migrations } from "./migrations.mjs";
import { afterwards, ended, inStore, personal, place, program, root, visits, workspace } from "./store.test-help.mjs";

// Every store a test opens, here or in an app it starts, uses this key, so nothing is put in this computer's password store.
process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";
// Every copy listed opens with the key and passes its check.
const whole = (t, at) => { const dir = place(t, "copy"); copyFileSync(at, path.join(dir, fileName)); return inStore(dir, (store) => store.check(), { create: false }); };

test("a backup is locked with the same key, and putting one back keeps the records it replaces", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-backup-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  let kept = "";
  const keys = { read: () => kept, write: (text) => { kept = text; } };
  const store = openStore(dir, { keys });
  store.save("personal", { patient: "Sam Vale", nodes: [{ id: "a", title: "First visit" }] });
  store.files.write("paper/one", Buffer.from("scan bytes"));
  // The daily copy is made in a thread of its own, the one before an upgrade right here. Both are locked.
  const daily = await store.backupIfDue(), first = store.backup("before-v2");
  for (const copy of [daily, first]) {
    assert.ok(copy.startsWith(backupFolder(dir)));
    const bytes = await readFile(copy);
    for (const words of ["SQLite format", "Sam Vale", "First visit", "scan bytes"]) assert.ok(!bytes.includes(words), words + " cannot be read from a backup");
  }
  assert.equal(await store.backupIfDue(), null, "a backup made today means no daily one");
  store.save("personal", { patient: "Sam Vale", nodes: [{ id: "a", title: "Changed by mistake" }] });
  // Each kind keeps only its newest few, and never pushes out another kind.
  for (let i = 0; i < 4; i++) store.backup("daily", 2);
  assert.deepEqual(listBackups(dir).map(({ reason }) => reason).sort(), ["before-v2", "daily", "daily"]);
  assert.throws(() => store.backup("../out"), /short plain name/);
  store.close();
  const name = path.basename(first);
  assert.throws(() => restoreBackup(dir, "nothing.db", { keys }), /no backup by that name/);
  // A copy this computer's key does not open is refused, and nothing changes.
  const other = await mkdtemp(path.join(tmpdir(), "throughline-other-"));
  t.after(() => rm(other, { recursive: true, force: true, maxRetries: 5 }));
  let otherKey = "";
  const stranger = openStore(other, { keys: { read: () => otherKey, write: (text) => { otherKey = text; } } });
  const foreign = stranger.backup("daily");
  stranger.close();
  await writeFile(path.join(backupFolder(dir), path.basename(foreign).replace("-daily", "-foreign")), await readFile(foreign));
  assert.throws(() => restoreBackup(dir, path.basename(foreign).replace("-daily", "-foreign"), { keys }), /does not open/);
  restoreBackup(dir, name, { keys });
  const back = openStore(dir, { keys, create: false });
  assert.deepEqual([back.load("personal").nodes[0].title, back.files.read("paper/one").toString()], ["First visit", "scan bytes"]);
  back.close();
  assert.ok(listBackups(dir).some(({ reason }) => reason === "before-restore"), "the records it replaced are kept");
});

test("a damaged records file is set aside whole and the backup is put back", async (t) => {
  const damage = {
    "first page": (bytes) => Buffer.concat([Buffer.alloc(100, 0xaa), bytes.subarray(100)]),
    "middle pages": (bytes) => Buffer.concat([bytes.subarray(0, 8192), Buffer.alloc(8192, 0xaa), bytes.subarray(16384)]),
    "cut short": (bytes) => bytes.subarray(0, bytes.length / 2),
  };
  for (const [how, spoil] of Object.entries(damage)) {
    const dir = place(t, "damaged");
    const made = inStore(dir, (store) => { store.save("personal", workspace(400, "x".repeat(300))); return store.backup("manual"); });
    const at = path.join(dir, fileName), bad = spoil(readFileSync(at));
    writeFileSync(at, bad);
    const chosen = restoreBackup(dir, path.basename(made));
    assert.equal(visits(dir), 400, how);
    assert.ok(chosen.setAside && path.dirname(chosen.setAside) === backupFolder(dir), how);
    assert.deepEqual(readFileSync(chosen.setAside), bad, how + ": the damaged file is kept as it was");
    assert.deepEqual(listBackups(dir).map(({ reason }) => reason), ["manual"], how + ": it is never listed as a backup");
  }
});

test("a backup from a newer throughline is refused before anything changes", (t) => {
  const dir = place(t, "newer"), elsewhere = place(t, "newer-copy");
  inStore(dir, (store) => store.save("personal", workspace(2)));
  const newer = inStore(elsewhere, (store) => { store.save("personal", workspace(9)); return store.backup("manual"); }, { steps: [...migrations, { version: migrations.at(-1).version + 1, up() {} }] });
  mkdirSync(backupFolder(dir), { recursive: true });
  const name = "2026-12-20T00-00-00-000Z-manual.db";
  copyFileSync(newer, path.join(backupFolder(dir), name));
  const before = readFileSync(path.join(dir, fileName));
  assert.throws(() => restoreBackup(dir, name), /newer throughline.*Nothing was changed/);
  assert.deepEqual(readFileSync(path.join(dir, fileName)), before);
  assert.deepEqual(listBackups(dir).map((one) => one.name), [name], "no backup was made either");
  assert.equal(visits(dir), 2);
});

test("a backup a crash cut short is never listed, never counts, and is cleared by the next one", async (t) => {
  const dir = place(t, "crash");
  inStore(dir, (store) => { store.save("personal", workspace(10)); store.files.write("big", Buffer.alloc(6 * 1048576, 7)); });
  // The program stops dead the moment anything appears in the backups folder: the copy has begun, and is not finished. On a
  // busy computer the copy can finish before the program sees it, and then nothing was cut short, so it is tried again.
  let crashed;
  for (let tries = 0; tries < 5; tries++) {
    rmSync(backupFolder(dir), { recursive: true, force: true });
    crashed = await ended(program(t, `
      import { existsSync, readdirSync } from "node:fs";
      const [dir] = process.argv.slice(2), folder = store.backupFolder(dir);
      store.openStore(dir).backupIfDue();
      const look = () => existsSync(folder) && readdirSync(folder).length ? process.kill(process.pid, "SIGKILL") : setImmediate(look);
      look();`, [dir]));
    if (readdirSync(backupFolder(dir)).every((name) => name.endsWith(".partial"))) break;
  }
  assert.notEqual(crashed.code, 0, "the program was stopped");
  assert.ok(readdirSync(backupFolder(dir)).length, "a copy had begun");
  assert.ok(readdirSync(backupFolder(dir)).every((name) => name.endsWith(".partial")), "the copy was cut short");
  for (const one of listBackups(dir)) assert.ok(whole(t, one.at), "a listed copy is whole");
  const store = openStore(dir);
  afterwards(t, () => store.close());
  const made = await store.backupIfDue();
  assert.ok(made && existsSync(made), "the cut-short copy does not count as today's");
  assert.deepEqual(readdirSync(backupFolder(dir)), [path.basename(made)], "and the next backup clears it away");
  assert.ok(whole(t, made));
});

test("backups dated ahead of a wrong clock never push out the one just made", async (t) => {
  const dir = place(t, "clock"), store = openStore(dir);
  afterwards(t, () => store.close());
  store.save("personal", workspace(1));
  const first = store.backup("daily", 3);
  for (const day of ["2027-06-01", "2027-06-02", "2027-06-03"]) copyFileSync(first, path.join(backupFolder(dir), day + "T00-00-00-000Z-daily.db"));
  rmSync(first);
  const due = await store.backupIfDue();
  assert.ok(due && existsSync(due), "a copy dated ahead does not count as today's");
  const made = store.backup("daily", 3);
  assert.ok(existsSync(made), "the copy just made is kept");
  assert.deepEqual(listBackups(dir).filter(({ reason }) => reason === "daily").length, 3);
  assert.ok(listBackups(dir).some((one) => one.at === due), "and so is the one before it");
});

test("putting a backup back while another program has the records open fails plainly and leaves nothing behind", { skip: process.platform !== "win32" && "only Windows refuses to replace an open file" }, async (t) => {
  const dir = place(t, "held");
  const made = inStore(dir, (store) => { store.save("personal", workspace(2)); return store.backup("manual"); });
  const holder = program(t, `
    const opened = store.openStore(process.argv[2]);
    opened.save("personal", { nodes: [1, 2, 3, 4, 5].map((n) => ({ id: "n" + n })), edges: [], sources: {}, recordRequests: [], answers: {} });
    console.log("holding");
    process.stdin.on("data", () => { opened.close(); process.exit(0); });`, [dir]);
  const done = ended(holder);
  afterwards(t, () => holder.kill());
  await new Promise((ready) => holder.stdout.once("data", ready));
  assert.throws(() => restoreBackup(dir, path.basename(made)), (error) => /Another program has your records open/.test(error.message) && !error.message.includes(dir));
  assert.ok(!readdirSync(dir).some((name) => name.endsWith(".restoring")), "no stray copy");
  holder.stdin.write("quit\n");
  await done;
  assert.equal(visits(dir), 5, "the records are as the other program left them");
});

test("a missing records file with backups stops the app with the way back, and restore puts it back", (t) => {
  const dir = place(t, "lost");
  inStore(dir, (store) => { store.save("personal", personal); store.backup("daily"); });
  const newest = inStore(dir, (store) => path.basename(store.backup("daily")));
  for (const extra of ["", "-wal", "-shm"]) rmSync(path.join(dir, fileName + extra), { force: true });
  const said = "Your records file is missing. Your backups are untouched. To put back the newest one, close throughline and run: npm run restore " + newest;
  assert.throws(() => openStore(dir, { moveIn: true }), (error) => error.message === said);
  assert.throws(() => openStore(dir, { readonly: true }), (error) => error.message === said);
  assert.equal(existsSync(path.join(dir, fileName)), false, "no empty file was started");
  assert.equal(listBackups(dir).length, 2);
  const ran = spawnSync(process.execPath, [path.join(root, "server", "restore.mjs"), newest], { env: { ...process.env, ASTER_DATA: dir, PORT: "59124" }, encoding: "utf8" });
  assert.equal(ran.status, 0, ran.stdout);
  assert.match(ran.stdout, /^Your records are back as they were at .*\.\n$/);
  assert.deepEqual(inStore(dir, (store) => store.load("personal").nodes, { create: false }), personal.nodes);
});

test("a backup a crash cut short is cleared with the journal SQLite left beside it", (t) => {
  const dir = place(t, "journal");
  mkdirSync(backupFolder(dir), { recursive: true });
  const left = ["2026-12-01T00-00-00-000Z-daily.db.2147483646.partial", "2026-12-01T00-00-00-000Z-daily.db.2147483646.partial-journal"];
  for (const name of left) writeFileSync(path.join(backupFolder(dir), name), "x");
  const made = inStore(dir, (store) => store.backup("manual"));
  assert.deepEqual(readdirSync(backupFolder(dir)), [path.basename(made)]);
});

test("putting a backup back needs no records file to replace", (t) => {
  const dir = place(t, "restore-missing");
  const made = inStore(dir, (store) => { store.save("personal", personal); return path.basename(store.backup("manual")); });
  rmSync(path.join(dir, fileName));
  const back = restoreBackup(dir, made);
  assert.equal(back.missing, true);
  assert.deepEqual(inStore(dir, (store) => store.load("personal").nodes, { create: false }), personal.nodes);
  assert.deepEqual(listBackups(dir).map((one) => one.name), [made], "no backup of nothing was made");
});
