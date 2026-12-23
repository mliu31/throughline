// Lists the backups of the records on this computer, or puts one back: npm run restore [name]
// The app must be closed first. The records as they are now go into a backup before anything changes.
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { root } from "./root.mjs";
import { listBackups, Locked, restoreBackup } from "./adapters/store.mjs";

if (!process.env.ASTER_DATA && fs.existsSync(path.join(root, ".env"))) process.loadEnvFile(path.join(root, ".env"));
const dir = path.resolve(process.env.ASTER_DATA || path.join(root, ".aster", process.env.SMART_ENV === "sandbox" ? "sandbox" : "local"));
const port = Number(process.env.PORT || 5173);
const open = () => new Promise((done) => {
  const socket = net.connect({ host: "127.0.0.1", port });
  socket.once("connect", () => { socket.destroy(); done(true); });
  socket.once("error", () => done(false));
  socket.setTimeout(1000, () => { socket.destroy(); done(false); });
});
const megabytes = (size) => (size / 1048576).toFixed(1) + " MB";

const name = process.argv[2], backups = listBackups(dir);
if (!name) {
  if (!backups.length) console.log("There are no backups on this computer yet.");
  else {
    console.log("Backups, newest first:\n");
    for (const one of backups) console.log("  " + one.name + "  " + megabytes(one.size));
    console.log("\nTo put one back, close throughline, then run: npm run restore <name>");
  }
} else if (await open()) {
  console.log("Close throughline first. It is still running on port " + port + ".");
  process.exitCode = 1;
} else {
  try {
    const chosen = restoreBackup(dir, name);
    if (chosen.setAside) console.log("Your records file was damaged and could not be read. It was set aside, unchanged, in the backups folder as " + path.basename(chosen.setAside) + ".");
    console.log("Your records are back as they were at " + new Date(chosen.made).toLocaleString() + "." + (chosen.setAside || chosen.missing ? "" : "\nThe records from before are kept as a backup too."));
  } catch (error) {
    console.log(error instanceof Locked ? "These records are locked on this computer. Run npm run key first." : error.message);
    process.exitCode = 1;
  }
}
