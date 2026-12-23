// Looks at the real app in a browser nobody sees: node web/tools/look.mjs <steps.mjs> [folder for pictures]
// Nothing is ever saved: every write is answered here, before it leaves the page, and listed at the end as "would have sent".
// steps.mjs: export default async (t) => { await t.size(1024); await t.open("/timeline"); await t.shot("timeline"); }
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [steps, out = path.join(path.dirname(steps), "shots")] = process.argv.slice(2).map((p) => path.resolve(p)), address = process.env.APP || "http://localhost:5173";
const browser = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find(existsSync);
const profile = mkdtempSync(path.join(tmpdir(), "look-")), wait = (ms) => new Promise((done) => setTimeout(done, ms));
mkdirSync(out, { recursive: true });
// The way in is the address the app printed when it started, which it also keeps in its data folder's "launch" file. Each
// works once, and the app prints the next. Set APP_OPEN to give one, or ASTER_DATA to say where the app keeps its records.
const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), roots = [here];
try { roots.push(path.dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: here, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim())); } catch { /* Not a checkout. */ }
const launch = process.env.APP_OPEN || [process.env.ASTER_DATA, ...roots.flatMap((root) => ["local", "sandbox"].map((kind) => path.join(root, ".aster", kind)))]
  .filter(Boolean).map((folder) => { try { return readFileSync(path.join(folder, "launch"), "utf8"); } catch { return ""; } })
  .find((one) => one && new URL(one).port === new URL(address).port);
