// What the tests of the store, its backups and upgrades, and the programs run beside the app all set up the same way.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openStore } from "./store.mjs";

export const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const storeUrl = pathToFileURL(path.join(root, "server", "adapters", "store.mjs")).href;
// What a test leaves is cleared newest first, so a store is closed before its folder is removed.
const undo = new WeakMap();
export const afterwards = (t, work) => { if (!undo.has(t)) { undo.set(t, []); t.after(() => { for (const one of undo.get(t).reverse()) one(); }); } undo.get(t).push(work); };
export const place = (t, name) => { const dir = mkdtempSync(path.join(tmpdir(), "throughline-" + name + "-")); afterwards(t, () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); return dir; };
export const opened = (t, dir, options) => { const store = openStore(dir, options); afterwards(t, () => store.close()); return store; };
// Opens a store another program has open too, does one thing and closes it.
export const inStore = (dir, work, options) => { const store = openStore(dir, options); try { return work(store); } finally { store.close(); } };
export const workspace = (count, title = "Visit") => ({ nodes: Array.from({ length: count }, (_, i) => ({ id: "n" + i, title: title + " " + i })), edges: [], sources: {}, recordRequests: [], answers: {} });
export const visits = (dir) => inStore(dir, (store) => store.load("personal").nodes.length, { create: false });
// Runs a module that imports the store as `store`, in a program of its own. It is a file, since code given with -e would make
// the store's backup thread read its code as a module too.
export const program = (t, code, args = []) => {
  const at = path.join(place(t, "program"), "program.mjs");
  writeFileSync(at, `import * as store from ${JSON.stringify(storeUrl)};\n` + code);
  return spawn(process.execPath, [at, ...args], { env: process.env, stdio: ["pipe", "pipe", "inherit"] });
};
export const ended = (child) => new Promise((done) => { let out = ""; child.stdout.on("data", (bit) => { out += bit; }); child.on("exit", (code) => done({ code, out })); });
export const put = (dir, name, data) => { mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); writeFileSync(path.join(dir, name), data); };
export const personal = { patient: "Sam", nodes: [{ id: "n1", title: "Visit" }], edges: [], sources: {}, recordRequests: [], answers: {} };
