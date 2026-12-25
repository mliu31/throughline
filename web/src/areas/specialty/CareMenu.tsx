import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Popover } from "react-aria-components";
import { shown } from "../../lib/text.ts";
import { Icon } from "../../ui/Icon.tsx";
import { offered, type Care } from "./care.ts";

// Find a kind of care by typing, or add one in the patient's own words. The one already chosen is checked, and pressing it takes it back.
// `start` opens it under the left end of what was pressed.
export function CareMenu({ button, groups, now, onPick, onClose, start = false }: { button: RefObject<HTMLButtonElement | null>; groups: Care[]; now: string; onPick: (name: string) => Promise<void>; onClose: () => void; start?: boolean }) {
  const names = useId(), [text, setText] = useState(""), [active, setActive] = useState(-1), [busy, setBusy] = useState(false), [error, setError] = useState(""), box = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null);
  // Eight from the edge of the page, not from under its scroll bar.
  const items = offered(groups, text), [edge] = useState(() => 8 + innerWidth - document.documentElement.clientWidth);
  useLayoutEffect(() => box.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => { list.current?.children[active]?.scrollIntoView({ block: "nearest" }); }, [active]);
  const choose = async (row: (typeof items)[number] | undefined) => {
    if (!row || busy) return;
    setBusy(true);
    try { await onPick(row.name === now ? "" : row.name); } catch (trouble) { setBusy(false); setError((trouble as Error).message); return; }
    onClose();
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step && !["Enter", "Tab", "Escape"].includes(e.key) || e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    if (step) { if (items.length) setActive(active < 0 && step < 0 ? items.length - 1 : (active + step + items.length) % items.length); }
    else if (e.key === "Enter") void choose(items[active]);
    else if (!busy) onClose();
  };
  return <Popover className="tagmenu" triggerRef={button} isOpen placement={start ? "bottom start" : "bottom end"} offset={4} containerPadding={edge} aria-label="Add Specialty" onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <input ref={box} type="text" role="combobox" aria-expanded aria-controls={names} aria-label="Specialty" aria-activedescendant={active < 0 ? undefined : names + active} aria-busy={busy || undefined} readOnly={busy}
      maxLength={60} autoComplete="off" placeholder="Find a Specialty" value={text} onKeyDown={keys} onChange={(e) => { setText(e.target.value); setActive(e.target.value.trim() ? 0 : -1); setError(""); }} />
    <p className="error" role="alert">{error}</p>
    <ul ref={list} className="vf-picklist" id={names} role="listbox" aria-label="Specialties" onMouseDown={(e) => e.preventDefault()}>
      {items.map((row, i) => <li key={row.add ? "add" : row.name} id={names + i} role="option" aria-selected={i === active} className={row.add ? "add" : undefined} onPointerMove={() => setActive(i)} onClick={() => choose(row)}>
        {row.add ? <><Icon name="plus" size={15} /><span>Add New Specialty</span></> : <><span>{shown(row.name)}</span>{row.name === now && <Icon name="check" size={15} />}</>}</li>)}</ul>
  </Popover>;
}
