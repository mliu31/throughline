import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from "react";
import { useDb, useEvents } from "./lib/store.ts";
import { workspaceNames } from "./lib/text.ts";
import { lastSearch, lastView, type MapSearch, type Page, type TimelineSearch } from "./nav.ts";
import { Caret, Icon, type IconName } from "./ui/Icon.tsx";
import { Logo } from "./ui/Logo.tsx";
import { Button } from "./ui/parts.tsx";
import { openPopup, PopupHost, popupOpen, Toast } from "./ui/popup.tsx";

// My Health is one tab with three views of the same events: the map, by problem, the timeline, by date, and the kinds of care, by specialty.
const views = [{ to: "/map", name: "By Problem", icon: "map" }, { to: "/timeline", name: "By Date", icon: "timeline" }, { to: "/specialty", name: "By Specialty", icon: "clinic" }] as const;
type View = (typeof views)[number]["to"];
const pages: { to: Page; name: string; icon: IconName; views?: View[] }[] = [{ to: "/overview", name: "Overview", icon: "calendar" },
  { to: "/map", name: "My Health", icon: "map", views: views.map(({ to }) => to) }, { to: "/records", name: "Records", icon: "source" }];
// The problem picked By Problem is picked By Date, and the other way. The rest of each view comes back as it was left, and so does all of one left for By Specialty.
function ViewSwitch({ at }: { at: View }) {
  const search = useRouterState({ select: (s) => s.location.search }) as MapSearch & TimelineSearch;
  const picked = at === "/map" ? [search.problem ?? []].flat() as string[] : search.problem ? [search.problem] : [];
  const searchOf = (to: View) => {
    if (to === at) return search;
    if (to === "/specialty" || at === "/specialty") return lastSearch[to] ?? {};
    if (to === "/map") return picked.length ? { problem: picked } : {};
    const { problem: _, ...rest } = lastSearch["/timeline"] ?? {};
    return picked.length === 1 ? { ...rest, problem: picked[0] } : rest;
  };
  return <nav className="viewswitch" aria-label="View">{views.map(({ to, name, icon }) => <Link key={to} to={to} search={searchOf(to) as never} className={to === at ? "on" : undefined} activeProps={{}} aria-current={to === at ? "page" : undefined}><Icon name={icon} size={16} />{name}</Link>)}</nav>;
}
// The buttons beside each page's title, and the line about a refresh. Each area draws its own.
const GatherBanner = lazy(async () => ({ default: (await import("./areas/connect/GatherBanner.tsx")).GatherBanner as ComponentType }));
const actions: Partial<Record<Page, ComponentType>> = {
  "/map": lazy(async () => ({ default: (await import("./areas/map/MapPage.tsx")).MapActions as ComponentType })), "/timeline": lazy(async () => ({ default: (await import("./areas/timeline/TimelinePage.tsx")).TimelineActions as ComponentType })),
  "/records": lazy(async () => ({ default: (await import("./areas/records/RecordsPage.tsx")).RecordsActions as ComponentType })) };

// The mark: one line that loops once and carries on. On the sidebar it is drawn bare, and `public/mark.svg` is the same line on a tile.
const Mark = () => <Logo />;

