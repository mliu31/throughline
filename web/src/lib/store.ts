import { useSyncExternalStore } from "react";
import { api } from "./api.ts";
import type { Events, RecordNode, State } from "./types.ts";

// The records as the server last gave them. One copy for the whole app. `reload` fetches it again after anything is saved.
export const state: { db: State | null; events: Events | null; eventsError: string } = { db: null, events: null, eventsError: "" };
let version = 0;
const listeners = new Set<() => void>();
export const changed = () => { version++; for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const useVersion = () => useSyncExternalStore(subscribe, () => version);

// Inside the app the records are always there: the shell draws nothing until the first load is done.
export function useDb(): State { useVersion(); return state.db!; }
export const db = (): State => state.db!;

let eventsFor: State | null = null, turn = 0;
export async function reload() {
  state.db = await api("state");
  changed();
  // Events follow the records. A page that shows them keeps the old ones until the new ones are here.
  if (state.events || state.eventsError) void loadEvents();
}
export async function loadEvents() {
  const mine = ++turn;
  eventsFor = state.db;
  state.eventsError = "";
  try {
    const events = await api("events");
    if (mine !== turn) return;
    state.events = events;
  } catch (error) {
    if (mine !== turn) return;
    state.eventsError = (error as Error).message;
  }
  changed();
}
// What the records add up to. Null while it is being worked out for the first time.
export function useEvents(): { events: Events | null; error: string } {
  useVersion();
  if (state.db && eventsFor === null) queueMicrotask(() => { if (eventsFor === null) void loadEvents(); });
  return { events: state.events, error: state.eventsError };
}

const byId = new WeakMap<State, Map<string, RecordNode>>();
export function nodeOf(id: string | undefined, from: State = db()): RecordNode | undefined {
  let all = byId.get(from);
  if (!all) byId.set(from, all = new Map(from.nodes.map((n) => [n.id, n])));
  return id ? all.get(id) : undefined;
}

// Something that stays while the page changes, such as what a search box held. It is gone when the app is closed.
export function makeMemory<T>(first: T) {
  let value = first;
  const heard = new Set<() => void>();
  const set = (next: T | ((was: T) => T)) => { value = typeof next === "function" ? (next as (was: T) => T)(value) : next; for (const listener of heard) listener(); };
  return { get: () => value, set, use: (): [T, typeof set] => [useSyncExternalStore((listener) => { heard.add(listener); return () => { heard.delete(listener); }; }, () => value), set] };
}
