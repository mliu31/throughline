// Characterization: what the app shows today, pinned, so a refactor that changes it by accident fails here.
// When a change to what the app shows is meant, run UPDATE_GOLDEN=1 npm test, then read the diff of tests/golden before committing.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { enter } from "./enter.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), golden = path.join(root, "tests", "golden");
// One moment, one time zone and one run of ids for every run, so dates, "today" and the order of things never move.
const clock = `import crypto from "node:crypto";import { syncBuiltinESMExports } from "node:module";
const T=Date.parse("2026-12-20T12:00:00Z"),R=Date;globalThis.Date=class extends R{constructor(...a){super(...(a.length?a:[T]))}static now(){return T}};
let n=0;crypto.randomUUID=()=>"00000000-0000-4000-8000-"+String(++n).padStart(12,"0");syncBuiltinESMExports();`;
const freePort = async () => { const probe = net.createServer(); probe.listen(0, "127.0.0.1"); await once(probe, "listening"); const { port } = probe.address(); probe.close(); await once(probe, "close"); return port; };

async function app(t, profile) {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-golden-")), ports = [await freePort(), await freePort(), await freePort()], owner = "http://localhost:" + ports[0];
  const env = { ...process.env, TZ: "UTC", ASTER_DATA: dir, PORT: String(ports[0]), SHARE_PORT: String(ports[1]), VIEWER_PORT: String(ports[2]), SHARE_BASE_URL: "",
    RECORDS_LOOKUP: "off", DIRECTORY_REFRESH: "off", JEFF_COMMAND: "", RECORDS_KEY: "ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-2345", SMART_ENV: "production" };
  if (profile) env.ASTER_PROFILE = profile; else delete env.ASTER_PROFILE;
  const child = spawn(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(clock), "server/server.mjs"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  t.after(async () => { if (child.exitCode === null) { child.kill(); await once(child, "exit"); } await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  await new Promise((ready, failed) => { let said = ""; child.stderr.on("data", (text) => { said += text; }); child.stdout.once("data", ready); child.once("exit", () => failed(Error(said))); });
  const cookie = await enter(dir);
  return async (name, body) => {
    const r = await fetch(owner + "/api/" + name, { method: body ? "POST" : "GET", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    const value = await r.json();
    assert.equal(r.status, 200, name + " " + JSON.stringify(value));
    return value;
  };
}

// Ids the app makes at random, and ports, become stable names in the order they first appear.
function steady(value) {
  const seen = new Map(), name = (kind, raw) => { if (!seen.has(raw)) seen.set(raw, kind + "#" + (1 + [...seen.values()].filter((one) => one.startsWith(kind)).length)); return seen.get(raw); };
  const text = JSON.stringify(value)
    .replace(/found:[A-Za-z0-9_-]{22}/g, (raw) => name("found", raw))
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (raw) => name("id", raw))
    .replace(/"port":\d+/g, '"port":0');
  return JSON.parse(text);
}

async function matches(name, value) {
  const at = path.join(golden, name + ".json"), now = JSON.stringify(steady(value), null, 1) + "\n";
  if (process.env.UPDATE_GOLDEN || !existsSync(at)) { await mkdir(golden, { recursive: true }); await writeFile(at, now); return; }
  assert.equal(now, await readFile(at, "utf8"), name + " changed. If that was meant, run UPDATE_GOLDEN=1 npm test and read the diff.");
}

test("the demo workspace shows what it showed before", async (t) => {
  const send = await app(t);
  await matches("demo-state", await send("state"));
  await matches("demo-events", await send("events"));
});

test("a patient's own entries and tags show what they showed before", async (t) => {
  const send = await app(t, "personal");
  const knee = await send("entries", { kind: "visit", title: "Clinic", date: "2026-01-05", complaint: "My knee hurts" });
  await send("entries", { kind: "visit", title: "Office Visit", date: "2026-02-05", complaint: "I feel tired" });
  await send("entries", { kind: "note", title: "A thought", text: "Slept badly", date: "2026-02-06" });
  await send("visit-tag", { visitId: knee.id, title: "Knee problem", on: true });
  await matches("personal-state", await send("state"));
  await matches("personal-events", await send("events"));
});
