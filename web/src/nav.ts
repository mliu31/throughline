import { db, makeMemory } from "./lib/store.ts";
import { router } from "./router.tsx";

// What each page keeps in its address, so Back works and a page of its own has its own link. Nothing about the patient beyond ids:
// a browser saves every address it visits.
// My Health: `pick` is the row that is picked, a problem's id or a kind of care's, never its words. `show` is the page of its own that is open:
// the picked row's Whole Story, or Problem Suggestions.
export interface HealthSearch { pick?: string; show?: "story" | "confirm" }
export interface RecordsSearch { source?: string }
export interface ReportSearch { problem?: string }
export interface PageSearch { "/overview": Record<string, never>; "/health": HealthSearch; "/report": ReportSearch; "/records": RecordsSearch }
export type Page = keyof PageSearch;

// Each page comes back as it was left, until the app is closed.
export const lastSearch: { [P in Page]?: PageSearch[P] } = {};
export const search = <P extends Page>(page: P): PageSearch[P] => (router.state.location.pathname === page ? router.state.location.search : lastSearch[page] ?? {}) as PageSearch[P];
// A step in to a page of its own (a Whole Story, Problem Suggestions, a report) is marked in the browser's own history, so that page's Back
// knows there is somewhere it was stepped in from. A page reached any other way (a tab, a link, a typed address) has no such mark.
// A look at one thing from another tab is marked too (`visit`): the tab it is in does not come back to it later, because the person never left that tab there.
const stepped = (visit = false) => ({ state: { stepped: true, ...(visit ? { visit: true } : {}) } as never });
export const visiting = (state: unknown) => !!(state as { visit?: boolean } | undefined)?.visit;
// Opens a page. Without `to` it comes back as it was left. `step` is a step in to a page of its own.
export const go = <P extends Page>(page: P, to?: PageSearch[P], { step = false, visit = false } = {}) => router.navigate({ to: page, search: (to ?? lastSearch[page] ?? {}) as never, ...(step ? stepped(visit) : {}) });
// Changes part of the open page's address. Typing replaces it, so Back never undoes one letter at a time. With `push`, Back undoes the change.
// `step` keeps the mark of a step in on an address that is replaced.
export const setSearch = <P extends Page>(page: P, change: Partial<PageSearch[P]>, { push = false, step = false }: { push?: boolean; step?: boolean } = {}) =>
  router.navigate({ to: page, search: { ...search(page), ...change } as never, replace: !push, resetScroll: false, ...(push || step ? stepped(!push && visiting(router.state.location.state)) : {}) });

// The way back from a page of its own inside a tab: where the person stepped in from, or `home` when they came any other way, so Back
// never leaves for another tab they happened to be on before.
export const goBack = (home: () => unknown) => void ((router.state.location.state as { stepped?: boolean }).stepped && router.history.canGoBack() ? router.history.back() : home());

// Something a page should show when it opens: records just added, or one visit. The page scrolls to it, marks it for a moment
// (.justadded), then calls arrived().
export const arriving = makeMemory<{ page: "/records" | "/health"; ids: string[]; at: number } | null>(null);
export const arrived = () => arriving.set(null);
export function showRecords(ids: string[]) { arriving.set({ page: "/records", ids: ids.filter(Boolean), at: Date.now() }); return go("/records", {}); }
// One visit, or anything else that happened, opened in My Health: on its problem's Whole Story, or where everything is listed when it is on none.
// The row that was picked stays picked for the way back.
export function showVisit(id: string) { arriving.set({ page: "/health", ids: [id], at: Date.now() }); return go("/health", { ...search("/health"), show: "confirm" }, { step: true, visit: router.state.location.pathname !== "/health" }); }
// One problem's Whole Story, or the rows with that problem picked.
export const showProblem = (id: string, story = false) => go("/health", story ? { pick: id, show: "story" } : { pick: id }, { step: story });
// The one problem picked in My Health, or the only one there is, to fill in on a new entry or visit.
export const selectedProblem = () => { const all = db().nodes.filter((n) => n.kind === "problem"), pick = search("/health").pick; return all.length === 1 ? all[0]!.id : all.find(({ id }) => id === pick)?.id ?? ""; };
