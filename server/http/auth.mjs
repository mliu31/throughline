// Only the person who started throughline can open it. Starting it makes a secret that the address it prints carries once,
// /?open=<secret>. Opening that address trades the secret for a session cookie and leaves at once for the same page without
// it, so it never stays in the address. A secret works once: the next one is printed in its place, and kept in the data
// folder's "launch" file, which only this person can read, so the tests and web/tools/look.mjs can get in too.
// Sessions are kept in the store, so they outlive a restart, under a digest of the cookie rather than the cookie itself.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// A session ends after a day unused, and a week after it began however much it is used. A day: someone who has walked away
// from the computer for that long has left it, and a browser left open on a shared computer should not still open their
// records the next evening. A week: it bounds what a copied cookie is worth, and asks for the printed address at most weekly.
export const idle = 24 * 3600 * 1000, longest = 7 * 24 * 3600 * 1000;
// How often a session that is in use is written back, so a restart forgets at most this much of its last use.
const keepEvery = 60 * 1000;
const token = () => randomBytes(32).toString("base64url"),
  digest = (s) => createHash("sha256").update(s).digest();
// Browsers keep cookies apart by name and path, never by port, so a cookie that another site on this computer sets under the
// same name replaces this one. The name carries this app's port ("aster-5173"), so another copy of throughline on its own
// port (sandbox beside local data), or any site that sets a plain "aster", keeps a cookie of its own and never signs the
// person out. Nothing can stop a site on this computer that sets this exact name on purpose: that signs the person out until
// they open the newest printed link, though it never lets that site in. A cookie of this name that opens no session is
// passed over, so one sent beside the real one shuts nobody out.
export const cookieName = (address) => "aster-" + (new URL(address).port || (address.startsWith("https:") ? "443" : "80"));
export const cookiesOf = (req, name) => (req.headers.cookie || "").split(";").map((pair) => pair.trim())
  .filter((pair) => pair.startsWith(name + "=")).map((pair) => pair.slice(name.length + 1)).filter((value) => /^[A-Za-z0-9_-]+$/.test(value));
export const launchFile = (dir) => path.join(dir, "launch");

export function gate({ store, dir, address, profile, now = Date.now, say = console.log }) {
  const live = (s, at = now()) => Number.isFinite(s?.created) && Number.isFinite(s?.seen) && at - s.seen < idle && at - s.created < longest;
  const key = (sid) => digest(sid).toString("hex"), name = cookieName(address);
  // Sessions saved before they could expire were handed to anyone who asked, so they end here.
  const sessions = new Map(Object.entries(store.get("sessions") || {}).filter(([, s]) => live(s)));
  let wrote = 0;
  const keep = () => { store.set("sessions", Object.fromEntries(sessions)); wrote = now(); };
  const prune = () => {
    const before = sessions.size;
    for (const [k, s] of sessions) if (!live(s)) sessions.delete(k);
    if (sessions.size !== before) keep();
  };
  keep();
  setInterval(prune, 3600 * 1000).unref();

  let secret = "";
  const file = launchFile(dir), launch = () => address + "/?open=" + secret;
  // A new secret, written where only this person can read it and printed as the one line that says where throughline is.
  function announce() {
    secret = token();
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, launch(), { mode: 0o600, flag: "wx" });
    say("throughline workspace: " + launch());
  }

  return {
    sessions, keep, prune, announce, cookie: name,
    // The session this request's cookie opens, if it is still live. Using it slides its idle limit on.
    find(req) {
      const at = now();
      for (const sid of cookiesOf(req, name).slice(0, 10)) {
        const k = key(sid), session = sessions.get(k);
        if (!session) continue;
        if (!live(session, at)) {
          sessions.delete(k);
          keep();
          continue;
        }
        session.seen = at;
        if (at - wrote > keepEvery) keep();
        return { sid, session };
      }
      return {};
    },
    // /?open=<secret>: a session for the right secret, opened by the person (typed, clicked, or from this app's own pages),
    // never by another site. Either way the answer leaves for the same page without the secret.
    open(req, url) {
      const given = Buffer.from(url.searchParams.get("open") || ""), site = req.headers["sec-fetch-site"];
      const right = secret && given.length && timingSafeEqual(digest(given), digest(secret)) && (!site || site === "none" || site === "same-origin");
      url.searchParams.delete("open");
      const headers = { Location: url.pathname + url.search };
      if (right) {
        const sid = token(), at = now();
        sessions.set(key(sid), { profile, created: at, seen: at });
        keep();
        headers["Set-Cookie"] = name + "=" + sid + "; HttpOnly; SameSite=Lax; Path=/" + (address.startsWith("https:") ? "; Secure" : "");
        announce();
      }
      return headers;
    },
  };
}

// What a page shows without a session. Nothing to fill in: the way in is the address throughline printed when it started.
export const closedPage = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Throughline</title>
<link rel="icon" href="/mark.svg">
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f7f8f2; color: #23392f;
    font: 15px/1.5 "Inter", "Segoe UI", Arial, sans-serif; }
  main { max-width: 25rem; padding: 32px; text-align: center; }
  img { width: 44px; height: 44px; }
  h1 { margin: 20px 0 10px; font: 500 28px/1.15 "Iowan Old Style", "Palatino Linotype", Georgia, serif; letter-spacing: -0.033em; text-wrap: balance; }
  p { margin: 0; color: #5e6e66; text-wrap: balance; }
</style>
</head>
<body>
<main>
  <img src="/mark.svg" alt="">
  <h1>Open the Newest Link</h1>
  <p>It’s in the window where you started Throughline.</p>
</main>
</body>
</html>
`;
