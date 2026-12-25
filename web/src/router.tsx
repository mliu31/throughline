import { createRootRoute, createRoute, createRouter, lazyRouteComponent, redirect, type ErrorComponentProps } from "@tanstack/react-router";
import type { HealthSearch, RecordsSearch, ReportSearch } from "./nav.ts";
import { Shell } from "./Shell.tsx";

type Raw = Record<string, unknown>;
const word = (value: unknown) => typeof value === "string" && value ? value : undefined;
const words = <K extends string>(raw: Raw, keys: readonly K[]) => Object.fromEntries(keys.flatMap((key) => { const value = word(raw[key]); return value ? [[key, value]] : []; })) as { [P in K]?: string };

const root = createRootRoute({ component: Shell, notFoundComponent: () => null });
const home = createRoute({ getParentRoute: () => root, path: "/", beforeLoad: () => { throw redirect({ to: "/overview", replace: true }); } });
// My Health is one page. Where its three views used to be, and the journal and the briefs before them, opens it.
const health = createRoute({ getParentRoute: () => root, path: "/health", component: lazyRouteComponent(() => import("./areas/health/HealthPage.tsx"), "HealthPage"),
  validateSearch: (raw: Raw): HealthSearch => ({ ...words(raw, ["pick"]), ...(raw.show === "story" || raw.show === "confirm" ? { show: raw.show } : {}) }) });
const old = (path: string, show?: "confirm") => createRoute({ getParentRoute: () => root, path, beforeLoad: () => { throw redirect({ to: "/health", search: show ? { show } : {}, replace: true }); } });
const former = [old("/map"), old("/timeline", "confirm"), old("/specialty"), old("/journal", "confirm"), old("/briefs")];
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
export const router = createRouter({ routeTree: root.addChildren([home, overview, health, ...former, report, records, wrapped]), basepath: import.meta.env.BASE_URL, scrollRestoration: true, defaultPreload: "intent", defaultErrorComponent: Broken, parseSearch, stringifySearch });
declare module "@tanstack/react-router" { interface Register { router: typeof router } }
