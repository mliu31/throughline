// The workspaces themselves: each is read from the store once when the app starts, and every change to one is saved here.
import path from "node:path";
import * as imaging from "../adapters/imaging.mjs";
import * as vault from "../adapters/vault.mjs";
import { logFault } from "../http/http.mjs";
import { loadWorkspace, seed } from "../records/model.mjs";

export default (app) => {
  const { store, files, profiles, practicing, reading, workspaceOf } = app, state = (db) => app.state(db);
  for (const key of ["demo", "personal", "test"]) {
    const saved = store.load(key);
    if (key === "test" && !saved && !practicing) continue;
    profiles[key] = saved ? loadWorkspace(saved) : { ...seed(key !== "demo", key === "test"), ...(key === "test" ? { test: true } : {}) };
    imaging.readOrders(files, profiles[key]);
  }
  function save(key, db) {
    store.save(key, db);
    // Every way in ends here: a portal, a paper, a scan, a visit added by hand. Records that were not here before are what Jeff reads.
    const had = new Set(profiles[key]?.nodes.map((n) => n.id)), updated = Object.keys(db.sources).some((id) => db.sources[id].lastSync !== profiles[key]?.sources[id]?.lastSync);
    const added = db.nodes.filter((n) => n.source && !["problem", "note"].includes(n.kind) && !had.has(n.id)).map((n) => n.id);
    if (!db.demo && profiles[key] && (added.length || updated)) reading.arrived(workspaceOf(db), added);
    profiles[key] = db;
    if (key === "personal") keepVault();
  }
  // The same records as a folder to read in Obsidian, for a patient who set RECORDS_VAULT to where they want it. Anything that
  // goes wrong there never holds up the app: the next change tries again.
  let vaultTimer;
  function keepVault() {
    if (!process.env.RECORDS_VAULT) return;
    clearTimeout(vaultTimer);
    vaultTimer = setTimeout(() => {
      try { vault.sync(path.resolve(process.env.RECORDS_VAULT), vault.plan(state(profiles.personal), profiles.personal, { files })); }
      catch (error) { logFault("The records folder was not updated.", error); }
    }, 1500);
    vaultTimer.unref();
  }
  return { save, keepVault };
};
