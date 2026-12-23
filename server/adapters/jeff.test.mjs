// Jeff's reader: who the worker says it is, what happens when it fails, which model each answer came from, and which workspace it belongs to.
// The worker is jeff-stand-in.test-help.mjs, which speaks the same lines as jeff-worker.py and misbehaves on request.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { reader } from "./jeff.mjs";
import { keeper, openStore } from "./store.mjs";
import { migrations } from "./migrations.mjs";

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const standIn = path.join(root, "server", "adapters", "jeff-stand-in.test-help.mjs"), key = "ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-2345";
const quoted = (value) => '"' + value + '"';
const names = ["knee problem", "headaches"];
const fingerprint = (passage) => createHash("sha256").update(passage).digest("hex").slice(0, 32);

// A store, a folder for the worker to run in, a log of what it was asked, and a reader to make with any flags.
async function setUp(t, name) {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-jeff-" + name + "-")), log = path.join(dir, "asked.txt");
  await writeFile(log, "");
  const open = () => openStore(path.join(dir, "data"), { keys: keeper(dir, key) });
  let store = open();
  const made = [];
  t.after(async () => { for (const one of made) one.stop(); store.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const jeff = (flags = [], options = {}) => {
    const command = [quoted(process.execPath), quoted(standIn), "--log", quoted(log), ...flags].join(" ");
    const one = reader({ command, cwd: dir, store, idle: 200, ...options });
    made.push(one);
    return one;
  };
  const asked = async () => {
    const lines = (await readFile(log, "utf8")).trim();
    await writeFile(log, "");
    return lines ? lines.split("\n").sort() : [];
  };
  const reopen = () => { store.close(); store = open(); return store; };
  return { dir, jeff, asked, saved: (space = "personal") => store.get("jeff:" + space), reopen, get store() { return store; } };
}
// Until nothing is left to read and the worker is not in the middle of starting or reading.
async function settled(jeff, space = "personal") {
  for (let i = 0; i < 400 && (jeff.workspace(space).left || ["starting", "reading"].includes(jeff.status.state)); i++) await new Promise((r) => setTimeout(r, 25));
  assert.equal(jeff.workspace(space).left, 0, "everything was read");
}
// Records arrive in one workspace, and the app chooses what to read.
function round(jeff, passages, space = "personal", ids = ["record"]) {
  jeff.arrived(space, ids);
  const mine = jeff.workspace(space);
  assert.ok(ids.every((id) => mine.due?.includes(id)), "what came in is due");
  mine.look(passages, names);
  return mine;
}

test("the worker says who it is before any work is sent, and one that does not is sent nothing", async (t) => {
  t.mock.method(console, "error", () => {});
  const { jeff, asked, saved } = await setUp(t, "hello");
  for (const [made, reason] of [
    [jeff(["--protocol", "1"]), "handshake"],
    [jeff(["--version", quoted(" ")]), "handshake"],
    [jeff(["--silent"], { patience: { start: 300 } }), "no handshake"],
    [reader({ command: "no-such-program-here", cwd: root, store: { get() {}, set() {} } }), "would not start"],
  ]) {
    const mine = round(made, ["my knee hurts"]);
    await settled(made);
    assert.deepEqual(made.status, { state: "stopped", reason }, reason);
    assert.equal(mine.chance("my knee hurts", "knee problem"), undefined);
    assert.equal(mine.due, null, "a stopped Jeff offers nothing to read");
    made.arrived("personal", ["more"]);
    assert.equal(made.status.state, "idle", "new records give it another chance");
    made.stop();
  }
  assert.deepEqual(await asked(), [], "no passage went to a worker that did not say who it is");
  assert.deepEqual(saved().answers, {});
  assert.deepEqual(saved().due, ["record", "more"], "what is due is kept for next time");

  const none = reader({ command: "", cwd: root, store: { get() {}, set() { throw Error("nothing is saved without Jeff"); } } });
  none.arrived("personal", ["record"]);
  assert.deepEqual([none.status, none.workspace("personal").due], [{ state: "stopped", reason: "not set up" }, null]);

  const good = jeff(["--model", "jeff-test", "--version", "7", "--prompt", "abc"]);
  assert.deepEqual(good.status, { state: "idle" }, "nothing starts until records come in");
  round(good, ["my knee hurts"]);
  await settled(good);
  assert.deepEqual(good.status, { state: "ready", model: { name: "jeff-test", version: "7", prompt: "abc" } });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(good.status.state, "idle", "it closes when there is nothing left to read");
  assert.deepEqual(saved().model, { name: "jeff-test", version: "7", prompt: "abc" });
});

test("a crash mid-reading marks that passage failed, and a new worker reads the rest", async (t) => {
  t.mock.method(console, "error", () => {});
  const { jeff, asked, saved } = await setUp(t, "crash");
  const crashy = jeff(["--crash", "boom"]), mine = round(crashy, ["my knee hurts", "boom goes the knee", "tired all day"]);
  await settled(crashy);
  assert.notEqual(crashy.status.state, "stopped");
  assert.deepEqual(await asked(), ["boom goes the knee", "my knee hurts", "tired all day"]);
  assert.equal(mine.chance("my knee hurts", "knee problem"), 0.9);
  assert.equal(mine.chance("tired all day", "headaches"), 0.1);
  assert.equal(mine.chance("boom goes the knee", "knee problem"), undefined, "a crash is not a no");
  assert.deepEqual(saved().failed, { [fingerprint("boom goes the knee")]: 1 });
  assert.equal(saved().answers[fingerprint("boom goes the knee")], undefined);
  crashy.stop();

  // A worker that dies on every passage is given a few chances, then stops for good until records next come in.
  const doomed = jeff(["--crash", "boom"], { restarts: 2 }), lost = round(doomed, ["boom 1", "boom 2", "boom 3", "boom 4", "boom 5"], "test");
  await settled(doomed, "test");
  assert.deepEqual([doomed.status.state, doomed.status.reason], ["stopped", "crashed"]);
  assert.equal((await asked()).length, 3, "three tries, then no more");
  assert.equal(Object.keys(saved("test").failed).length, 3);
  assert.deepEqual(saved("test").due, ["record"], "the round is not over, so it is still due");
  assert.equal(lost.chance("boom 4", "knee problem"), undefined);
});

test("an error or a wrong answer is recorded as failed, never as a no", async (t) => {
  const { jeff, saved } = await setUp(t, "errors");
  const made = jeff(["--fail", "bad", "--wrong", "odd"]), mine = round(made, ["bad knee", "odd knee", "my knee"]);
  await settled(made);
  assert.deepEqual([mine.chance("bad knee", "knee problem"), mine.chance("odd knee", "knee problem"), mine.chance("my knee", "knee problem")], [undefined, undefined, 0.9]);
  assert.deepEqual(saved().failed, { [fingerprint("bad knee")]: 1, [fingerprint("odd knee")]: 1 });
  assert.deepEqual(Object.keys(saved().answers), [fingerprint("my knee")]);
  assert.doesNotMatch(JSON.stringify(saved()), /(bad|odd|my) knee|could not/, "no words from a record or from the worker are kept");
  assert.equal(saved().due, undefined, "the round is over");
});

test("a reading that takes too long is marked failed, and read again with the next records", async (t) => {
  t.mock.method(console, "error", () => {});
  const { dir, jeff, asked, saved } = await setUp(t, "slow");
  const made = jeff(["--hang", "slow", "--once", quoted(path.join(dir, "hung"))], { patience: { read: 300 } });
  const mine = round(made, ["slow knee", "my knee"]);
  await settled(made);
  assert.notEqual(made.status.state, "stopped");
  assert.equal(mine.chance("slow knee", "knee problem"), undefined, "a timeout is not a no");
  assert.equal(mine.chance("my knee", "knee problem"), 0.9);
  assert.deepEqual(saved().failed, { [fingerprint("slow knee")]: 1 });
  assert.deepEqual(await asked(), ["my knee", "slow knee"]);
  assert.equal(mine.due, null, "it is not read again until records come in");

  round(made, ["slow knee", "my knee"]);
  await settled(made);
  assert.deepEqual(await asked(), ["slow knee"], "only the one that failed");
  assert.equal(mine.chance("slow knee", "knee problem"), 0.9);
  assert.deepEqual(saved().failed, {});

  // One that always fails is given up on after a few tries with one model.
  const stubborn = jeff(["--fail", "bad"], { tries: 2 });
  for (const tries of [1, 2, 2]) {
    round(stubborn, ["bad knee"]);
    await settled(stubborn);
    assert.equal(saved().failed[fingerprint("bad knee")], tries);
  }
  assert.deepEqual(await asked(), ["bad knee", "bad knee"]);
});

test("a new model, version or question reads everything again and never reuses old answers", async (t) => {
  const { jeff, asked, saved, reopen } = await setUp(t, "versions");
  const passages = ["my knee hurts", "tired all day"];
  const first = jeff(["--version", "1", "--sure", "0.9"]);
  assert.equal(first.workspace("personal").due, null, "nothing is read until records come in");
  round(first, passages);
  await settled(first);
  assert.deepEqual(await asked(), passages);
  first.stop();

  // The app starts again with the same model: its answers are kept, and it reads nothing twice.
  reopen();
  const again = jeff(["--version", "1", "--sure", "0.5"]);
  round(again, passages);
  await settled(again);
  assert.deepEqual(await asked(), []);
  assert.equal(again.workspace("personal").chance("my knee hurts", "knee problem"), 0.9);
  again.stop();

  // Version 2 is installed. Until it reads here, the answers shown are the ones there are, and nothing has started.
  reopen();
  const second = jeff(["--version", "2", "--sure", "0.8"]), mine = second.workspace("personal");
  assert.equal(mine.chance("my knee hurts", "knee problem"), 0.9);
  assert.deepEqual(second.status, { state: "idle" });
  round(second, passages);
  await settled(second);
  assert.deepEqual(await asked(), passages, "it read everything again, though nothing new came in");
  assert.equal(mine.chance("my knee hurts", "knee problem"), 0.8);
  assert.deepEqual(saved().model, { name: "stand-in", version: "2", prompt: "p1" });
  second.stop();

  // The same model asking a different question is a different Jeff too.
  const third = jeff(["--version", "2", "--prompt", "p2", "--sure", "0.7"]);
  round(third, passages.slice(0, 1));
  await settled(third);
  assert.deepEqual(await asked(), ["my knee hurts"]);
  assert.equal(third.workspace("personal").chance("my knee hurts", "knee problem"), 0.7);
  assert.equal(third.workspace("personal").chance("tired all day", "headaches"), undefined, "the old model's answers are gone");
});

test("what is due, and every answer, belongs to one workspace", async (t) => {
  const { jeff, asked, saved } = await setUp(t, "workspaces");
  const made = jeff(), personal = made.workspace("personal"), practice = made.workspace("test");
  made.arrived("test", ["test-record"]);
  assert.deepEqual([practice.due, personal.due], [["test-record"], null], "records in the Test Patient's workspace are due there only");
  practice.look(["the test patient's knee"], names, ["test-visit"]);
  await settled(made, "test");
  assert.deepEqual(await asked(), ["the test patient's knee"]);
  assert.equal(practice.chance("the test patient's knee", "knee problem"), 0.9);
  assert.equal(personal.chance("the test patient's knee", "knee problem"), undefined);
  assert.equal(saved("personal"), undefined, "nothing was written to the personal workspace");
  assert.equal(saved("test").due, undefined);

  // Both at once: each keeps its own list, and neither one's choice replaces the other's.
  made.arrived("personal", ["mine"]);
  made.arrived("test", ["theirs"]);
  personal.look(["my knee", "my head"], names, ["v1"]);
  practice.look(["their knee"], names, ["v2"]);
  assert.ok(personal.left > 0 && practice.left > 0);
  await settled(made, "personal");
  await settled(made, "test");
  assert.deepEqual(await asked(), ["my head", "my knee", "their knee"]);
  assert.deepEqual(Object.keys(saved("personal").answers).sort(), [fingerprint("my head"), fingerprint("my knee")].sort());
  assert.deepEqual(Object.keys(saved("test").answers).sort(), [fingerprint("the test patient's knee"), fingerprint("their knee")].sort());
});

test("Jeff's old answers move to the personal workspace, marked as from an unknown model", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-jeff-migrate-")), keys = keeper(dir, key), closing = [];
  t.after(async () => { for (const close of closing) close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const old = openStore(dir, { keys, steps: migrations.filter(({ version }) => version < 4) });
  old.set("jeff", { due: ["r1"], [fingerprint("my knee")]: { "knee problem": 0.9, headaches: 0 } });
  old.close();
  const store = openStore(dir, { keys });
  closing.push(() => store.close());
  assert.equal(store.get("jeff"), undefined);
  assert.deepEqual(store.get("jeff:personal"), { model: null, answers: { [fingerprint("my knee")]: { "knee problem": 0.9, headaches: 0 } }, failed: {}, due: ["r1"] });
  assert.equal(store.get("jeff:test"), undefined);
  assert.ok(existsSync(path.join(dir, "backups")), "the file was backed up first");

  // They are shown as they are until a Jeff that says who it is reads there. That one reads them all again.
  const log = path.join(dir, "asked.txt");
  await writeFile(log, "");
  const made = reader({ command: [quoted(process.execPath), quoted(standIn), "--log", quoted(log), "--sure", "0.6"].join(" "), cwd: dir, store, idle: 200 });
  closing.unshift(() => made.stop());
  const mine = made.workspace("personal");
  assert.equal(mine.chance("my knee", "knee problem"), 0.9);
  assert.deepEqual(mine.due, ["r1"], "an unfinished round carries on");
  mine.look(["my knee"], names);
  await settled(made);
  assert.equal((await readFile(log, "utf8")).trim(), "my knee");
  assert.equal(mine.chance("my knee", "knee problem"), 0.6);
});
