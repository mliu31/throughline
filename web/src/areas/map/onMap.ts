import { go } from "../../nav.ts";
import { loadEvents, makeMemory, state } from "../../lib/store.ts";
import { drawnOnMap, placeOnMap, recordOf } from "./records.ts";

// What is open on the map besides its address: the event whose details show, and the list of records left out. `at` is the problems
// on screen when it was picked, so going back to other problems closes it.
export const opened = makeMemory<{ at: string; pick: string | null; left: boolean }>({ at: "", pick: null, left: false });

let loading: Promise<void> | null = null;
const fresh = () => loading ??= loadEvents().finally(() => { loading = null; });
// Whether a record is drawn on a chart, so "Show on Map" appears only when it would show something.
export const isOnMap = async (id: string): Promise<boolean> => {
  if (!state.events || !recordOf(state.events, id)) await fresh();
  return !!state.events && drawnOnMap(state.events, id);
};
// Opens the map at that record, or at a problem. Where neither is on it, the map opens as it was.
export const showOnMap = async (id: string): Promise<void> => {
  await fresh();
  const place = state.events && placeOnMap(state.events, id);
  if (!place) return go("/map");
  opened.set({ at: place.problem, pick: place.pick, left: place.left });
  await go("/map", { problem: [place.problem], ...(place.all ? { all: true } : {}) });
};
