import { db, makeMemory } from "../../lib/store.ts";

// Lists stay the way the patient left them, until the app is closed or another workspace is opened.
function openLists() {
  const memory = makeMemory<{ of: string; open: ReadonlySet<string> }>({ of: "", open: new Set() });
  const now = ({ of, open } = memory.get()) => of === db().workspace ? open : new Set<string>();
  const set = (open: ReadonlySet<string>) => memory.set({ of: db().workspace, open });
  return {
    has: (id: string) => now().has(id),
    use: () => now(memory.use()[0]),
    add: (ids: string[]) => set(new Set([...now(), ...ids])),
    toggle: (id: string) => { const open = new Set(now()); if (!open.delete(id)) open.add(id); set(open); },
  };
}
// The searches whose every card shows, and the health systems whose list is open in the outline.
export const unfolded = openLists(), outlined = openLists();
