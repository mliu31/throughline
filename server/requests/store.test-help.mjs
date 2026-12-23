// A records store for one test, in a folder of its own that is removed afterward, and the names of the files kept in it.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { openStore } from "../adapters/store.mjs";

// A store of its own for one test, closed and removed afterward.
async function tempStore(t, name = "store") {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-" + name + "-")), store = openStore(dir);
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  return { dir, store, files: store.files };
}
const fileNames = (files) => files.list("").map(({ name }) => name);
// Opens a store another program has open too, does one thing and closes it.
const inStore = (dir, work, options) => { const store = openStore(dir, options); try { return work(store); } finally { store.close(); } };

export { fileNames, inStore, tempStore };
