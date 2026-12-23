// Only the person who started throughline opens it: the address it printed, traded once for a session that ends.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { gate, idle, launchFile, longest } from "./auth.mjs";
import { enter } from "../../tests/enter.mjs";
import { app as appInProject } from "./app-in-project.test-help.mjs";
import { app as appWithOutput } from "./app-with-output.test-help.mjs";

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const freePort = async () => { const probe = net.createServer(); probe.listen(0, "127.0.0.1"); await once(probe, "listening"); const { port } = probe.address(); probe.close(); await once(probe, "close"); return port; };
const cookieFrom = (r) => r.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");

// A throughline of its own, on free ports and an empty data folder. `start()` starts it again on the same folder.
async function app(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-auth-")), ports = [await freePort(), await freePort(), await freePort()];
  const env = { ...process.env, ASTER_DATA: dir, ASTER_PROFILE: "personal", PORT: String(ports[0]), SHARE_PORT: String(ports[1]), VIEWER_PORT: String(ports[2]),
    SHARE_BASE_URL: "", RECORDS_LOOKUP: "off", DIRECTORY_REFRESH: "off", JEFF_COMMAND: "", RECORDS_KEY: "ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-2345", SMART_ENV: "production" };
  let child, out = "", err = "";
  const stop = async () => { if (child.exitCode === null && !child.signalCode) { child.kill(); await once(child, "exit"); } };
  async function start() {
    child = spawn(process.execPath, ["server/server.mjs"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (text) => { out += text; });
    child.stderr.on("data", (text) => { err += text; });
    await new Promise((ready, failed) => { child.stdout.once("data", ready); child.once("exit", () => failed(Error(err))); });
  }
  t.after(async () => { await stop(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  await start();
  const owner = "http://localhost:" + ports[0];
  return {
    owner, start, stop, said: () => ({ out, err }),
    launch: () => readFile(launchFile(dir), "utf8"),
    get: (p, headers = {}) => fetch(owner + p, { headers, redirect: "manual" }),
    post: (p, body, headers) => fetch(owner + "/api/" + p, { method: "POST", headers: { origin: owner, "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }),
  };
}

test("without a session, a page says where to open throughline and nothing is read or changed", async (t) => {
  const { get, post, owner } = await app(t);
  for (const p of ["/", "/timeline", "/records"]) {
    const page = await get(p);
    assert.equal(page.status, 403, p);
    assert.equal(page.headers.getSetCookie().length, 0, p + " hands out no session");
    const words = await page.text();
    assert.match(words, /Open the Newest Link/);
    assert.doesNotMatch(words, /<form|<input|password/i);
  }
  assert.equal((await get("/api/state")).status, 401);
  assert.equal((await post("entries", { kind: "note", title: "x", text: "x", date: "2026-01-01" })).status, 401);
  assert.equal((await get("/api/state", { cookie: "aster-" + new URL(owner).port + "=made-up" })).status, 401);
  assert.equal((await get("/mark.svg")).status, 200, "the page's own picture needs no session");
});

test("a wrong secret opens nothing and still leaves the address at once", async (t) => {
  const { get, launch } = await app(t), before = await launch();
  for (const wrong of ["wrong", "", new URL(before).searchParams.get("open").slice(1), new URL(before).searchParams.get("open") + "x"]) {
    const r = await get("/?open=" + encodeURIComponent(wrong));
    assert.equal(r.status, 303, wrong);
    assert.equal(r.headers.get("location"), "/");
    assert.equal(r.headers.getSetCookie().length, 0, wrong);
  }
  assert.equal(await launch(), before, "a wrong guess does not use up the real one");
});

test("the printed address is traded once for a session, then the next one is printed in its place", async (t) => {
  const { get, launch, said, owner } = await app(t), first = await launch(), secret = new URL(first).searchParams.get("open");
  assert.equal(new URL(first).origin, owner);
  assert.match(said().out, new RegExp("^throughline workspace: " + first.replace(/[.?/]/g, "\\$&") + "$", "m"));
  const traded = await fetch(first.replace("/?", "/timeline?"), { redirect: "manual" });
  assert.equal(traded.status, 303);
  assert.equal(traded.headers.get("location"), "/timeline", "the secret leaves the address");
  assert.match(traded.headers.get("set-cookie"), new RegExp("^aster-" + new URL(owner).port + "=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Lax; Path=/$"), "named for its port, so another local site's cookie never replaces it");
  const cookie = cookieFrom(traded);
  assert.notEqual((await get("/timeline", { cookie })).status, 403, "the page opens (or asks for npm run build, where it has not been built)");
  assert.equal((await get("/api/state", { cookie })).status, 200);

  const again = await fetch(first, { redirect: "manual" });
  assert.equal(again.status, 303);
  assert.equal(again.headers.getSetCookie().length, 0, "the same address does not open it twice");
  const next = await launch();
  assert.notEqual(next, first);
  assert.ok(said().out.trim().endsWith("throughline workspace: " + next), "the newest way in is the last line printed");
  assert.ok(cookieFrom(await fetch(next, { redirect: "manual" })), "the next address works");
  // The secret is printed on its own launch line and nowhere else.
  for (const line of said().out.split("\n").filter((line) => line.includes("open="))) assert.match(line, /^throughline workspace: http:\/\/localhost:\d+\/\?open=[A-Za-z0-9_-]{43}\r?$/);
  assert.ok(!said().err.includes(secret));
});

test("another site cannot trade the secret or use the session", async (t) => {
  const { get, post, launch, owner } = await app(t), first = await launch();
  for (const site of ["cross-site", "same-site"]) {
    const r = await fetch(first, { redirect: "manual", headers: { "sec-fetch-site": site } });
    assert.equal(r.status, 303, site);
    assert.equal(r.headers.getSetCookie().length, 0, site);
    assert.equal((await get("/", { "sec-fetch-site": site })).status, 403, site);
  }
  assert.equal(await launch(), first, "a refused trade leaves the secret for its person");
  const cookie = cookieFrom(await fetch(first, { redirect: "manual", headers: { "sec-fetch-site": "none" } }));
  assert.ok(cookie);
  const note = { kind: "note", title: "A thought", text: "Slept badly", date: "2026-02-06" };
  assert.equal((await post("entries", note, { cookie, origin: "http://evil.example" })).status, 403);
  assert.equal((await post("entries", note, { cookie, origin: "http://localhost:1" })).status, 403, "another program on this computer is another site");
  assert.equal((await post("entries", note, { cookie, origin: owner })).status, 200);
});

test("a session outlives a restart, and the secret from before it does not", async (t) => {
  const { get, launch, start, stop } = await app(t), before = await launch();
  const cookie = cookieFrom(await fetch(before, { redirect: "manual" })), unused = await launch();
  await stop();
  await start();
  assert.equal((await get("/api/state", { cookie })).status, 200);
  assert.equal((await fetch(unused, { redirect: "manual" })).headers.getSetCookie().length, 0);
  assert.notEqual(await launch(), unused);
});

// A store and a clock of the test's own, so a week passes at once.
function clocked(saved = {}) {
  let at = Date.parse("2026-12-20T12:00:00Z");
  const kept = { sessions: saved }, said = [], dir = path.join(tmpdir(), "throughline-auth-unit-" + process.pid + "-" + Math.random().toString(36).slice(2));
  const store = { get: (name) => structuredClone(kept[name]), set: (name, value) => { kept[name] = structuredClone(value); } };
  const auth = gate({ store, dir, address: "http://localhost:1", profile: "personal", now: () => at, say: (line) => said.push(line) });
  return { auth, kept, dir, said, pass: (ms) => { at += ms; } };
}
const asked = (cookie) => ({ headers: cookie ? { cookie } : {} });

test("a session ends a day after it was last used, and a week after it began, and is then forgotten", async (t) => {
  const start = Date.parse("2026-12-01T00:00:00Z"), saved = { old: { profile: "personal" }, ended: { profile: "personal", created: start, seen: start } };
  const { auth, kept, dir, said, pass } = clocked(saved);
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.deepEqual(kept.sessions, {}, "sessions from before they could end, and ended ones, are forgotten at start");
  await mkdir(dir, { recursive: true });
  auth.announce();
  const take = () => {
    const secret = new URL(said.at(-1).split(" ").at(-1)).searchParams.get("open");
    return auth.open(asked(), new URL("http://localhost:1/?open=" + secret))["Set-Cookie"].split(";")[0];
  };
  const cookie = take();
  assert.ok(auth.find(asked(cookie)).session);
  assert.equal(Object.keys(kept.sessions).length, 1);
  assert.ok(!JSON.stringify(kept.sessions).includes(cookie.slice(cookie.indexOf("=") + 1)), "the store keeps a digest, never the cookie");

  // Used every 20 hours, it lasts the week and no longer.
  let used = 0;
  for (; used + 20 * 3600e3 < longest; used += 20 * 3600e3) {
    pass(20 * 3600e3);
    assert.ok(auth.find(asked(cookie)).session, "still open after " + (used + 20 * 3600e3) / 3600e3 + " hours");
  }
  pass(longest - used);
  assert.deepEqual(auth.find(asked(cookie)), {});
  assert.deepEqual(kept.sessions, {}, "an ended session is forgotten");

  // Left alone for a day, it ends.
  const other = take();
  pass(idle - 1000);
  assert.ok(auth.find(asked(other)).session);
  pass(idle);
  assert.deepEqual(auth.find(asked(other)), {});

  // One nobody comes back to is forgotten by the hourly check.
  take();
  pass(idle);
  const fresh = take();
  assert.equal(Object.keys(kept.sessions).length, 2);
  auth.prune();
  assert.equal(Object.keys(kept.sessions).length, 1);
  assert.ok(auth.find(asked(fresh)).session);
});

// The next test starts the app with a starter of its own, so it sits in a block where `app` means that one.
{
const app = appInProject;

test("a stranger's aster cookie, set by another site on this computer, does not shut the person out", async (t) => {
  const { dir, get } = await app(t), real = await enter(dir), name = real.split("=")[0];
  // A browser keeps one cookie for each name and path, whatever the port, so another local site's "aster" replaced the real
  // one. This jar keeps cookies the same way.
  const jar = new Map(real.split("; ").map((pair) => pair.split("=")));
  jar.set("aster", "strangerjunk");
  assert.equal((await get("/api/state", { cookie: [...jar].map((pair) => pair.join("=")).join("; ") })).status, 200);
  // One sent beside the real one under this app's own name, from another path, is passed over.
  for (const cookie of [name + "=junk; " + real, real + "; " + name + "=junk", name + "=junk;" + real, "other=1; " + name + "=; " + name + "=junk; " + real]) {
    assert.equal((await get("/api/state", { cookie })).status, 200, cookie.replace(real, "<real>"));
  }
  assert.equal((await get("/api/state", { cookie: name + "=junk; " + name + "=also-junk" })).status, 401);
});

}

// And this one needs the other.
{
const app = appWithOutput;

test("a second throughline on another port, or any local site, never replaces this one's session cookie", async (t) => {
  // A browser keeps one cookie for each name and path, whatever the port. This jar keeps them the same way.
  const jar = new Map(), keep = (r) => { for (const line of r.headers.getSetCookie()) { const [pair] = line.split(";"), at = pair.indexOf("="); jar.set(pair.slice(0, at), pair.slice(at + 1)); } };
  const sent = () => [...jar].map(([name, value]) => name + "=" + value).join("; ");
  const local = await app(t), sandbox = await app(t);
  keep(await fetch(await readFile(launchFile(local.dir), "utf8"), { redirect: "manual" }));
  keep(await fetch(await readFile(launchFile(sandbox.dir), "utf8"), { redirect: "manual" }));
  assert.equal(jar.size, 2, "one cookie for each, side by side");
  jar.set("aster", "strangerjunk");
  for (const [label, one] of [["the first", local], ["the second", sandbox]]) assert.equal((await one.get("/api/state", { cookie: sent() })).status, 200, label);
});

}
