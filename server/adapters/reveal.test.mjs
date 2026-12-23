// Tests the command that shows the saved records file in the computer's file browser.

import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileName } from "./store.mjs";

test("a record opens where it is saved", async () => {
  const { openCommand, savedAt } = await import("./reveal.mjs");
  assert.equal(savedAt("records"), path.join("records", fileName));
  assert.deepEqual(openCommand("C:\\a b\\c.db", "win32"), ["explorer.exe", ['/select,"C:\\a b\\c.db"']]);
  assert.deepEqual(openCommand("/a b/c.db", "darwin"), ["open", ["-R", "/a b/c.db"]]);
});

// Every byte the store leaves on the disk, its journal included.
