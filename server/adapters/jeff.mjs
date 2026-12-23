// Runs Jeff, a small model on this computer (jeff-worker.py), on passages from a visit. Nothing it reads leaves the computer.
// What is done with its answers is in history/suggest.mjs.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const keys = new Map();
function keyOf(passage) {
  if (!keys.has(passage)) keys.set(passage, createHash("sha256").update(passage).digest("hex").slice(0, 32));
  return keys.get(passage);
}

// ---------- Running Jeff
// The worker's first line says who it is: { "hello": "jeff", "protocol": 2, "model": ..., "version": ..., "prompt": ... }.
// `prompt` is a fingerprint of the question it asks. The app sends nothing to a worker that does not say all of that.
export const protocol = 2;
const sameModel = (a, b) => !!a && !!b && a.name === b.name && a.version === b.version && a.prompt === b.prompt;
const named = (value) => typeof value === "string" && value.trim().length > 0 && value.length <= 200;
const chanceList = (value, length) => Array.isArray(value) && value.length === length && value.every((one) => typeof one === "number" && one >= 0 && one <= 1);

// Runs Jeff in the background, one passage at a time, and remembers each answer so a passage is never read twice by one model.
// Each workspace keeps its own answers, under the model that gave them (`jeff:<workspace>` in the store), so what the Test Patient
// sends never reaches the personal workspace. Jeff starts only when records come in: `arrived` notes their IDs for one workspace,
// and its `due` offers them once, to choose what to read. `look` queues the visits chosen. The note is kept until all of it is read,
// so closing the app partway only pauses the reading.
//
// A new model, version or question reads everything again: its answers are never mixed with another model's. A workspace keeps
// showing the answers it has until the new model starts reading for it, and they are dropped then.
// A reading that fails, crashes or takes too long is marked failed, never saved as a "no". It is tried again at a later reading,
// at most `tries` times for one model.
//
// The worker's life is one of: idle (no worker), starting (opened, waiting for it to say who it is), ready (waiting for work),
// reading (one passage sent), or stopped with a reason. A stopped Jeff starts again when records next come in.
// The worker sits beside this file. It is named from the folder the command runs in, with forward slashes, because the command
// may run Python somewhere a path of this computer's means nothing, such as inside WSL.
const worker = fileURLToPath(new URL("./jeff-worker.py", import.meta.url));
const workerFrom = (cwd) => path.relative(cwd || process.cwd(), worker).split(path.sep).join("/");
export function reader({ command = "", cwd, store, idle = 120000, patience = {}, tries = 3, restarts = 3 }) {
  const parts = (command.match(/"[^"]+"|\S+/g) || []).map((part) => part.replace(/^"|"$/g, ""));
  const wait = { start: 600000, read: 300000, ...patience };
  const spaces = new Map();
  let life = parts.length ? { state: "idle" } : { state: "stopped", reason: "not set up" };
  let child = null, model = null, current = null, timer, crashes = 0;
  const become = (state, reason) => { life = reason ? { state, reason } : { state }; };

  function space(name) {
    if (!spaces.has(name)) {
      const saved = store.get("jeff:" + name) || {};
      spaces.set(name, { name, model: saved.model || null, answers: saved.answers || {}, failed: saved.failed || {}, due: saved.due || null, given: false, waiting: [], asked: null, check: false, unsaved: 0 });
    }
    return spaces.get(name);
  }
  // Only fingerprints of passages are kept, never their words.
  const keep = (s) => {
    if (!s.unsaved) return;
    s.unsaved = 0;
    store.set("jeff:" + s.name, { model: s.model, answers: s.answers, failed: s.failed, ...(s.due && { due: s.due }) });
  };
  const keepAll = () => spaces.forEach(keep);
  // What is still to read from what was asked: names with no answer, on passages that have not failed too often.
  const queue = (s) => s.asked ? s.asked.passages.flatMap((passage) => {
    const key = keyOf(passage);
    if ((s.failed[key] || 0) >= tries) return [];
    const left = s.asked.names.filter((name) => s.answers[key]?.[name] === undefined);
    return left.length ? [{ key, passage, names: left }] : [];
  }) : [];
  const fail = ({ space: s, key }) => { s.failed[key] = (s.failed[key] || 0) + 1; s.unsaved++; };
  // The model reading now is not the one that gave this workspace's answers. They are dropped, and the visits are chosen again.
  function switchTo(s) {
    // Visits passed over for the old answers' suggestions are offered again, to be chosen with none.
    if (s.due && Object.keys(s.answers).length) s.given = false;
    s.check = false;
    s.model = model;
    s.answers = {};
    s.failed = {};
    s.unsaved++;
    s.waiting = queue(s);
    keep(s);
  }

  function next() {
    if (life.state !== "idle" && life.state !== "ready") return;
    clearTimeout(timer);
    for (const s of spaces.values()) if (!s.waiting.length && !s.check && s.given && s.due) { s.due = null; s.unsaved++; keep(s); }
    const s = [...spaces.values()].find((one) => one.waiting.length || one.check);
    if (!s) {
      keepAll();
      if (life.state === "ready") { timer = setTimeout(close, idle); timer.unref?.(); }
      return;
    }
    if (life.state === "idle") return open();
    if (!sameModel(s.model, model)) { switchTo(s); return next(); }
    if (!s.waiting.length) { s.check = false; return next(); }
    const { key, passage, names } = s.waiting.shift();
    current = { space: s, key, names };
    become("reading");
    child.stdin.write(JSON.stringify({ id: key, record: passage, problems: names }) + "\n");
    timer = setTimeout(() => lost("too slow"), wait.read);
    timer.unref?.();
  }
  function open() {
    become("starting");
    model = null;
    const started = child = spawn(parts[0], [...parts.slice(1), workerFrom(cwd)], { cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let line = "", trouble = "";
    started.stdout.setEncoding("utf8");
    started.stdout.on("data", (text) => {
      const lines = (line + text).split("\n");
      line = lines.pop();
      for (const said of lines) heard(started, said);
    });
    started.stderr.on("data", (text) => { trouble = (trouble + text).slice(-400); });
    started.stdin.on("error", () => {});
    // Only the kind of failure, and only from starting: once it reads, what it prints can quote the records.
    const ended = (kind) => {
      if (child !== started) return;
      child = null;
      if (life.state === "starting") return halt("would not start", kind || trouble.trim().split("\n").at(-1)?.split(":")[0].slice(0, 80));
      lost("crashed");
    };
    started.on("error", (error) => ended(error.code || error.name));
    started.on("exit", () => ended());
    timer = setTimeout(() => halt("no handshake"), wait.start);
    timer.unref?.();
  }
  function heard(started, text) {
    if (child !== started) return;
    let said;
    try { said = JSON.parse(text); } catch { return; }
    if (life.state === "starting") {
      clearTimeout(timer);
      if (said?.hello !== "jeff" || said.protocol !== protocol || ![said.model, said.version, said.prompt].every(named)) return halt("handshake");
      model = { name: said.model, version: said.version, prompt: said.prompt };
      become("ready");
      return next();
    }
    if (life.state !== "reading" || said?.id !== current.key) return;
    clearTimeout(timer);
    const done = current;
    current = null;
    if (chanceList(said.chances, done.names.length)) {
      done.space.answers[done.key] = { ...done.space.answers[done.key], ...Object.fromEntries(done.names.map((name, i) => [name, said.chances[i]])) };
      delete done.space.failed[done.key];
      if (++done.space.unsaved >= 10) keep(done.space);
    } else fail(done);
    become("ready");
    next();
  }
  // It crashed or took too long. The passage it was on is marked failed, and a new worker goes on with the rest, a few times at most.
  function lost(reason) {
    clearTimeout(timer);
    const was = child;
    child = null;
    was?.kill();
    if (current) { fail(current); current = null; }
    if (++crashes > restarts) return halt(reason);
    become("idle");
    next();
  }
  function halt(reason, kind) {
    clearTimeout(timer);
    const was = child;
    child = null;
    was?.stdin.end();
    was?.kill();
    if (current) { fail(current); current = null; }
    for (const s of spaces.values()) { s.waiting = []; s.check = false; }
    keepAll();
    become("stopped", reason);
    console.error("Problem suggestions stopped.", reason + (kind ? " (" + kind + ")" : ""));
  }
  function close() {
    clearTimeout(timer);
    const was = child;
    child = null;
    was?.stdin.end();
    become("idle");
  }

  return {
    // Where the worker is in its life, and who it said it is.
    get status() { return { ...life, ...(model && { model: { ...model } }) }; },
    // New records in one workspace. A Jeff that stopped by itself gets another chance.
    arrived(name, ids) {
      if (!parts.length) return;
      const s = space(name);
      s.due = [...new Set([...s.due || [], ...ids])];
      s.given = false;
      s.unsaved++;
      keep(s);
      crashes = 0;
      if (life.state === "stopped") become("idle");
    },
    workspace(name) {
      const s = space(name);
      return {
        chance: (passage, problem) => s.answers[keyOf(passage)]?.[problem],
        get due() { return life.state !== "stopped" && !s.given && s.due || null; },
        // Replaces what is waiting, so a passage that is no longer in the records is not read.
        look(passages, names, ids = []) {
          if (life.state === "stopped") return;
          s.given = true;
          if (s.due) { s.due = [...new Set([...s.due, ...ids])]; s.unsaved++; keep(s); }
          s.asked = { passages: [...new Set(passages)], names };
          s.waiting = queue(s).filter(({ key }) => !(current?.space === s && current.key === key));
          // With nothing new to read, the worker still starts once to say who it is, so a new model is never missed.
          s.check = s.asked.passages.length > 0 && !sameModel(s.model, model);
          next();
        },
        get left() { return s.waiting.length + (current?.space === s || s.check ? 1 : 0); },
      };
    },
    stop() {
      keepAll();
      clearTimeout(timer);
      const was = child;
      child = null;
      current = null;
      was?.stdin.end();
      become("stopped", "closing");
    },
  };
}
