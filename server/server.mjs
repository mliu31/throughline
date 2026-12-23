// Starts throughline. This file only puts the parts together: it opens the records, makes each part of the app from what it
// needs, collects the routes and starts listening. What each part does is in its own folder.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { bodies } from "../shared/contract.js";
import * as directory from "./adapters/hospitals/directory.mjs";
import * as imaging from "./adapters/imaging.mjs";
import { bringIn, Locked, openStore, Plain } from "./adapters/store.mjs";
import { viewerHandler } from "./adapters/viewer.mjs";
import historyRoutes from "./history/routes.mjs";
import history from "./history/service.mjs";
import { gate } from "./http/auth.mjs";
import { logFault } from "./http/http.mjs";
import { date, escape, hash, now, required, today, token, txt } from "./http/input.mjs";
import site from "./http/site.mjs";
import * as gather from "./records/gather.mjs";
import importRoutes from "./records/import-routes.mjs";
import recordRoutes from "./records/routes.mjs";
import records from "./records/service.mjs";
import reportRoutes from "./reports/routes.mjs";
import requestRoutes from "./requests/routes.mjs";
import requestsService from "./requests/service.mjs";
import { root } from "./root.mjs";
import workspaceRoutes from "./workspace/routes.mjs";
import state from "./workspace/state.mjs";
import workspaces from "./workspace/workspaces.mjs";
// An error nothing caught is logged without its message, which can quote a record. A failed background task leaves the app
// running; anything else stops it, and npm run dev starts it again.
process.on("unhandledRejection", (error) => logFault("A background task failed.", error));
process.on("uncaughtException", (error) => { logFault("throughline stopped.", error); process.exit(1); });
// Settings the patient saved once. Values set in the terminal win. A copy with its own data folder, such as a test, ignores them.
if (!process.env.ASTER_DATA && fs.existsSync(path.join(root, ".env"))) process.loadEnvFile(path.join(root, ".env"));
const dir = path.resolve(
    process.env.ASTER_DATA ||
      path.join(root, ".aster", process.env.SMART_ENV === "sandbox" ? "sandbox" : "local"),
  );
// Everything is kept in one encrypted file. What was saved before there was one moves into it the first time.
let movedIn = null;
const store = (() => {
  try {
    const opened = openStore(dir, { moveIn: true }), done = bringIn(opened, dir);
    movedIn = done?.records.length || done?.files ? done : null;
    if (done?.note) console.log(done.note);
    // A locked copy to go back to, at most one a day, made in a thread of its own while the app runs. A failed copy never
    // stops the app. The check runs again every hour, for an app left open for days.
    const daily = () => opened.backupIfDue().catch((error) => console.error("Today's backup was not made.", error.code || error.name));
    daily();
    setInterval(daily, 3600000).unref();
    return opened;
  } catch (error) {
    // The store's own words are written for the patient and hold nothing about them, so they are shown as they are.
    if (!(error instanceof Plain)) throw error;
    console.error(error instanceof Locked ? "These records are locked on this computer. Run npm run key and enter your recovery key." : error.message);
    process.exit(1);
  }
})(), files = store.files;
const port = Number(process.env.PORT || 5173), readerPort = Number(process.env.SHARE_PORT || port + 1),
  viewerPort = Number(process.env.VIEWER_PORT || port + 2);
const scans = imaging.imports(path.join(dir, "arriving"), files);
// The list of health systems updates itself weekly from the vendors. Set DIRECTORY_REFRESH=off to keep the shipped one.
if (process.env.DIRECTORY_REFRESH !== "off") directory.keepFresh(dir);
// Only the person who started the app opens it. Sessions outlive a restart, so a page left open keeps working while the
// server reloads itself after an edit.
const auth = gate({ store, dir, address: (process.env.ASTER_TLS_CERT && process.env.ASTER_TLS_KEY ? "https" : "http") + "://localhost:" + port,
  profile: process.env.ASTER_PROFILE === "personal" ? "personal" : "demo" });
const { sessions, keep: keepSessions } = auth, profiles = {};
// The vendors' test systems hold made-up patients. What they send has a workspace of its own, "test", so it never mixes with a person's records.
const practicing = process.env.SMART_ENV === "sandbox";
// Whether a share link opens on this computer only, so the page can say so before one is made.
const shareOnlyHere = !URL.canParse(process.env.SHARE_BASE_URL || "") || ["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.SHARE_BASE_URL).hostname);
// The parts of the app. Each is made from what was made before it, and adds what it does. A part that needs one made after it
// asks for it when it is used, never when it is made.
const app = { store, files, dir, profiles, scans, gather, practicing, sessions, keepSessions, shareOnlyHere, readerPort, viewerPort,
  token, hash, escape, txt, required, date, today, now };
Object.assign(app, records(app));
Object.assign(app, history(app));
Object.assign(app, requestsService(app));
Object.assign(app, workspaces(app));
app.state = state(app);
// Every route, one file per area of the app. Each is "METHOD /path" and either answers (`ask`), or changes the workspace:
// `prepare` does slow work first, `apply` makes the change on a fresh copy of the latest workspace, which is then saved, and
// `after` starts anything that waits for the save. A JSON body or an address's query is parsed against shared/contract.js
// before the route sees it, and every JSON body must have its shape there.
const routes = new Map(Object.entries({ ...workspaceRoutes(app), ...recordRoutes(app), ...historyRoutes(app), ...importRoutes(app), ...requestRoutes(app), ...reportRoutes(app) }));
for (const [name, route] of routes) {
  if (name.startsWith("POST /api/") && route.takes !== "bytes" && !bodies[name.slice(10)]) throw Error(name + " has no shape in shared/contract.js.");
}
const { handler, privateServer, ownerServer, tls } = await site(app, { routes, auth, port });
// A disc drive can take longer than the usual five minutes to hand over a large file.
ownerServer.requestTimeout = 60 * 60 * 1000;
ownerServer.listen(
  port,
  "127.0.0.1",
  () => {
    auth.announce();
    if (movedIn) console.log("Your records are now in one encrypted file. The older files, which were not encrypted, were checked and deleted. Run npm run key to see your recovery key.");
  },
);
app.keepVault();
privateServer(viewerHandler(["localhost:" + viewerPort, "127.0.0.1:" + viewerPort], (req, name) => {
  const { session } = auth.find(req);
  const [uid, file] = name.replace(/\.json$/, "").split("/");
  const node = session && profiles[session.profile].nodes.find((n) => n.imaging?.uid === uid);
  if (!node) return;
  if (!file) return { body: imaging.viewerList(files, node) };
  const original = imaging.studyPlace(node) + file;
  return /^[0-9a-f]{24}\.dcm$/.test(file) && files.has(original) ? { bytes: files.read(original) } : undefined;
})).listen(viewerPort, "127.0.0.1", () => console.log("Scan viewer: " + (tls ? "https" : "http") + "://localhost:" + viewerPort));
http.createServer((req, res) => handler(req, res, true)).listen(
  readerPort,
  "127.0.0.1",
  () => console.log("Share reader: http://localhost:" + readerPort),
);
