// Starts a throughline for a test, with the choice of putting its data folder inside the project.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const freePort = async () => { const probe = net.createServer(); probe.listen(0, "127.0.0.1"); await once(probe, "listening"); const { port } = probe.address(); probe.close(); await once(probe, "close"); return port; };

// A throughline of its own, on free ports. `inProject` puts its data folder inside the project, as the default one is.
export async function app(t, { dev = false, inProject = false } = {}) {
  const dir = await mkdtemp(inProject ? path.join(root, ".aster-test-") : path.join(tmpdir(), "throughline-fixes-"));
  const cache = dev ? await mkdtemp(path.join(tmpdir(), "throughline-vite-")) : "";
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
    dir, ports, owner, said: () => err,
    get: (p, headers = {}) => fetch(owner + p, { headers, redirect: "manual" }),
    post: async (name, body, cookie) => {
      const r = await fetch(owner + "/api/" + name, { method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    },
  };
}
