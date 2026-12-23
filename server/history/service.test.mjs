// When Jeff reads visits and suggests problems, checked on the whole app with a stand-in for Jeff.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { once } from "node:events";
import { enter } from "../../tests/enter.mjs";
import { started, stopped } from "./app.test-help.mjs";


// Stands in for Jeff, and writes down each passage it is asked about. It is sure of one thing: a note about a knee is a knee problem.
async function jeffStandIn(dir) {
  const worker = path.join(dir, "worker.cjs"), log = path.join(dir, "asked.txt");
  await writeFile(log, "");
  await writeFile(worker, `const fs = require("node:fs"); console.log(JSON.stringify({ hello: "jeff", protocol: 2, model: "stand-in", version: "1", prompt: "test" }));
    require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => { const ask = JSON.parse(line);
      fs.appendFileSync(${JSON.stringify(log)}, ask.record.replaceAll("\\n", " ") + "\\n");
      console.log(JSON.stringify({ id: ask.id, chances: ask.problems.map((name) => name === "knee problem" && /knee/i.test(ask.record) ? 0.9 : 0.1) })); });`);
  return { command: '"' + process.execPath + '" "' + worker + '"', async asked(state) {
    for (let i = 0; i < 200 && (await state()).suggesting; i++) await new Promise((r) => setTimeout(r, 25));
    const lines = (await readFile(log, "utf8")).trim();
    await writeFile(log, "");
    return lines ? lines.split("\n").sort() : [];
  } };
}

test("Jeff reads when records come in, whatever the source, and at no other time", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-reads-"));
  const jeffs = await jeffStandIn(dir);
  const ports = await Promise.all([0, 0, 0].map(async () => { const probe = net.createServer(); probe.listen(0, "127.0.0.1"); await once(probe, "listening"); const { port } = probe.address(); probe.close(); await once(probe, "close"); return port; }));
  const owner = "http://localhost:" + ports[0];
  const child = spawn(process.execPath, ["server/server.mjs"], { env: { ...process.env, ASTER_DATA: dir, ASTER_PROFILE: "personal", PORT: String(ports[0]), SHARE_PORT: String(ports[1]), VIEWER_PORT: String(ports[2]),
    SHARE_BASE_URL: "", RECORDS_LOOKUP: "off", DIRECTORY_REFRESH: "off", JEFF_COMMAND: jeffs.command }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(async () => { await stopped(child); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  await started(child);
  const cookie = await enter(dir);
  const send = async (name, body) => { const r = await fetch(owner + "/api/" + name, { method: body ? "POST" : "GET", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: body && JSON.stringify(body) }); assert.equal(r.status, 200, name); return r.json(); };
  const read = () => jeffs.asked(() => send("state"));
  const visit = (title, complaint, date) => send("entries", { kind: "visit", title, date, complaint });
  assert.deepEqual(await read(), [], "opening the app reads nothing");
  const knee = await visit("Clinic", "My knee hurts", "2026-01-05"), other = await visit("Clinic", "I feel tired", "2026-02-05");
  assert.deepEqual(await read(), ["I feel tired", "My knee hurts"]);
  assert.deepEqual((await send("state")).suggestions[knee.id], [{ title: "Knee problem" }]);
  // Taking a tag off is a no to it. It does not come back as a suggestion.
  const { problem } = await send("visit-tag", { visitId: knee.id, title: "Knee problem", on: true });
  await send("visit-tag", { visitId: knee.id, problem, on: false });
  assert.equal((await send("state")).suggestions[knee.id], undefined);
  await send("visit-tag", { visitId: knee.id, problem, on: true });
  assert.deepEqual((await send("state")).notProblems[knee.id], []);
  await send("state");
  await send("visit-tag", { visitId: other.id, title: "Worn out", on: true });
  await send("entries", { kind: "note", title: "A thought", text: "Slept badly", date: "2026-02-06" });
  assert.deepEqual(await read(), [], "opening, tagging, a new problem and a note read nothing");
  await send("visit-tag", { visitId: other.id, title: "Worn out", on: false });
  await visit("Clinic", "Worse at night", "2026-03-05");
  const cough = await visit("Clinic", "A cough", "2026-03-04");
  assert.deepEqual(await read(), ["I feel tired", "Worse at night"], "the new visit and the one with no problem, not the one still waiting for an answer, nor one whose own words name its problem");
  assert.equal((await send("state")).suggestions[cough.id].length, 1, "that one is suggested without Jeff");
  await send("visit-tag", { visitId: other.id, title: "Worn out", on: true });
  await send("entries", { kind: "problem", title: "Achy", text: "Achy", date: "2026-03-06" });
  await visit("Clinic", "Still the same", "2026-04-05");
  assert.deepEqual(await read(), ["Still the same", "Worse at night"], "a visit the patient tagged is left alone");
});
