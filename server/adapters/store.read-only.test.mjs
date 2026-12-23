// The read-only opening of the records file that the agent's tools use: it leaves no file beside the records, still reads
// what the open app saved, and never upgrades the file.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { seed } from "../records/model.mjs";
import { migrations } from "./migrations.mjs";
import { openStore } from "./store.mjs";
import { root } from "../root.mjs";

process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";
const today = new Date().toLocaleDateString("en-CA"), day = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
const person = { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St\nSampletown", phone: "555-0100", email: "pat@example.com" };

test("the agent's tools read the records without leaving a file beside them, and still read what the open app saved", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-fixes-mcp-"));
  let open;
  t.after(async () => { open?.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const { SQLITE_USE_URI, ...inherited } = process.env;
  const agent = (calls) => {
    const r = spawnSync(process.execPath, ["mcp.mjs"], { cwd: root, encoding: "utf8", env: { ...inherited, ASTER_PROFILE: "personal", ASTER_DATA: dir },
      input: [["initialize", {}], ...calls.map(([name, args]) => ["tools/call", { name, arguments: args }])].map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params })).join("\n") + "\n" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split("\n").slice(1).map((s) => JSON.parse(s).result).map((result) => result.isError ? result.content[0].text : JSON.parse(result.content[0].text));
  };
  const ls = () => readdirSync(dir).sort();
  const db = seed(true);
  db.recordRequests = [{ id: "one", hospital: "Northside", created: today, person, sent: [{ kind: "request", method: "mail", date: today, to: "" }] }];
  const app = openStore(dir);
  app.save("personal", db);
  app.close();
  assert.deepEqual(ls(), ["throughline.db"]);
  const [listed, sources] = agent([["list_record_requests", {}], ["list_sources", {}]]);
  assert.deepEqual(listed.requests.map((r) => r.hospital), ["Northside"]);
  assert.ok(sources);
  assert.deepEqual(ls(), ["throughline.db"], "no -wal or -shm was made");

  // While the app is open, what it saved and has not yet written into the file itself is read too.
  open = openStore(dir);
  open.save("personal", { ...db, recordRequests: [...db.recordRequests, { ...db.recordRequests[0], id: "two", hospital: "Westside" }] });
  const [now] = agent([["list_record_requests", {}]]);
  assert.deepEqual(now.requests.map((r) => r.hospital), ["Northside", "Westside"]);
});

test("a read-only opening never upgrades the file, and opens one with no journal beside it", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-requests-ro-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const older = migrations.slice(0, 1);
  const first = openStore(dir, { steps: older });
  first.save("personal", seed(true));
  first.close();
  assert.ok(!existsSync(path.join(dir, "throughline.db-wal")), "closed cleanly, with no journal left");
  assert.throws(() => openStore(dir, { readonly: true }), /Open throughline once, so it can bring these records up to date/);
  const still = openStore(dir, { readonly: true, steps: older });
  assert.equal(still.load("personal").patient, seed(true).patient, "still the older layout, and readable");
  still.close();
  assert.equal(openStore(path.join(dir, "nothing-here"), { readonly: true }), null);
  assert.ok(!existsSync(path.join(dir, "nothing-here")));
});
