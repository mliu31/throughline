// What npm run restore tells the person who runs it.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileName } from "./adapters/store.mjs";
import { inStore, place, root, visits, workspace } from "./adapters/store.test-help.mjs";

// Every store a test opens, here or in an app it starts, uses this key, so nothing is put in this computer's password store.
process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

test("npm run restore says plainly that a damaged records file was set aside", (t) => {
  const dir = place(t, "damaged-cli");
  const made = inStore(dir, (store) => { store.save("personal", workspace(3)); return store.backup("manual"); });
  const at = path.join(dir, fileName), bytes = readFileSync(at);
  writeFileSync(at, Buffer.concat([Buffer.alloc(100, 0xaa), bytes.subarray(100)]));
  const ran = spawnSync(process.execPath, [path.join(root, "server", "restore.mjs"), path.basename(made)], { env: { ...process.env, ASTER_DATA: dir, PORT: "59123" }, encoding: "utf8" });
  assert.equal(ran.status, 0, ran.stdout);
  assert.match(ran.stdout, /records file was damaged.*set aside/);
  assert.doesNotMatch(ran.stdout, /npm run key/);
  assert.equal(visits(dir), 3);
});
