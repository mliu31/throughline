// Shows where a record is saved, in the computer's own file window.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileName } from "./store.mjs";

// Every record, paper and scan is kept together in one encrypted file.
export const savedAt = (dir) => path.join(dir, fileName);
export function openCommand(place, platform = process.platform) {
  // Windows reads this line itself, so the quotes must sit around the path only.
  if (platform === "win32") return ["explorer.exe", ['/select,"' + place + '"']];
  if (platform === "darwin") return ["open", ["-R", place]];
  return ["xdg-open", [path.dirname(place)]];
}
export async function reveal(dir) {
  const place = savedAt(dir);
  if (!fs.existsSync(place)) throw Error("Nothing is saved on this computer yet.");
  const [program, words] = openCommand(place);
  // Explorer reports a failure code even when it opens, so only a failed start counts.
  await new Promise((done, fail) => spawn(program, words, { detached: true, stdio: "ignore", windowsVerbatimArguments: true })
    .once("spawn", done).once("error", () => fail(Error("The file window did not open. The file is at " + place))).unref());
  return { file: fileName, together: true };
}
