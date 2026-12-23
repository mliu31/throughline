// Runs the app while it is being worked on, and starts it again when the server's code changes (`npm run dev`).
// Node's own --watch is not used. On Windows, when a folder it watches is deleted (an install, a rebase, a removed worktree),
// it spins and takes about 5 MB more memory every second for as long as it runs, even once the folder is back. This holds
// nothing open: it looks at the files' dates twice a second, so a folder can come and go.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { root } from "./root.mjs";

const isCode = (name) => /\.(mjs|js)$/.test(name) && !/\.(test|test-help)\.(mjs|js)$/.test(name);

// Every code file in the folders, with its date and size, as one string. Null while any of it is missing or half written.
export function snapshot(base, folders, files = []) {
  try {
    const found = files.map((file) => path.join(base, file));
    for (const folder of folders) {
      for (const one of fs.readdirSync(path.join(base, folder), { recursive: true, withFileTypes: true })) {
        if (one.isFile() && isCode(one.name)) found.push(path.join(one.parentPath, one.name));
      }
    }
    return found.sort().map((file) => { const { mtimeMs, size } = fs.statSync(file); return file + " " + mtimeMs + " " + size; }).join("\n");
  } catch { return null; }
}

// Whether to start the app again, given what the files looked like when it last started, at the last look and now.
// It waits for two looks alike, so a change still being written, or a folder that is gone for a moment, never starts it.
export function step({ running, last }, now) {
  const restart = now !== null && now === last && now !== running;
  return { restart, running: restart ? now : running, last: now };
}

export function run({ base = root, entry, args = [], folders, files = [], every = 500, stdio = "inherit", say = console.log }) {
  let child = null, state = { running: null, last: null }, timer = null, closed = false, started = false;
  const start = () => {
    const mine = child = spawn(process.execPath, [entry, ...args], { cwd: base, stdio });
    mine.once("exit", (code) => {
      if (child !== mine) return;
      child = null;
      if (!closed) say(code === 0 ? "The app finished. It starts again when its code changes." : "The app stopped. It starts again when its code changes.");
    });
  };
  const stop = () => new Promise((done) => {
    const mine = child;
    child = null;
    if (!mine) return done();
    mine.once("exit", done);
    mine.kill();
  });
  const look = async () => {
    const next = step(state, snapshot(base, folders, files));
    state = next;
    if (next.restart) {
      if (started) say("Starting again after a change.");
      started = true;
      await stop();
      if (!closed) start();
    }
    if (!closed) timer = setTimeout(look, every);
  };
  look();
  return { close: async () => { closed = true; clearTimeout(timer); await stop(); } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = run({ entry: "server/server.mjs", args: ["--dev", ...process.argv.slice(2)], folders: ["server", "shared"], files: ["web/vite.config.mjs"] });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => app.close().then(() => process.exit(0)));
}
