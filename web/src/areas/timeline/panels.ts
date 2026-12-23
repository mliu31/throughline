import { useCallback, useSyncExternalStore } from "react";
import { api } from "../../lib/api.ts";
import { loadEvents, makeMemory, reload } from "../../lib/store.ts";
import { closePopup, note } from "../../ui/popup.tsx";

// How many of the records with no visit are drawn. The rest wait behind a button.
export const looseAtOnce = 30, looseMost = makeMemory(looseAtOnce);
// The button under a list that is cut short. It says so when the next press shows all of it.
export const moreLabel = (all: number, next: number) => all <= next ? "Expand all " + all.toLocaleString("en-US") : "Show More";
// Which entries and lists are open. They stay that way while the records reload or another page is open.
const opened = new Set<string>(), heard = new Map<string, Set<() => void>>();
export function setPanel(id: string, open: boolean) {
  if (opened.has(id) === open) return;
  if (open) opened.add(id); else opened.delete(id);
  for (const listener of heard.get(id) || []) listener();
}
// Each visit hears only about itself, so opening one never draws the others.
export function usePanel(id: string): boolean {
  const subscribe = useCallback((listener: () => void) => {
    const all = heard.get(id) || new Set();
    heard.set(id, all.add(listener));
    return () => { all.delete(listener); if (!all.size && heard.get(id) === all) heard.delete(id); };
  }, [id]);
  return useSyncExternalStore(subscribe, () => opened.has(id));
}
// The list of records with no visit, and the fold a long list of one kind sits in.
export const looseId = "unlinked", batchId = (of: string, label: string) => "batch-" + of + "-" + label;

// Places on the page that something elsewhere can move to: each visit's row, and what is inside an open one.
const makePlaces = () => {
  const places = new Map<string, HTMLElement>();
  return { get: (id: string) => places.get(id), mark: (id: string) => (el: HTMLElement | null) => { if (el) places.set(id, el); return () => { if (places.get(id) === el) places.delete(id); }; } };
};
export const rows = makePlaces(), insides = makePlaces();
export function focusRow(id: string, block?: ScrollLogicalPosition) {
  const row = rows.get(id);
  row?.focus({ preventScroll: true });
  if (block) row?.scrollIntoView({ block });
}
export function showAllRecords(visitId: string) { setPanel("all-" + visitId, true); requestAnimationFrame(() => focusRow("all-" + visitId, "nearest")); }

let workspace = "";
export function changedWorkspace(open: string): boolean {
  const other = !!workspace && workspace !== open;
  workspace = open;
  if (other) { for (const id of [...opened]) setPanel(id, false); looseMost.set(looseAtOnce); }
  return other;
}

// An entry to turn to on this page, from a dot in the picture or after linking. With `records`, those rows are shown and marked instead,
// wherever they are when no entry is named.
export const seeking = makeMemory<{ id: string; records: string[] } | null>(null);
// The entries are made of the events, so both come back before the page turns to where a record went.
const again = async () => { await reload(); await loadEvents(); };
// Puts records under a visit, or with no visit, back where the hospital had them. Then the page shows where they are now.
// `copies` has the other saves of the same file. They go along, and nobody is told a file was linked three times.
export async function linkRecords(visitId: string, records: string[], copies: Map<string, string[]>, homeOf?: (id: string) => string) {
  let done = 0;
  try { for (const record of records) { for (const recordId of copies.get(record) || [record]) await api("visit-placement", { recordId, visitId: homeOf ? homeOf(recordId) : visitId }); done++; } }
  catch (error) { await again(); if (!done) throw error; throw Error(done + " of " + records.length + " linked. " + (error as Error).message); }
  closePopup();
  await again();
  seeking.set({ id: visitId, records });
  note(!visitId ? "Back where the hospital had it." : records.length === 1 ? "Linked to this visit." : records.length + " records linked to this visit.");
}