// At most three browsers at a time on this computer. The others wait their turn. A place left by a script that was cut off is taken over, and its browser closed.
const port = 9400 + Math.floor(Math.random() * 5000), places = path.join(tmpdir(), "look-places");
mkdirSync(places, { recursive: true });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const shut = async (old) => { try { const { webSocketDebuggerUrl } = await (await fetch("http://127.0.0.1:" + old + "/json/version", { signal: AbortSignal.timeout(800) })).json(), end = new WebSocket(webSocketDebuggerUrl); await new Promise((done) => { end.onopen = () => { end.send('{"id":1,"method":"Browser.close"}'); setTimeout(done, 300); }; end.onerror = done; }); } catch { /* Already gone. */ } };
let place, waited = 0;
for (; !place; waited++) {
  for (let i = 0; i < 3 && !place; i++) {
    const file = path.join(places, String(i));
    try { writeFileSync(file, process.pid + " " + port, { flag: "wx" }); place = file; } catch {
      const [owner, old] = (() => { try { return readFileSync(file, "utf8").split(" ").map(Number); } catch { return []; } })();
      if (owner && !alive(owner)) { await shut(old); rmSync(file, { force: true }); }
    }
  }
  if (!place) { if (!waited) console.log("Waiting for a free browser. Three others are in use. This can take a few minutes: do not cut it off, run it in the background if you need to."); await wait(700); }
}
process.on("exit", () => rmSync(place, { force: true }));
const running = spawn(browser, ["--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile, "--no-first-run", "--disable-gpu", "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update", "--renderer-process-limit=1", "about:blank"], { stdio: "ignore" });
let tab;
for (let i = 0; i < 100 && !tab; i++) { try { tab = (await (await fetch("http://127.0.0.1:" + port + "/json")).json()).find((one) => one.type === "page"); } catch { /* Not up yet. */ } if (!tab) await wait(100); }
const socket = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((ready) => { socket.onopen = ready; });
let count = 0;
const waiting = new Map(), troubles = [], asking = new Map();
socket.onmessage = ({ data }) => {
  const said = JSON.parse(data);
  if (said.id) { waiting.get(said.id)?.(said); waiting.delete(said.id); }
  else if (said.method === "Network.requestWillBeSent") asking.set(said.params.requestId, [said.params.request.url.replace(address, "").split("?")[0], Date.now()]);
  else if (said.method === "Network.loadingFinished") asking.delete(said.params.requestId);
  else if (said.method === "Network.loadingFailed") { const one = asking.get(said.params.requestId); asking.delete(said.params.requestId); if (one && !said.params.canceled) troubles.push("did not load: " + one[0] + " " + said.params.errorText); }
  else if (said.method === "Runtime.exceptionThrown") troubles.push(String(said.params.exceptionDetails.exception?.description || said.params.exceptionDetails.text).slice(0, 400));
  else if (said.method === "Runtime.consoleAPICalled" && said.params.type === "error") troubles.push("console: " + said.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 400));
};
const send = (method, params = {}) => new Promise((done) => { waiting.set(++count, done); socket.send(JSON.stringify({ id: count, method, params })); });
// Runs before the page's own code, on every load. `fake("state", (real) => changed)` changes what a read answers; `answer("entries", {...})` what a blocked write answers.
const guard = `(() => { const real = window.fetch.bind(window), reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  const fakes = window.__fakes = window.__fakes || {}, answers = window.__answers = {}; window.__sent = [];
  try { for (const [k, v] of Object.entries(JSON.parse(sessionStorage.getItem("look") || "{}"))) (k.startsWith(">") ? answers : fakes)[k.replace(/^>/, "")] = (0, eval)("(" + v + ")"); } catch {}
  // Other people's edits never reload the page being looked at.
  const Socket = window.WebSocket; window.WebSocket = function (url, kind) { return String(kind).startsWith("vite") ? Object.assign(new EventTarget(), { send() {}, close() {}, readyState: 0 }) : new Socket(url, kind); };
  window.fetch = async (url, init = {}) => { const at = new URL(url instanceof Request ? url.url : url, location.href), name = at.pathname.replace("/api/", "");
    if (!at.pathname.startsWith("/api/")) return real(url, init);
    if ((init.method || "GET") !== "GET") { if (name === "workspace") return real(url, init); let body = init.body; try { body = JSON.parse(body); } catch { body = "a file"; } window.__sent.push([name, body]);
      const a = answers[name]; const data = typeof a === "function" ? await a(body) : a ?? {}; return data?.error ? reply(data, 400) : reply(data); }
    const f = fakes[name]; if (f === undefined) return real(url, init);
    let was; if (f.length) was = await (await real(url, init)).clone().json(); const data = await f(was, at); return data?.error ? reply(data, 400) : reply(data); }; })()`;
await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Page.addScriptToEvaluateOnNewDocument", { source: guard });
async function run(code) {
  const { result } = await send("Runtime.evaluate", { expression: "(async () => {" + code + "})()", awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);
  return result.result.value;
}
let width = 1024, height = 800;
const t = {
  run, wait, troubles,
  async size(w, h = 800) { [width, height] = [w, h]; await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await wait(120); },
  // Opens a page and waits until it is quiet. The old app has one address, /, so use t.old("Timeline") for its pages.
  async open(to) { if (!(await run("return location.host")).includes(":")) await send("Page.navigate", { url: address + "/mark.svg" }), await wait(200); await send("Page.navigate", { url: address + to }); if (!(await t.until(`document.querySelector("main")?.innerText.length > 5 || document.querySelector("#root")?.innerText.length > 40`, 15000))) throw Error("The page never opened. Still waiting for: " + ([...asking.values()].map(([what, at]) => what + " " + (Date.now() - at) + " ms").join(", ") || "nothing")); await wait(250); },
  async old(page) { await t.open("/"); await run(`[...document.querySelectorAll("button.navitem")].find((b) => b.textContent.trim() === ${JSON.stringify(page)})?.click()`); await wait(300); },
  // Waits for something to be true on the page, up to \`ms\`. Says so if it never is.
  async until(test, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await run("try { return !!(" + test + ") } catch { return false }")) return true; console.log("never true:", test); return false; },
  // Set before t.open. Give functions as text-free code: t.fake("state", (real) => ({ ...real, nodes: [] })), t.answer("entries", () => ({ error: "No." })).
  async fake(name, change) { await t.keep(name, change); }, async answer(name, change) { await t.keep(">" + name, change); },
  async keep(name, change) { if (!(await run("return location.host")).includes(":")) { await send("Page.navigate", { url: address + "/mark.svg" }); await wait(200); } await run(`const k = JSON.parse(sessionStorage.getItem("look") || "{}"); k[${JSON.stringify(name)}] = ${JSON.stringify(String(change))}; sessionStorage.setItem("look", JSON.stringify(k))`); },
  async clear() { await run(`sessionStorage.removeItem("look")`); },
  // A real press in the middle of the first match, by CSS or by its words: t.click("text=Add Entry").
  async click(what, { right = false } = {}) {
    const at = await run(`const w = ${JSON.stringify(what)}; const el = w.startsWith("text=") ? [...document.querySelectorAll("button, a, summary, label, [role=option]")].filter((e) => e.offsetParent !== null || e.getClientRects().length).findLast((e) => e.textContent.replace(/\\s+/g, " ").trim() === w.slice(5)) : document.querySelector(w); if (!el) return null; el.scrollIntoView({ block: "nearest" }); const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]`);
    if (!at) return console.log("not there:", what), false;
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: type === "mouseMoved" ? "none" : right ? "right" : "left", clickCount: 1 });
    await wait(200); return true;
  },
  async press(x, y) { for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 }); await wait(200); },
  async hover(x, y) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); await wait(150); },
  async drag(from, to) { const move = (type, [x, y]) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 }); await move("mousePressed", from); for (let i = 1; i <= 8; i++) { await move("mouseMoved", [from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8]); await wait(16); } await move("mouseReleased", to); await wait(200); },
  async type(text) { await send("Input.insertText", { text }); await wait(150); },
  async key(key) { const code = { Enter: 13, Escape: 27, Tab: 9, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Backspace: 8, " ": 32 }[key]; for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key === " " ? "Space" : key, windowsVirtualKeyCode: code, ...(type === "keyDown" && ["Enter", " "].includes(key) ? { text: key === "Enter" ? "\r" : " " } : {}) }); await wait(150); },
  // What is on screen, or with clip [x, y, w, h] one part of it, scaled up to look closely.
  async shot(name, clip, scale = 1) { const { result } = await send("Page.captureScreenshot", { format: "png", ...(clip ? { clip: { x: clip[0], y: clip[1], width: clip[2], height: clip[3], scale }, captureBeyondViewport: true } : {}) }); writeFileSync(path.join(out, name + ".png"), Buffer.from(result.data, "base64")); },
  // The whole page, top to bottom (at most 6,000 tall).
  async full(name) { const was = height, tall = Math.min(6000, await run("return document.documentElement.scrollHeight")); await t.size(width, Math.max(tall, was)); await t.shot(name); await t.size(width, was); },
  sent: () => run("return window.__sent"),
};
if (launch) {
  const opening = new URL(launch);
  opening.host = new URL(address).host;
  await send("Page.navigate", { url: opening.href });
  await t.until(`location.host === ${JSON.stringify(opening.host)} && !location.search`);
} else console.log("No way in was found for " + address + ". Set APP_OPEN to the address it printed.");
try { await (await import(pathToFileURL(steps).href)).default(t); } catch (error) { console.log("FAILED", error.stack); process.exitCode = 1; }
const sent = await t.sent().catch(() => []);
if (sent?.length) console.log("would have sent:", JSON.stringify(sent).slice(0, 1500));
if (troubles.length) console.log("PAGE ERRORS", [...new Set(troubles)]);
// The browser may go before it answers.
await Promise.race([send("Browser.close"), wait(1000)]);
await wait(300);
try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows may still hold it. */ }
process.exit();
