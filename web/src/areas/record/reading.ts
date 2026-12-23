import { useEffect } from "react";
import { api } from "../../lib/api.ts";
import { makeMemory, reload } from "../../lib/store.ts";
import type { PaperWords, RecordNode } from "../../lib/types.ts";
import { hasPage } from "./record.ts";

// Every word on a paper record. One added before its words were kept is read the first time it opens, once.
const read = makeMemory<{ [id: string]: Partial<PaperWords> }>({}), asked = new Set<string>();
export function usePaperWords(n: RecordNode): Partial<PaperWords> | undefined {
  const [found] = read.use(), { id } = n, needed = hasPage(n) && !n.fullText;
  useEffect(() => {
    if (!needed || asked.has(id)) return;
    asked.add(id);
    const keep = (words: Partial<PaperWords>) => read.set((was) => ({ ...was, [id]: words }));
    // The words are saved with the record, so the Journal's search finds them once the records are fetched again.
    api("paper-text", { id }).then((words) => { keep(words); if (words.text) return reload(); }).catch(() => { if (!read.get()[id]) keep({}); });
  }, [id, needed]);
  return n.fullText || found[id];
}

// The record exactly as the hospital sent it. Only the last one is kept.
let last: { id: string; data: unknown } | undefined;
export const originalAtHand = (id: string) => last?.id === id ? last.data : undefined;
export async function original(id: string) {
  if (last?.id !== id) last = { id, data: await api<unknown>("source?id=" + encodeURIComponent(id)) };
  return last.data;
}
