import { db, makeMemory } from "./lib/store.ts";
import { router } from "./router.tsx";

// What each page keeps in its address, so Back works and a filtered Timeline has its own link. Nothing about the patient beyond ids:
// a browser saves every address it visits. What someone types is kept in `searched` instead.
export interface TimelineSearch { dates?: string; from?: string; to?: string; problem?: string; source?: string; kind?: string; group?: string }
export interface MapSearch { problem?: string[]; all?: boolean }
// `care` is a kind of care's id, never its words.
export interface SpecialtySearch { care?: string }
export interface RecordsSearch { source?: string }
export interface ReportSearch { problem?: string }
export interface PageSearch { "/overview": Record<string, never>; "/map": MapSearch; "/timeline": TimelineSearch; "/specialty": SpecialtySearch; "/report": ReportSearch; "/records": RecordsSearch }
export type Page = keyof PageSearch;

// Which view of My Health the tab opens: the one last seen.
export const lastView: { health: "/map" | "/timeline" | "/specialty" } = { health: "/map" };
// Each page comes back as it was left, until the app is closed.
export const lastSearch: { [P in Page]?: PageSearch[P] } = {};
export const search = <P extends Page>(page: P): PageSearch[P] => (router.state.location.pathname === page ? router.state.location.search : lastSearch[page] ?? {}) as PageSearch[P];
// What is typed in a page's search box. Kept in memory only.
export const searched = { "/timeline": makeMemory("") };
// Opens a page. Without `to` it comes back as it was left.
export const go = <P extends Page>(page: P, to?: PageSearch[P]) => {
  if (to && page in searched) searched[page as keyof typeof searched].set("");
  return router.navigate({ to: page, search: (to ?? lastSearch[page] ?? {}) as never });
};
// Changes part of the open page's address. Typing replaces it, so Back never undoes one letter at a time. With `push`, Back undoes the change.
export const setSearch = <P extends Page>(page: P, change: Partial<PageSearch[P]>, { push = false } = {}) =>
  router.navigate({ to: page, search: { ...search(page), ...change } as never, replace: !push, resetScroll: false });

// Something a page should show when it opens: records just added, or one visit. The page scrolls to it, marks it for a moment
// (.justadded), then calls arrived().
export const arriving = makeMemory<{ page: "/records" | "/timeline"; ids: string[]; at: number } | null>(null);
export const arrived = () => arriving.set(null);
export function showRecords(ids: string[]) { arriving.set({ page: "/records", ids: ids.filter(Boolean), at: Date.now() }); return go("/records", {}); }
// Clears the filters, so nothing hides the visit.
export function showVisit(id: string) { arriving.set({ page: "/timeline", ids: [id], at: Date.now() }); return go("/timeline", {}); }
// One problem in an address arrives as a word, not a list.
// The one problem picked on the map, or the only one there is, to fill in on a new entry or visit.
export const selectedProblem = () => { const all = db().nodes.filter((n) => n.kind === "problem"), problem = [search("/map").problem ?? []].flat(), one = all.length === 1 ? all.map(({ id }) => id) : problem; return one.length === 1 ? one[0]! : ""; };
