import { loadEvents, makeMemory, state } from "../../lib/store.ts";
import { go, showProblem } from "../../nav.ts";
import { drawnOnMap, placeOnMap, recordOf } from "./records.ts";

// What a problem's Whole Story opens with, besides its address, when a record led there: every question to check, or the list of records left out.
// `at` is the problem it holds for.
export const opened = makeMemory<{ at: string; all: boolean; left: boolean }>({ at: "", all: false, left: false });

let loading: Promise<void> | null = null;
const fresh = () => loading ??= loadEvents().finally(() => { loading = null; });
// Whether a record is part of a problem's story, so "See by Problem" appears only when it would show something.
export const hasProblem = async (id: string): Promise<boolean> => {
  if (!state.events || !recordOf(state.events, id)) await fresh();
  return !!state.events && drawnOnMap(state.events, id);
};
// Opens the Whole Story of the problem a record belongs to. Where it belongs to none, My Health opens as it was.
export const showByProblem = async (id: string): Promise<void> => {
  await fresh();
  const place = state.events && placeOnMap(state.events, id);
  if (!place) return go("/health");
  opened.set({ at: place.problem, all: place.all, left: place.left });
  await showProblem(place.problem, true);
};
