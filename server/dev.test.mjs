import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { run, snapshot, step } from "./dev.mjs";

test("the app starts again only once a change has settled", () => {
  let state = { running: null, last: null };
  const look = (now) => { const next = step(state, now); state = next; return next.restart; };
  assert.equal(look("a"), false, "the first look has nothing to compare with");
  assert.equal(look("a"), true, "two looks alike start it");
  assert.equal(look("a"), false, "nothing changed");
  assert.equal(look("b"), false, "a change may still be being written");
  assert.equal(look("c"), false);
  assert.equal(look("c"), true);
  assert.equal(look(null), false, "a folder that is gone is a change still going on");
  assert.equal(look(null), false);
  assert.equal(look("c"), false, "back as it was");
  assert.equal(look("c"), false);
  assert.equal(look("d"), false);
  assert.equal(look("d"), true);
});

test("a deleted folder is waited out, and the app starts again when the code is back", async () => {
  const base = await mkdtemp(path.join(tmpdir(), "throughline-dev-")), starts = path.join(base, "starts.txt");
  const write = () => {
    fs.mkdirSync(path.join(base, "app", "inner"), { recursive: true });
    fs.writeFileSync(path.join(base, "app", "main.mjs"), 'import fs from "node:fs";\nimport "./inner/part.mjs";\nfs.appendFileSync(' + JSON.stringify(starts) + ', "x");\nsetInterval(() => {}, 60000);\n');
    fs.writeFileSync(path.join(base, "app", "inner", "part.mjs"), "export const part = 1;\n");
  };
  const count = () => fs.existsSync(starts) ? fs.readFileSync(starts, "utf8").length : 0;
  const until = async (n) => { for (let i = 0; i < 200 && count() < n; i++) await new Promise((r) => setTimeout(r, 25)); return count(); };
  const quiet = () => new Promise((r) => setTimeout(r, 250));
  write();
  assert.ok(snapshot(base, ["app"]).includes("part.mjs"));
  const said = [], app = run({ base, entry: "app/main.mjs", folders: ["app"], every: 30, stdio: "ignore", say: (line) => said.push(line) });
  try {
    assert.equal(await until(1), 1, "it starts");
    fs.writeFileSync(path.join(base, "app", "inner", "part.mjs"), "export const part = 2;\n");
    assert.equal(await until(2), 2, "a changed file starts it again");
    fs.writeFileSync(path.join(base, "app", "inner", "part.test.mjs"), "// a test\n");
    await quiet();
    assert.equal(count(), 2, "a test is not the app's code");
    fs.rmSync(path.join(base, "app"), { recursive: true, force: true });
    assert.equal(snapshot(base, ["app"]), null);
    await quiet();
    assert.equal(count(), 2, "nothing starts while the folder is gone");
    write();
    assert.equal(await until(3), 3, "it starts again once the folder is back");
    assert.deepEqual(said, ["Starting again after a change.", "Starting again after a change."]);
  } finally {
    await app.close();
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
