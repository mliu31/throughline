import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Button as AriaButton, ComboBox as AriaComboBox, ComboBoxStateContext, Input as AriaInput, ListBox, ListBoxItem, Popover, type Key } from "react-aria-components";
import { titleCase } from "../../../shared/words.js";
import { useDb } from "../lib/store.ts";
import { shown } from "../lib/text.ts";
import { Caret, Icon } from "./Icon.tsx";
import { clearFailure, failure, FormError } from "./popup.tsx";

// A button that turns off while it works lets go of the keyboard, and Escape would no longer reach the popup. The popup takes it
// meanwhile, and gives it back if the button is still there.
export function useKeepKeyboard(inside: RefObject<HTMLElement | null>, busy: boolean) {
  const from = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const at = document.activeElement as HTMLElement | null, popup = inside.current?.closest<HTMLElement>(".dialog");
    if (busy && (!at || at === document.body || at.matches(":disabled"))) { from.current = at; popup?.focus({ preventScroll: true }); }
    if (!busy) { if (at && at === popup) from.current?.focus({ preventScroll: true }); from.current = null; }
  }, [inside, busy]);
}
export type Values = Record<string, string>;
// A form with its button and its own error line. `onSubmit` gets what was typed, by name. Throw to say what went wrong and keep it open.
export function Form({ name, submit, onSubmit, children, beforeSubmit, className }:
  { name: string; submit: string; onSubmit: (values: Values, form: HTMLFormElement) => unknown; children: ReactNode; beforeSubmit?: ReactNode; className?: string }) {
  const [busy, setBusy] = useState(false), box = useRef<HTMLFormElement>(null);
  useKeepKeyboard(box, busy);
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    const form = e.currentTarget;
    clearFailure();
    setBusy(true);
    try { await onSubmit(Object.fromEntries(new FormData(form)) as Values, form); } catch (error) { failure(error); } finally { setBusy(false); }
  };
  return <form ref={box} data-form={name} className={className} onSubmit={send}>{children}
    <div className="formsubmit"><FormError />{beforeSubmit}<button className="btn primary" type="submit" disabled={busy} aria-busy={busy || undefined}>{submit}</button></div></form>;
}
export const Field = ({ label, children }: { label: string; children: ReactNode }) => <label>{shown(label)}{children}</label>;
// What a person edits is kept exactly as it is: never pass it through shown().
export const Input = ({ name, value = "", type = "text", required = true, ...rest }: Omit<ComponentPropsWithoutRef<"input">, "value" | "defaultValue"> & { name: string; value?: string }) =>
  <input name={name} type={type} defaultValue={value} required={required} {...rest} />;
// Grows with its words instead of scrolling.
export function TextArea({ name, value = "", required = true, ...rest }: Omit<ComponentPropsWithoutRef<"textarea">, "defaultValue" | "value"> & { name: string; value?: string }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const grow = () => { const el = box.current; if (!el || CSS.supports("field-sizing", "content")) return; el.style.height = "auto"; el.style.height = el.scrollHeight + el.offsetHeight - el.clientHeight + "px"; };
  useLayoutEffect(grow, []);
  // A value changed from outside goes in the box, unless the person has typed something its owner does not hold.
  const held = useRef(value);
  useLayoutEffect(() => {
    const el = box.current!, plain = (text: string) => text.replace(/\r\n?/g, "\n"), before = plain(held.current);
    held.current = value;
    if (el.value === plain(value) || el.value !== before) return;
    const { selectionStart, selectionEnd } = el;
    el.value = value;
    if (document.activeElement === el) el.setSelectionRange(selectionStart, selectionEnd);
    grow();
  }, [value]);
  return <textarea ref={box} name={name} defaultValue={value} required={required} {...rest} onInput={(e) => { grow(); rest.onInput?.(e); }} />;
}

