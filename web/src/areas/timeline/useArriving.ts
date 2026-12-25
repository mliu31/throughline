import { useEffect, useState } from "react";
import { makeMemory } from "../../lib/store.ts";
import type { RecordNode } from "../../lib/types.ts";
import { arrived, arriving } from "../../nav.ts";
import { entryOf, type Entry } from "./entries.ts";
import { batchId, insides, looseId, looseMost, rows, seeking, setPanel } from "./panels.ts";
import { recordGroups } from "./visit.ts";

// Records just linked, marked for a moment where they are now.
const marked = makeMemory<readonly string[]>([]);
export const useMarked = (id: string) => marked.use()[0].includes(id);

// Someone came here for one entry: from another page, or after linking records. The list shows everything, the entry opens, the page scrolls to it,
// and it is marked for a moment. `all` says whether everything is listed now, and `showAll` lists it.
export function useArriving(entries: Entry[], loose: RecordNode[], all: boolean, showAll: () => void): string {
  const [coming] = arriving.use(), [sought] = seeking.use(), [glow, setGlow] = useState(""), [on] = marked.use();
  const here = coming?.page === "/health" ? { id: coming.ids[0] || "", records: [] as string[] } : sought;
  const end = () => { arrived(); seeking.set(null); };
  useEffect(() => {
    if (!here) return;
    const { records } = here, entry = here.id ? entryOf(entries, here.id) : entries.find((one) => one.records.some((n) => n.id === records[0]));
    const waiting = entry ? -1 : loose.findIndex((n) => records.includes(n.id)), id = entry?.id || looseId;
    if (!entry && waiting < 0) return;
    if (!all) { showAll(); return; }
    if (entry && records.length) {
      for (const { lists } of recordGroups(entry.records)) for (const { label, items: list } of lists) if (list.some((n) => records.includes(n.id))) setPanel(batchId(id, label), true);
      setPanel("all-" + id, true);
    }
    if (waiting >= looseMost.get()) looseMost.set(waiting + 1);
    // A note the patient wrote opens as its own record, when pressed.
    // Whatever was opened on an earlier arrival closes, so the one row someone came for is the one open.
    if (entry) for (const one of entries) if (one.id !== id) setPanel(one.id, false);
    if (!(entry?.kind === "note" && entry.records[0])) setPanel(id, true);
    const row = rows.get(id);
    if (!row) return;
    if (records.length) marked.set(records); else setGlow(id);
    const show = () => {
      const record = records[0] && insides.get("records-" + id)?.querySelector<HTMLElement>(`[data-record-row="${CSS.escape(records[0])}"]`), to = record || row;
      to.focus({ preventScroll: true });
      to.scrollIntoView({ block: record ? "center" : "start" });
    };
    show();
    // Again once the page has laid itself out, and after the router has put a new page at its top.
    requestAnimationFrame(() => requestAnimationFrame(() => { if (row.isConnected) show(); }));
    end();
  }, [here, entries, loose, all]);
  // Nothing by that name is here, even with every filter cleared.
  const seeks = !!here;
  useEffect(() => { if (!seeks) return; const late = setTimeout(end, 2000); return () => clearTimeout(late); }, [seeks]);
  useEffect(() => { if (!glow) return; const late = setTimeout(() => setGlow(""), 2400); return () => clearTimeout(late); }, [glow]);
  useEffect(() => { if (!on.length) return; const late = setTimeout(() => marked.set([]), 2400); return () => clearTimeout(late); }, [on]);
  return glow;
}
