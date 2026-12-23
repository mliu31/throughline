import { useEffect, useState } from "react";
import { makeMemory } from "../../lib/store.ts";
import type { RecordNode } from "../../lib/types.ts";
import { arrived, arriving } from "../../nav.ts";
import { entryOf } from "./entries.ts";
import { pageWith } from "./paging.ts";
import { batchId, insides, looseId, looseMost, rows, seeking, setPanel } from "./panels.ts";
import type { Item } from "./timeline.ts";
import { turnTo } from "./useFilters.ts";
import { recordGroups } from "./visit.ts";

// Records just linked, marked for a moment where they are now.
const marked = makeMemory<readonly string[]>([]);
export const useMarked = (id: string) => marked.use()[0].includes(id);

// Someone came here for one entry: from another page, from a dot in the picture, or after linking records. The list turns to its page,
// the entry opens, the page scrolls to it, and it is marked for a moment. Filters that hide it are cleared.
export function useArriving(items: Item[], loose: RecordNode[], start: number, clear: (() => void) | null): string {
  const [coming] = arriving.use(), [sought] = seeking.use(), [glow, setGlow] = useState(""), [on] = marked.use();
  const here = coming?.page === "/timeline" ? { id: coming.ids[0] || "", records: [] as string[] } : sought;
  const end = () => { arrived(); seeking.set(null); };
  useEffect(() => {
    if (!here) return;
    const { records } = here, entries = items.map((item) => item.entry), entry = here.id ? entryOf(entries, here.id) : entries.find((one) => one.records.some((n) => n.id === records[0]));
    const waiting = entry ? -1 : loose.findIndex((n) => records.includes(n.id)), id = entry?.id || looseId, at = entry ? entries.indexOf(entry) : 0;
    if (!entry && waiting < 0) { clear?.(); return; }
    if (entry && pageWith(at, items.length) !== start) { void turnTo(pageWith(at, items.length), { quiet: true }); return; }
    if (entry && records.length) {
      for (const { lists } of recordGroups(entry.records)) for (const { label, items: list } of lists) if (list.some((n) => records.includes(n.id))) setPanel(batchId(id, label), true);
      setPanel("all-" + id, true);
    }
    if (waiting >= looseMost.get()) looseMost.set(waiting + 1);
    if (entry?.kind !== "note") setPanel(id, true);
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
  }, [here, items, loose, start]);
  // Nothing by that name is here, even with every filter cleared.
  const seeks = !!here;
  useEffect(() => { if (!seeks) return; const late = setTimeout(end, 2000); return () => clearTimeout(late); }, [seeks]);
  useEffect(() => { if (!glow) return; const late = setTimeout(() => setGlow(""), 2400); return () => clearTimeout(late); }, [glow]);
  useEffect(() => { if (!on.length) return; const late = setTimeout(() => marked.set([]), 2400); return () => clearTimeout(late); }, [on]);
  return glow;
}