export interface Choice { id: string; title: string }
const measure = document.createElement("canvas").getContext("2d")!;
// A closed dropdown shows its chosen name whole when it fits, else cut at a word with "…", never mid-letter by the box.
function fitted(select: HTMLSelectElement, full: string) {
  const cs = getComputedStyle(select);
  if (!select.clientWidth || cs.getPropertyValue("field-sizing") === "content") return full;
  measure.font = cs.font;
  const room = parseFloat(cs.width) - (cs.boxSizing === "border-box" ? [cs.borderLeftWidth, cs.borderRightWidth, cs.paddingLeft, cs.paddingRight].reduce((sum, side) => sum + parseFloat(side), 0) : 0);
  if (measure.measureText(full).width <= room + 1) return full;
  const fits = (text: string) => measure.measureText(text + "…").width <= room, words = full.split(/(?=\s)|(?<=\/)(?=\S)/);
  while (words.length > 1 && !fits(words.join(""))) words.pop();
  let kept = words.join("");
  if (!fits(kept) || (full.includes("\u2003") && !kept.trim().includes("\u2003"))) for (kept = full; kept.length > 1 && !fits(kept);) kept = kept.slice(0, -1);
  return kept.replace(/[\s,;:(/–-]+$/, "") + "…";
}
export interface Group { label: string; choices: Choice[] }
// Every plain dropdown. Open, it shows each name whole. `groups` are more choices, each under its own heading. Give `value` and `onChange` to control it, or `first` to leave it to its form.
export function Select({ choices, groups = [], value, first, onChange, ...rest }: Omit<ComponentPropsWithoutRef<"select">, "onChange" | "value" | "defaultValue"> & { choices: Choice[]; groups?: Group[]; value?: string; first?: string; onChange?: (value: string) => void }) {
  const box = useRef<HTMLSelectElement>(null), [own, setOwn] = useState(first ?? choices[0]?.id ?? ""), [open, setOpen] = useState(false), [short, setShort] = useState("");
  const now = value ?? own, full = shown(([...choices, ...groups.flatMap((group) => group.choices)].find(({ id }) => id === now) ?? choices[0])?.title ?? "");
  const fit = useCallback(() => { if (box.current) setShort(fitted(box.current, full)); }, [full]);
  useLayoutEffect(() => {
    fit();
    const watcher = new ResizeObserver(fit);
    // Its own width too: a row of boxes can settle without its parent changing size.
    if (box.current) watcher.observe(box.current);
    if (box.current?.parentElement) watcher.observe(box.current.parentElement);
    void document.fonts?.ready.then(fit);
    return () => watcher.disconnect();
  }, [fit]);
  const option = ({ id, title }: Choice) => <option key={id} value={id}>{!open && id === now && short ? short : shown(title)}</option>;
  return <select ref={box} {...rest} value={now} title={!open && short !== full ? full : undefined}
    onPointerDown={() => setOpen((was) => !was)} onKeyDown={(e) => setOpen(!["Escape", "Enter", "Tab"].includes(e.key))} onBlur={() => setOpen(false)}
    onChange={(e) => { setOpen(false); setOwn(e.target.value); onChange?.(e.target.value); }}>
    {choices.map(option)}{groups.map((group) => group.choices.length > 0 && <optgroup key={group.label} label={shown(group.label)}>{group.choices.map(option)}</optgroup>)}</select>;
}

export interface Option { name: string; detail?: string }
const plain = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// The one searchable list: what the person already has, filtered as they type, plus "Add … as a new …". Opening it shows everything.
// `add` is the word for a new one ("place"); leave it out when only what is listed will do. `onPick` hears a choice, `onChange` every letter.
export function ComboBox({ label, hideLabel, id, name, value, onChange, onPick, options, add, blank, blankNew = blank, matches, maxLength, required, autoFocus, children }: {
  label: string; hideLabel?: boolean; id?: string; name?: string; value: string; onChange: (text: string) => void; onPick?: (text: string, isNew: boolean) => void; options: Option[]; add?: string; blank?: string; blankNew?: string; maxLength?: number;
  matches?: (typed: string, option: Option) => boolean; required?: boolean; autoFocus?: boolean; children?: ReactNode;
}) {
  const [narrowing, setNarrowing] = useState(false), [naming, setNaming] = useState(false), box = useRef<HTMLInputElement>(null), typed = value.trim();
  const found = narrowing && typed ? options.filter((option) => plain(option.name).includes(plain(typed)) || matches?.(typed, option)) : options;
  const fresh = !!typed && !options.some((option) => option.name.toLowerCase() === typed.toLowerCase());
  const items: (Option & { id: string; add?: boolean })[] = [...found.map((option) => ({ ...option, id: "has " + option.name })), ...(add ? [{ id: "add", name: fresh ? typed : "", add: true }] : [])];
  const pick = (key: Key | null) => {
    const item = items.find(({ id }) => id === key);
    if (!item) return;
    setNarrowing(false);
    // "Add a new place" empties the box for the new name, and the list then offers to add whatever is typed.
    if (item.add && !item.name) { onChange(""); setNarrowing(true); setNaming(true); box.current?.focus(); return; }
    onChange(item.name);
    onPick?.(item.name, !!item.add);
  };
  return <AriaComboBox id={id} aria-label={label} items={items} inputValue={value} allowsCustomValue menuTrigger="focus" allowsEmptyCollection={false} isRequired={required} autoFocus={autoFocus}
    onInputChange={(text) => { if (text === value) return; setNarrowing(true); onChange(text); }} onSelectionChange={pick} onOpenChange={(open) => { if (!open) setNarrowing(false); }}>
    {!hideLabel && <span className="picklabel">{shown(label)}</span>}
    <PickBox><AriaInput ref={box} name={name} placeholder={naming ? blankNew : blank} title={value} maxLength={maxLength} autoComplete="off" />{children}<AriaButton className="vf-pickopen"><Caret /></AriaButton></PickBox>
    <Popover className="pickpop" offset={4} placement="bottom start"><ListBox className="vf-picklist">{(item: (typeof items)[number]) =>
      <ListBoxItem id={item.id} textValue={item.name} aria-label={item.name ? undefined : "Add a new " + add} className={item.add ? "add" : ""}>
        {item.add ? <><Icon name="plus" size={14} />{item.name ? <span>Add <strong>{item.name}</strong> as a new {add}</span> : <span>Add a new {add}</span>}</> : <><span>{shown(item.name)}</span>{item.detail && <small>{shown(item.detail)}</small>}</>}
      </ListBoxItem>}</ListBox></Popover>
  </AriaComboBox>;
}

// The box of a searchable list, and how its keys work. One choice is always marked, and Enter takes it: the one already in the box, else the
// first. Tab keeps what was typed. The arrows go round from one end to the other.
function PickBox({ children }: { children: ReactNode }) {
  const state = useContext(ComboBoxStateContext), isOpen = !!state?.isOpen;
  useEffect(() => {
    if (!state?.isOpen) return;
    // React Aria clears the mark after every letter, so it is put back once that is done.
    const later = requestAnimationFrame(() => {
      const { selectionManager: marks, collection, inputValue } = state;
      if (marks.focusedKey !== null) return;
      const keys = [...collection.getKeys()], now = inputValue.trim().toLowerCase();
      marks.setFocusedKey(keys.find((key) => key !== "add" && collection.getItem(key)?.textValue.toLowerCase() === now) ?? keys[0] ?? null);
    });
    return () => cancelAnimationFrame(later);
  });
  // Going into a box by Tab can scroll the page to it, and a scroll closes the list it has just opened. No person closes one that fast.
  const opened = useRef(0);
  useEffect(() => {
    if (isOpen) { opened.current = performance.now(); return; }
    const soon = opened.current && performance.now() - opened.current < 150;
    opened.current = 0;
    if (soon && state?.isFocused) state.open(null, "focus");
  }, [isOpen]); // eslint-disable-line
  const keys = (e: KeyboardEvent) => {
    if (!state?.isOpen) return;
    const { selectionManager: marks, collection } = state, all = [...collection.getKeys()], at = marks.focusedKey;
    if (e.key === "Tab") marks.setFocusedKey(null);
    const to = e.key === "ArrowDown" && at === all.at(-1) ? all[0] : e.key === "ArrowUp" && at === all[0] ? all.at(-1) : undefined;
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    marks.setFocusedKey(to);
  };
  // Going into the box opens its list. So does pressing the box, or its label, when it is already there.
  return <div className="vf-pick" onKeyDownCapture={keys} onClick={(e) => { if (e.target instanceof HTMLInputElement && !state?.isOpen) state?.open(null, "focus"); }}>{children}</div>;
}

// Where a file came from: a source in the list, or a new one named here. Its form sends `site` and `siteName`.
export function SourceField({ chosen = "", own = false, label = "Hospital or clinic it came from", first = own ? { id: "scan", title: "The hospital named on each scan" } : { id: "", title: "Choose one" }, except, existing = false, onChange }:
  { chosen?: string; own?: boolean; label?: string; first?: Choice; except?: string; existing?: boolean; onChange?: (site: string) => void }) {
  const { sources } = useDb(), listed = Object.entries(sources).filter(([id]) => id !== except);
  const [site, setSite] = useState(!listed.length && !first.id && !existing ? "new" : chosen || first.id);
  return <div className="sourcepick"><Field label={label}><Select name="site" required value={site} onChange={(now) => { setSite(now); onChange?.(now); }}
    choices={[first, ...listed.map(([id, source]) => ({ id, title: titleCase(source.name) })), ...(existing ? [] : [{ id: "new", title: "Add a new source…" }])]} /></Field>
    {!existing && <div className="newsource"><Field label="Name of the new source"><Input name="siteName" required={false} /></Field></div>}</div>;
}
