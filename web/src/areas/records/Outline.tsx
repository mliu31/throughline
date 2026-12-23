import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { titleCase } from "../../../../shared/words.js";
import { shown } from "../../lib/text.ts";
import { Icon } from "../../ui/Icon.tsx";
import { outlined } from "./kept.ts";
import type { System } from "./received.ts";

// The outline follows the headings on the page. A health system's name goes to it. Its arrow, or its name once you are there, opens its list.
export function Outline({ systems, page }: { systems: System[]; page: RefObject<HTMLElement | null> }) {
  const nav = useRef<HTMLElement>(null), open = outlined.use(), [at, setAt] = useState(-1);
  // The end of the page cannot scroll far enough to tell its last sections apart, so the one that was clicked counts.
  const clicked = useRef(-1);
  const parts = useCallback(() => [...page.current?.querySelectorAll(".records-source, .apicall") ?? []], [page]);
  const follow = useCallback(() => {
    if (!nav.current?.offsetParent) return;
    const all = parts(), atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    if (!atEnd) clicked.current = -1;
    setAt(atEnd ? all[clicked.current] ? clicked.current : all.length - 1 : Math.max(0, all.findLastIndex((part) => part.getBoundingClientRect().top <= 90)));
  }, [parts]);
  useEffect(() => {
    window.addEventListener("scroll", follow, { passive: true });
    window.addEventListener("resize", follow);
    return () => { window.removeEventListener("scroll", follow); window.removeEventListener("resize", follow); };
  }, [follow]);
  useLayoutEffect(follow, [follow, systems]);
  // A long outline scrolls by itself, without moving the page.
  useLayoutEffect(() => {
    const box = nav.current, current = box?.querySelector<HTMLElement>("[aria-current]");
    if (box && current) box.scrollTop = (current.offsetParent ? current : current.closest<HTMLElement>(".outline > ul > li")!).offsetTop - box.clientHeight / 2;
  }, [at, systems]);

  type Head = { key: string; here: boolean };
  const press = (i: number, head?: Head) => {
    const from = window.scrollY;
    clicked.current = i;
    parts()[i]?.scrollIntoView();
    follow();
    // A press on the highlighted health system opens its list. It closes the list only when there was nowhere to scroll.
    if (head?.here && (!open.has(head.key) || Math.abs(window.scrollY - from) < 2)) outlined.toggle(head.key);
  };
  const link = (i: number, title: string, head?: Head) => <button type="button" data-act="outline" aria-current={i === at ? "true" : undefined} onClick={() => press(i, head)}>{shown(title)}</button>;
  // Counts the headings in the order they are on the page.
  let next = 0, heading = "", last = "";
  return <nav ref={nav} className="outline" aria-label="Sources"><h2>Sources</h2><ul>{systems.map(({ key, title, year, groups }) => {
    const i = next, rows = groups.flatMap((group) => group.rows), isOpen = open.has(key);
    next += 1 + rows.length;
    // The list is in the order the person was last at each place, so a year heads the first place of that year. What has no date is set apart with no year.
    const turned = year !== last && <li key={"year " + key} className="outline-year" aria-hidden={!year || undefined}>{year}</li>;
    last = year;
    if (!rows.length) return [turned, <li key={key}>{link(i, title)}</li>];
    return [turned, <li key={key} className={isOpen ? "open" : undefined}>
      <div className="outline-system">{link(i, title, { key, here: at >= i && at < next })}
        <button type="button" aria-expanded={isOpen} aria-label={"Sections in " + shown(title)} onClick={() => outlined.toggle(key)}><Icon name="next" size={12} /></button></div>
      <ul>{rows.map((row, n) => {
        const named = row.group && row.group !== heading;
        heading = row.group;
        return [named && <li key={"group " + row.id} className="outline-group">{shown(titleCase(row.group))}</li>, <li key={row.id}>{link(i + 1 + n, row.title)}</li>];
      })}</ul>
    </li>];
  })}</ul></nav>;
}
