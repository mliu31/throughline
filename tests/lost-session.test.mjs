// The page reloads once when its session is lost, and then says where to go.
import test from "node:test";
import assert from "node:assert/strict";

test("the page reloads once for a lost session, never over and over", async () => {
  const stored = new Map(), reloads = [];
  let status = 401;
  globalThis.sessionStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)), removeItem: (k) => stored.delete(k) };
  globalThis.location = { reload: () => reloads.push(1) };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(status === 401 ? { error: "Open the workspace to start a session." } : {}), { status });
  try {
    const { api } = await import("../web/src/lib/api.ts");
    api("state");
    await new Promise((done) => setTimeout(done, 20));
    assert.equal(reloads.length, 1, "the first refusal reloads");
    // The reloaded page is refused too: it says where to go instead of reloading again.
    const refused = api("state");
    refused.catch(() => {});
    await new Promise((done) => setTimeout(done, 20));
    assert.equal(reloads.length, 1, "no second reload");
    await assert.rejects(refused, /Open the newest link/);
    await assert.rejects(api("state"), /Open the newest link/);
    assert.equal(reloads.length, 1);
    // Once an answer comes back, a later lost session reloads again, once.
    status = 200;
    await api("state");
    status = 401;
    api("state");
    await new Promise((done) => setTimeout(done, 20));
    assert.equal(reloads.length, 2);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.sessionStorage;
    delete globalThis.location;
  }
});
