import { api } from "../../lib/api.ts";
import { changed, db } from "../../lib/store.ts";
import { failure } from "../../ui/popup.tsx";
import { startWords, type Saved, type Word, type Words } from "./own.ts";

// Typed and not yet saved. It stays here until the server has it, so a save that fails loses nothing.
const typed = new Map<string, Words>();
export const wordsOf = (id: string): Words => typed.get(id) ?? startWords(db() as Saved, id);
let timer: ReturnType<typeof setTimeout>, sending: Promise<void> | null = null;
export function write(id: string, word: Word, text: string) {
  typed.set(id, { ...wordsOf(id), [word]: text });
  changed();
  clearTimeout(timer);
  timer = setTimeout(() => { void saveWords().catch(failure); }, 700);
}
// Saves everything typed so far. One save at a time, so an older one never lands on a newer one.
export async function saveWords(): Promise<void> {
  clearTimeout(timer);
  if (sending) { await sending.catch(() => {}); return saveWords(); }
  const [next] = typed;
  if (!next) return;
  const [problem, words] = next;
  sending = api("report-words", { problem, words }).then(() => {
    const saved = db() as Saved;
    saved.reportWords = { ...saved.reportWords, [problem]: words };
    if (typed.get(problem) === words) typed.delete(problem);
  });
  try { await sending; } finally { sending = null; }
  return saveWords();
}
// Closing the window right after typing still saves.
export function saveOnLeaving() {
  const last = () => { for (const [problem, words] of typed) void fetch("/api/report-words", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ problem, words }) }).catch(() => {}); };
  addEventListener("pagehide", last);
  return () => { removeEventListener("pagehide", last); void saveWords().catch(failure); };
}
