// Shows the recovery key for the records on this computer, or takes it on a computer that does not have it yet: npm run key
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { root } from "./root.mjs";
import { Locked, openStore } from "./adapters/store.mjs";

if (!process.env.ASTER_DATA && fs.existsSync(path.join(root, ".env"))) process.loadEnvFile(path.join(root, ".env"));
const dir = path.resolve(process.env.ASTER_DATA || path.join(root, ".aster", process.env.SMART_ENV === "sandbox" ? "sandbox" : "local"));
const open = (typed) => { try { return openStore(dir, { create: false, typed }); } catch (error) { if (error instanceof Locked) return error; throw error; } };
let store = open();
if (store instanceof Locked) {
  const ask = readline.createInterface({ input: process.stdin, output: process.stdout });
  store = open(await ask.question("These records are locked on this computer.\nYour recovery key: "));
  ask.close();
}
if (!store) console.log("There are no records on this computer yet.");
else if (store instanceof Locked) { console.log("That key does not open these records."); process.exitCode = 1; }
else console.log("\nYour recovery key:\n\n  " + store.key + "\n\nWrite it down and keep it somewhere safe. It opens your records on another computer.\nWithout it and without this computer, nobody can open them, and that includes you.\n");
