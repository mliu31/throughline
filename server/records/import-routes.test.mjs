// The routes for importing, asked of the whole app: saving scans that do not belong to this import is refused plainly.

import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { once } from "node:events";
import { enter } from "../../tests/enter.mjs";
import { root } from "../root.mjs";

const freePort = async () => { const probe = net.createServer(); probe.listen(0, "127.0.0.1"); await once(probe, "listening"); const { port } = probe.address(); probe.close(); await once(probe, "close"); return port; };

// A throughline of its own, on free ports and an empty data folder.
async function app(t, { dev = false } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-edges-")), cache = dev ? await mkdtemp(path.join(tmpdir(), "throughline-vite-")) : "";
  const ports = [await freePort(), await freePort(), await freePort()];
  const env = { ...process.env, ASTER_DATA: dir, ASTER_PROFILE: "personal", PORT: String(ports[0]), SHARE_PORT: String(ports[1]), VIEWER_PORT: String(ports[2]),
    SHARE_BASE_URL: "", RECORDS_LOOKUP: "off", DIRECTORY_REFRESH: "off", JEFF_COMMAND: "", RECORDS_KEY: "TEST-TEST-TEST-TEST-TEST-TEST-TEST", SMART_ENV: "production",
    ...(dev ? { VITE_CACHE_DIR: cache } : {}) };
  const child = spawn(process.execPath, ["server/server.mjs", ...(dev ? ["--dev"] : [])], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  child.stderr.on("data", (text) => { err += text; });
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) { child.kill(); await once(child, "exit"); }
    for (const folder of [dir, cache].filter(Boolean)) await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  });
  await new Promise((ready, failed) => {
    child.stdout.on("data", (text) => { out += text; if (out.includes("throughline workspace:") && out.includes("Share reader:")) ready(); });
    child.once("exit", () => failed(Error(err)));
  });
  const owner = "http://localhost:" + ports[0];
  return {
    dir, port: ports[0], owner, said: () => out + err, running: () => child.exitCode === null && !child.signalCode,
    get: (p, headers = {}) => fetch(owner + p, { headers, redirect: "manual" }),
    post: async (name, body, cookie) => {
      const r = await fetch(owner + "/api/" + name, { method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    },
  };
}

test("saving scans that are not this import's answers 400, never 500 with a fault in the log", async (t) => {
  const { dir, post, said } = await app(t), cookie = await enter(dir), id = (await post("imaging-start", {}, cookie)).body.id;
  for (const studies of [[null], [1], ["x"], [{ uid: { a: 1 } }], [{ uid: "1.2.3", report: 5 }]]) {
    assert.equal((await post("imaging-save", { id, studies }, cookie)).status, 400, JSON.stringify(studies));
  }
  assert.equal((await post("imaging-save", { id, studies: [{ uid: "1.2.3" }] }, cookie)).status, 400, "not a scan from this import");
  assert.doesNotMatch(said(), /POST \/api\/imaging-save/);
});
