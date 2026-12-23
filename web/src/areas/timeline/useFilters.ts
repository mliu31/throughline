import { useRouterState, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { search as searchOf, searched, setSearch } from "../../nav.ts";
import { router } from "../../router.tsx";
import { isFiltered, noFilters, type Filters } from "./timeline.ts";

declare module "@tanstack/history" { interface HistoryState { at?: number } }

export type Change = (change: Partial<Filters>, how?: { quiet?: boolean }) => void;
// The filters live in the address, except what is typed in Search, which no browser should save. What is picked shows at once, and the
// address follows a moment later. Each pick is a step Back can undo. Typing is not (`quiet`).
export function useFilters(): [Filters, Change] {
  const words = searched["/timeline"], [search, setWords] = words.use();
  const address = JSON.stringify({ ...noFilters, ...useSearch({ from: "/timeline" }) }), [now, setNow] = useState<Filters>(() => JSON.parse(address)), latest = useRef(now), writing = useRef(0);
  const adopt = (text: string) => { if (text === JSON.stringify(latest.current)) return; latest.current = JSON.parse(text); setNow(latest.current); };
  // Back, a link or another page changed it.
  useEffect(() => { if (!writing.current) adopt(address); }, [address]);
  const change: Change = ({ search: typed, ...part }, { quiet = false } = {}) => {
    if (typed !== undefined) { setWords(typed); if (router.state.location.state.at) void turnTo(0, { quiet: true }); }
    if (!Object.keys(part).length) return;
    setNow(latest.current = { ...latest.current, ...part });
    writing.current++;
    const { search: _, ...filters } = latest.current;
    void setSearch("/timeline", filters, { push: !quiet }).finally(() => {
      if (--writing.current || router.state.location.pathname !== "/timeline") return;
      adopt(JSON.stringify({ ...noFilters, ...router.state.location.search }));
    });
  };
  return [{ ...now, search }, change];
}

// Clear Filters sits beside the page's title, outside the page, so it reads the address itself.
export function useClear(): (() => void) | null {
  const address = useRouterState({ select: (s) => JSON.stringify(s.location.search) }), [search] = searched["/timeline"].use();
  if (!isFiltered({ ...noFilters, ...JSON.parse(address), search })) return null;
  return () => {
    searched["/timeline"].set("");
    const { search: _, group: __, ...none } = noFilters;
    void setSearch("/timeline", none, { push: true });
    document.querySelector<HTMLElement>(".timelinefilters select")?.focus({ preventScroll: true });
  };
}

// Where the open page of the list starts. It is kept with its step in the browser's history, so Back turns the page back, and it starts
// over when a filter changes. Coming back from another page of the app, the list is where it was left.
let left = { address: "", at: 0 };
export function turnTo(at: number, { quiet = false } = {}) {
  return router.navigate({ to: "/timeline", search: searchOf("/timeline") as never, state: { at } as never, replace: quiet, resetScroll: false });
}
export function usePageStart(): number {
  const at = useRouterState({ select: (s) => s.location.state.at }), key = useRouterState({ select: (s) => s.location.state.__TSR_key }), address = useRouterState({ select: (s) => s.location.pathname === "/timeline" ? s.location.searchStr : null });
  const [first] = useState(() => ({ key, at: left.address === address ? left.at : 0 })), now = at ?? (key === first.key ? first.at : 0);
  // Another page's address shows here for a moment while this one closes.
  useEffect(() => { if (address !== null) left = { address, at: now }; }, [address, now]);
  return now;
}
