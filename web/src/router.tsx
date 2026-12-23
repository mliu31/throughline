import { createRootRoute, createRoute, createRouter, lazyRouteComponent, redirect, type ErrorComponentProps } from "@tanstack/react-router";
import type { MapSearch, RecordsSearch, ReportSearch, SpecialtySearch, TimelineSearch } from "./nav.ts";
import { Shell } from "./Shell.tsx";

type Raw = Record<string, unknown>;
const word = (value: unknown) => typeof value === "string" && value ? value : undefined;
const words = <K extends string>(raw: Raw, keys: readonly K[]) => Object.fromEntries(keys.flatMap((key) => { const value = word(raw[key]); return value ? [[key, value]] : []; })) as { [P in K]?: string };

const root = createRootRoute({ component: Shell, notFoundComponent: () => null });
const home = createRoute({ getParentRoute: () => root, path: "/", beforeLoad: () => { throw redirect({ to: "/overview", replace: true }); } });
const map = createRoute({ getParentRoute: () => root, path: "/map", component: lazyRouteComponent(() => import("./areas/map/MapPage.tsx"), "MapPage"), validateSearch: (raw: Raw): MapSearch => ({
  ...([raw.problem].flat().filter(word).length ? { problem: [raw.problem].flat().filter(word) as string[] } : {}), ...(raw.all === "true" || raw.all === true ? { all: true } : {}) }) });
const timeline = createRoute({ getParentRoute: () => root, path: "/timeline", component: lazyRouteComponent(() => import("./areas/timeline/TimelinePage.tsx"), "TimelinePage"), validateSearch: (raw: Raw): TimelineSearch => words(raw, ["dates", "from", "to", "problem", "source", "kind", "group"]) });
const specialty = createRoute({ getParentRoute: () => root, path: "/specialty", component: lazyRouteComponent(() => import("./areas/specialty/SpecialtyPage.tsx"), "SpecialtyPage"), validateSearch: (raw: Raw): SpecialtySearch => words(raw, ["care"]) });
// Where the journal and the briefs used to be. Entries are on the Timeline, and a report is made from its problem on the map.
const journal = createRoute({ getParentRoute: () => root, path: "/journal", beforeLoad: () => { throw redirect({ to: "/timeline", replace: true }); } });
const briefs = createRoute({ getParentRoute: () => root, path: "/briefs", beforeLoad: () => { throw redirect({ to: "/map", replace: true }); } });
const report = createRoute({ getParentRoute: () => root, path: "/report", component: lazyRouteComponent(() => import("./areas/report/ReportPage.tsx"), "ReportPage"), validateSearch: (raw: Raw): ReportSearch => words(raw, ["problem"]) });
const records = createRoute({ getParentRoute: () => root, path: "/records", component: lazyRouteComponent(() => import("./areas/records/RecordsPage.tsx"), "RecordsPage"), validateSearch: (raw: Raw): RecordsSearch => words(raw, ["source"]) });
const overview = createRoute({ getParentRoute: () => root, path: "/overview", component: lazyRouteComponent(() => import("./areas/overview/Overview.tsx"), "OverviewPage") });
// Where the year used to be. The Overview shows the last twelve months, all year.
const wrapped = createRoute({ getParentRoute: () => root, path: "/wrapped", beforeLoad: () => { throw redirect({ to: "/overview", replace: true }); } });

const Broken = ({ error }: ErrorComponentProps): any => { console.error(error); return <section className="listcard"><h2>This Page Didn’t Open</h2><button type="button" className="btn" onClick={() => location.reload()}>Try Again</button></section>; };
// Addresses read plainly: ?dates=2023&kind=visit. A list is the same name more than once.
const parseSearch = (text: string) => { const out: Record<string, string | string[]> = {}; for (const [key, value] of new URLSearchParams(text)) out[key] = key in out ? [out[key]!, value].flat() : value; return out; };
const stringifySearch = (search: Raw) => {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) for (const one of [value].flat()) if (one !== undefined && one !== "" && one !== false) out.append(key, String(one));
  return out.size ? "?" + out : "";
};
export const router = createRouter({ routeTree: root.addChildren([home, overview, map, timeline, specialty, journal, briefs, report, records, wrapped]), basepath: import.meta.env.BASE_URL, scrollRestoration: true, defaultPreload: "intent", defaultErrorComponent: Broken, parseSearch, stringifySearch });
declare module "@tanstack/react-router" { interface Register { router: typeof router } }
