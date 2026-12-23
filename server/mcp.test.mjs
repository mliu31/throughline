// The records tools an agent gets over stdio, started the way an MCP client starts them.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { place, put, personal, root } from "./adapters/store.test-help.mjs";

// Every store a test opens, here or in an app it starts, uses this key, so nothing is put in this computer's password store.
process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

test("stdio MCP performs discovery, history and original document reads", () => {
  const requests = [
    ["initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    }],
    ["tools/list", {}],
    ["tools/call", { name: "get_history", arguments: { id: "dizzy" } }],
    ["tools/call", { name: "read_attachment", arguments: { id: "epic/DocumentReference/assessment" } }],
  ];
  const r = spawnSync(process.execPath, ["mcp.mjs"], {
    input: requests.map(([method, params], id) =>
      JSON.stringify({ jsonrpc: "2.0", id, method, params })
    ).join("\n") + "\n",
    encoding: "utf8",
    env: {
      ...process.env,
      ASTER_PROFILE: "demo",
      ASTER_DATA: path.join(tmpdir(), "aster-test-missing-" + Date.now()),
    },
  });
  assert.equal(r.status, 0, r.stderr);
  const results = r.stdout.trim().split("\n").map((s) => JSON.parse(s).result);
  assert.equal(results[1].tools.length, 7);
  assert.deepEqual(results[1].tools.filter((tool) => !tool.annotations.readOnlyHint).map((tool) => tool.name), ["draft_record_request"]);
  assert.match(results[2].content[0].text, /I took 5 mg/);
  assert.match(results[2].content[0].text, /10 mg prescribed/);
  assert.ok(results[3].content[0].resource.blob);
});

test("the agent's tools ask for throughline to be opened once on a folder not moved in yet", (t) => {
  const dir = place(t, "mcp");
  put(dir, "personal.json", JSON.stringify(personal));
  const ran = spawnSync(process.execPath, ["mcp.mjs"], { cwd: root, encoding: "utf8", env: { ...process.env, ASTER_PROFILE: "personal", ASTER_DATA: dir },
    input: [["initialize", {}], ["tools/call", { name: "list_sources", arguments: {} }]].map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params })).join("\n") + "\n" });
  const answer = JSON.parse(ran.stdout.trim().split("\n")[1]).result;
  assert.deepEqual([answer.isError, answer.content[0].text], [true, "Open throughline once, so it can bring these records in."]);
  assert.deepEqual(readdirSync(dir), ["personal.json"], "and nothing was made");
});