export function Shell() {
  // What the records add up to is worked out as soon as the app opens, so the Overview and My Health are ready when they are pressed.
  useEvents();
  // The title and everything else about the page come from the page that is drawn, so they turn in the same moment as what is under them.
  // The address turns first, when the link is pressed: only the sidebar goes by that, so a press is answered at once.
  const db = useDb(), going = useRouterState({ select: (s) => s.location.pathname }), drawn = useRouterState({ select: (s) => s.matches.at(-1) }), location = { pathname: drawn?.pathname ?? going, search: drawn?.search ?? {} };
  const pageAt = (path: string) => pages.find(({ to, views: shown }) => (shown ?? [to]).includes(path as View)), at = location.pathname as Page, page = pageAt(at);
  const [drawer, setDrawer] = useState(false), toggle = useRef<HTMLButtonElement>(null), nav = useRef<HTMLElement>(null);
  // Pressing the sidebar's edge folds it down to its icons and opens it again, and it stays as it was left. That is how the app looks, and nothing about the patient.
  const [folded, setFolded] = useState(() => { try { return localStorage.getItem("sidebar") === "folded"; } catch { return false; } });
  useEffect(() => { document.body.classList.toggle("folded", folded); try { localStorage.setItem("sidebar", folded ? "folded" : "open"); } catch { /* it is kept for this visit only */ } }, [folded]);
  if (page) (lastSearch as Record<string, unknown>)[at] = location.search;
  if (page?.views) lastView.health = at as View;
  useEffect(() => { document.body.classList.toggle("drawer", drawer); }, [drawer]);
  useEffect(() => setDrawer(false), [location.pathname]);
  useEffect(() => {
    if (!drawer) return;
    nav.current?.querySelector<HTMLElement>(".navitem.on")?.focus();
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape" && !popupOpen()) { setDrawer(false); toggle.current?.focus(); } };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [drawer]);
  const workspace = workspaceNames[db.workspace] + " workspace", names = db.patient.trim().split(/\s+/), initials = [...new Set([names[0], names.at(-1)])].map((name) => name?.[0]).join(""), Actions = page && actions[at];
  const item = ({ to: own, name, icon, views: shown }: (typeof pages)[number]) => { const on = own === (going === "/report" ? "/map" : pageAt(going)?.to), to = shown ? lastView.health : own;
    return <Link key={own} to={to} search={(() => lastSearch[to] ?? {}) as never} className={"navitem" + (on ? " on" : "")} activeProps={{}} aria-current={on ? "page" : undefined} title={name}><Icon name={icon} size={17} /><span>{name}</span></Link>; };
  // Pressing the mark or the name opens Overview, and the line runs through its loop once: the name is drawn in after it and runs back out.
  const [ran, setRan] = useState(0);
  // The grip on the edge is wherever the pointer is.
  const grip = (e: { currentTarget: HTMLElement; clientY: number }) => { const box = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty("--y", Math.max(30, Math.min(box.height - 30, e.clientY - box.top)) + "px"); };
  return <>
    <aside id="sidebar" ref={nav}><Link to="/overview" className={"brand" + (ran ? " go" : "")} aria-label="Throughline, Overview" onClick={() => setRan((n) => n + 1)}><Mark key={"m" + ran} /><span>throughline</span></Link>
      <nav aria-label="Main navigation">{pages.map(item)}</nav>
      <div className="asidebottom"><button type="button" className="profile" aria-label={db.patient + ", " + workspace} onClick={() => openPopup("workspace", {})}><span className="avatar">{initials}</span><span><b>{db.patient}</b><small>{workspace}</small></span><Caret /></button></div></aside>
    <button type="button" className="edge" aria-controls="sidebar" aria-expanded={!folded} aria-label={folded ? "Show the Sidebar" : "Hide the Sidebar"} onClick={() => setFolded((was) => !was)} onPointerMove={grip}><span><Icon name="next" size={13} /></span></button>
    <button type="button" className="navscrim" tabIndex={-1} aria-label="Close navigation" onClick={() => setDrawer(false)} />
    <div className="main">
      <header className="mobilebar"><div><button type="button" ref={toggle} className="iconbtn" aria-controls="sidebar" aria-expanded={drawer} aria-label="Navigation" onClick={() => setDrawer((was) => !was)}><Icon name="menu" size={20} /></button><Link to="/overview" className="mobilewordmark" aria-label="Throughline, Overview">throughline</Link></div>
        <button type="button" className="workspacelink" onClick={() => openPopup("workspace", {})}>{workspace}</button></header>{!db.demo && <Suspense fallback={null}><GatherBanner /></Suspense>}
      <main className={at === "/overview" ? "fit" : at === "/map" ? undefined : "reading"}>{page && <div className="pageheading"><h1>{page.name}</h1>{page.views ? <Button icon="plus" onPress={() => openPopup("entry", {})}>Add Entry</Button> : <Suspense fallback={null}>{Actions && <Actions />}</Suspense>}</div>}
        {page?.views && <div className="pagebar"><ViewSwitch at={at as View} /><Suspense fallback={null}>{Actions && <Actions />}</Suspense></div>}<Outlet /></main></div>
    <PopupHost /><Toast />
  </>;
}
