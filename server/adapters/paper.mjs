// Opens a paper record (a PDF from a portal, a scan or a photo) and gives back its words, with what the fixed rules in
// records/paper-details.mjs read from them.
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { clean, findDetails } from "../records/paper-details.mjs";

// The largest file the patient can add by itself. It is sent and kept whole, so this is what fits in memory with room to spare.
export const paperLimit = 100 * 1024 * 1024, tooLarge = "Choose a file under 100 MB.";

// The file came from outside, so it is opened in a separate process with a time limit. If that one crashes, the app does not.
function openPaper(bytes, { wait = 20000, scanWait = 45000, signal } = {}) {
  return new Promise((resolve) => {
    const child = fork(fileURLToPath(new URL("./paper-worker.mjs", import.meta.url)), { execArgv: ["--max-old-space-size=700"], env: { SystemRoot: process.env.SystemRoot || "" }, serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
    const finish = (answer) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      child.kill("SIGKILL");
      resolve(answer);
    }, stop = () => finish({ problem: "unreadable" });
    let timer = setTimeout(stop, wait);
    signal?.addEventListener("abort", stop);
    child.on("message", (answer) => {
      if (!answer.scan) return finish(answer);
      // Each picture gets its own time, because it takes longer.
      clearTimeout(timer);
      timer = setTimeout(stop, scanWait);
    }).on("error", stop).on("exit", stop);
    child.send(bytes, () => {});
    if (signal?.aborted) stop();
  });
}
// The words as the page has them, line by line. A gap marks a new column, and an empty line marks a space on the page or a new page.
const textLimit = 200000;
function fullText(lines) {
  return lines.map((line, at) => {
    const last = lines[at - 1], apart = last && (last.page !== line.page || last.y - line.y > Math.max(last.size, line.size) * 2.2);
    return (apart ? "\n" : "") + line.cells.map(({ text, shown = text }) => clean(shown)).join("    ");
  }).join("\n").slice(0, textLimit);
}
export async function readPaper(bytes, today, options) {
  if (bytes.length > paperLimit) throw Error(tooLarge);
  // Any other kind of file is kept as it is, and nothing is read from it.
  if (bytes.subarray(0, 5).toString() !== "%PDF-" && !["89504e47", "ffd8ff"].some((start) => bytes.toString("hex", 0, 4).startsWith(start))) return { problem: "kept" };
  const { problem, lines, pages, read } = await openPaper(bytes, options);
  if (problem) return { problem };
  if (lines.reduce((sum, line) => sum + line.cells.reduce((n, cell) => n + cell.text.length, 0), 0) < 20) return { problem: "wordless" };
  return { ...findDetails(lines, today), pages, read, scanned: lines.some(({ scanned }) => scanned), text: fullText(lines) };
}
