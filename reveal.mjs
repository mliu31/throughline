// Shows where a record is saved, in the computer's own file window.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { studyFolder } from "./imaging.mjs";

// A scan has a folder and a paper has a file. Everything a hospital sent is kept together in the workspace's data file.
export function savedAt(dir, key, node) {
  if (node.imaging) return { place: studyFolder(path.join(dir, "imaging"), node), folder: true };
  if (node.kind === "scan") return { place: path.join(dir, path.basename(node.id) + ".scan") };
  return { place: path.join(dir, key + ".json"), together: true };
}
export function openCommand({ place, folder }, platform = process.platform) {
  // Windows reads this line itself, so the quotes must sit around the path only.
  if (platform === "win32") return ["explorer.exe", [folder ? '"' + place + '"' : '/select,"' + place + '"']];
  if (platform === "darwin") return ["open", folder ? [place] : ["-R", place]];
  return ["xdg-open", [folder ? place : path.dirname(place)]];
}
export async function reveal(dir, key, node) {
  const saved = savedAt(dir, key, node);
  if (!fs.existsSync(saved.place)) throw Error(saved.together ? "Nothing is saved on this computer yet." : "The saved file is not where it should be. It may have been moved or deleted.");
  const [program, words] = openCommand(saved);
  // Explorer reports a failure code even when it opens, so only a failed start counts.
  await new Promise((done, fail) => spawn(program, words, { detached: true, stdio: "ignore", windowsVerbatimArguments: true })
    .once("spawn", done).once("error", () => fail(Error("The file window did not open. The file is at " + saved.place))).unref());
  return { file: path.basename(saved.place), together: !!saved.together };
}
