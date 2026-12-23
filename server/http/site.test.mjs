// What the site hands out and to whom: the pages' files and the live-update socket under npm run dev, and addresses it cannot read.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { launchFile } from "./auth.mjs";
import { enter } from "../../tests/enter.mjs";
import { app as appInProject } from "./app-in-project.test-help.mjs";
import { app as appWithOutput } from "./app-with-output.test-help.mjs";

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const slash = (p) => p.replaceAll("\\", "/");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// A websocket asked for by hand: what came back, and anything sent once it opened.
const unmasked = Buffer.from([0x81, 0x05, 0x68, 0x65, 0x6c, 0x6c, 0x6f]);
function upgrade(port, { host = "localhost:" + port, protocol = "vite-hmr", path: at = "/", cookie, origin, frame } = {}) {
  return new Promise((done) => {
    const headers = { host, connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==", "sec-websocket-protocol": protocol,
      ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) };
    const r = http.request({ host: "127.0.0.1", port, path: at, headers, agent: false });
    r.on("upgrade", (res, socket, head) => {
      socket.on("error", () => {});
      const got = [head];
      socket.on("data", (data) => got.push(data));
      if (frame) socket.write(frame);
      setTimeout(() => { socket.destroy(); done({ status: 101, said: Buffer.concat(got).toString("latin1") }); }, 600);
    });
    r.on("response", (res) => { res.resume(); done({ status: res.statusCode }); });
    r.on("error", (error) => done({ status: error.code }));
    r.setTimeout(5000, () => { r.destroy(); done({ status: "hang" }); });
    r.end();
  });
}

// The two starters differ, so each pair of tests sits in a block where `app` means the one it was written for.
{
const app = appInProject;

test("under npm run dev, the pages' files never hand out the launch link, the data folder or .env, and other sites cannot read them", { timeout: 120000 }, async (t) => {
  const { dir, get, said } = await app(t, { dev: true, inProject: true });
  const launch = "/@fs/" + slash(launchFile(dir)), leaked = async (r) => (await r.text()).includes("?open=");
  // Without a session: nothing from Vite at all, whoever asks.
  for (const headers of [{}, { origin: "http://localhost:9999", "sec-fetch-site": "same-site", "sec-fetch-mode": "cors" }]) {
    for (const p of [launch, launch + "?raw", launch + "?import&raw", "/@fs/" + slash(root) + "/.env?raw", "/src/main.tsx", "/@vite/client"]) {
      const r = await get(p, headers);
      assert.equal(r.status, 401, p);
      assert.equal(r.headers.get("access-control-allow-origin"), null, p);
      assert.equal(await leaked(r), false, p);
    }
  }
  // With one: the pages and what they use load, and nothing outside web/, shared/ and the packages does.
  const cookie = await enter(dir);
  for (const p of ["/src/main.tsx", "/@vite/client"]) {
    const r = await get(p, { cookie, origin: "http://localhost:9999" });
    assert.equal(r.status, 200, p + " " + said());
    assert.match(r.headers.get("content-type"), /javascript/, p);
    assert.equal(r.headers.get("access-control-allow-origin"), null, p + ": no other site reads the source");
  }
  const shared = await get("/@fs/" + slash(root) + "/shared/words.js", { cookie });
  assert.equal(shared.status, 200, "the words the pages share with the server");
  for (const p of [launch + "?raw", launch + "?import&raw", "/@fs/" + slash(root) + "/.env?raw", "/@fs/" + slash(root) + "/server/server.mjs?raw", "/@fs/" + slash(root) + "/package.json?raw"]) {
    const r = await get(p, { cookie });
    assert.notEqual(r.status, 200, p);
    assert.equal(await leaked(r), false, p);
  }
  assert.ok((await readFile(launchFile(dir), "utf8")).includes("?open="), "the link was there to be read");
});

test("an address that cannot be read is answered, on the workspace and on the share reader", async (t) => {
  const { ports } = await app(t);
  const hit = (port) => new Promise((done) => {
    const r = http.get({ host: "127.0.0.1", port, path: "//", agent: false, headers: { host: "localhost:" + port } }, (res) => {
      const parts = [];
      res.on("data", (part) => parts.push(part));
      res.on("end", () => done([res.statusCode, Buffer.concat(parts).toString()]));
    });
    r.setTimeout(5000, () => { r.destroy(); done(["no answer"]); });
    r.on("error", (e) => done([e.code]));
  });
  for (const port of [ports[0], ports[1]]) assert.deepEqual(await hit(port), [400, JSON.stringify({ error: "Invalid request." })], "port " + port);
});

}

{
const app = appWithOutput;

test("under npm run dev, the live-update socket opens only for a session on this app's own pages, and no bad frame stops the app", { timeout: 120000 }, async (t) => {
  const { port, dir, get, running, said } = await app(t, { dev: true }), up = async () => (await get("/mark.svg")).status === 200 && running();
  // Without a session, from another address, or from another site: refused, whatever is sent after.
  for (const [label, asked] of [["no session", { protocol: "vite-ping", frame: unmasked }], ["no session, live updates", { frame: unmasked }],
    ["no session, from another local site", { protocol: "vite-ping", origin: "http://localhost:9999", frame: unmasked }]]) {
    assert.equal((await upgrade(port, asked)).status, 403, label);
    await wait(300);
    assert.ok(await up(), label + " " + said());
  }
  const cookie = await enter(dir);
  for (const [label, asked] of [["another address", { host: "evil.example:" + port, origin: "http://evil.example:" + port }], ["another local site", { origin: "http://localhost:9999" }],
    ["another path", { path: "/api/state" }], ["another protocol", { protocol: "chat" }]]) {
    assert.equal((await upgrade(port, { ...asked, cookie })).status, 403, label);
  }
  // The page's own: a ping opens and closes, and live updates say they are connected. Garbage on either leaves the app running.
  const ping = await upgrade(port, { protocol: "vite-ping", cookie, frame: unmasked });
  assert.equal(ping.status, 101);
  assert.equal(ping.said.slice(0, 2), "\x88\x02", "closed at once");
  await wait(300);
  assert.ok(await up(), said());
  const client = await (await get("/@vite/client", { cookie })).text(), token = client.match(/wsToken\s*=\s*["']([^"']+)/)?.[1];
  assert.ok(token, "the page's client carries its token");
  const live = await upgrade(port, { path: "/?token=" + token, cookie, origin: "http://localhost:" + port });
  assert.equal(live.status, 101);
  assert.match(live.said, /"type":"connected"/);
  assert.equal((await upgrade(port, { path: "/?token=" + token, cookie, frame: unmasked })).status, 101);
  await wait(300);
  assert.ok(await up(), said());
});

test("under npm run dev, Vite's own log never holds a request's query", { timeout: 120000 }, async (t) => {
  const { dir, get, said } = await app(t, { dev: true }), cookie = await enter(dir), secret = "PATIENTSENTINEL", slash = (p) => p.replaceAll("\\", "/");
  for (const p of ["/@fs/C:/Windows/win.ini?who=" + secret, "/@fs/" + slash(dir) + "/launch?raw&who=" + secret, "/src/nope.tsx?who=" + secret, "/src/main.tsx?import&who=" + secret,
    "/src/%E0%A4%A?who=" + secret, "/@fs/" + slash(root) + "/package.json?raw&who=" + secret]) await (await get(p, { cookie })).arrayBuffer();
  await wait(1000);
  assert.doesNotMatch(said(), new RegExp(secret));
  assert.doesNotMatch(said(), /who=/);
});

}
