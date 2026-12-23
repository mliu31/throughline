import { useEffect, useRef, useState } from "react";
import { titleCase } from "../../../../shared/words.js";
import { shown } from "../../lib/text.ts";
import type { EventProblem } from "../../lib/types.ts";
import { Caret } from "../../ui/Icon.tsx";
import { Button } from "../../ui/parts.tsx";
import { openPopup } from "../../ui/popup.tsx";
import { foundWords, guessWords, isGuess, namedLike } from "./words.ts";

// Which problems the map shows. It stays open while several are ticked, and closes on a press anywhere else. A long list filters as you type.
export function Picker({ problems, selected, only, onChange }: { problems: EventProblem[]; selected: string[]; only: string; onChange: (selected: string[]) => void }) {
  const [open, setOpen] = useState(false), [typed, setTyped] = useState(""), box = useRef<HTMLDetailsElement>(null), find = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setTyped("");
    if (!open) return;
    // On a phone, the keyboard would cover the list.
    if (matchMedia("(pointer: fine)").matches) find.current?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const one = problems.find((p) => p.id === only), value = one ? titleCase(one.title) : selected.length ? selected.length + " Problems" : "All Problems";
  const tick = (id: string) => { const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]; onChange(next.length === problems.length && next.length > 1 ? [] : next); };
  const listed = problems.filter((p) => namedLike(p.title, typed)), own = listed.filter((p) => !p.found), found = listed.filter((p) => p.found && !isGuess(p)), guesses = listed.filter(isGuess);
  const row = (p: EventProblem) => <label key={p.id}><input type="checkbox" checked={selected.includes(p.id) || problems.length === 1} onChange={() => tick(p.id)} /><span>{shown(titleCase(p.title))}{p.resolvedOn && <> <small>Resolved</small></>}</span></label>;
  return <details className="picker" data-picker="main" ref={box} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}
    onKeyDown={(e) => { if (e.key !== "Escape" || !open) return; e.stopPropagation(); setOpen(false); box.current?.querySelector("summary")?.focus(); }}>
    <summary aria-label={one ? undefined : "Problems on the map, " + value}>{one && <span>{isGuess(one) ? guessWords : one.found ? foundWords : "My Problems"}</span>}<strong>{shown(value)}</strong><Caret /></summary><div className="pickerlist">
      {problems.length > 8 && <input ref={find} type="text" aria-label="Find a Problem" placeholder="Find a Problem" autoComplete="off" maxLength={140} value={typed} onChange={(e) => { setTyped(e.target.value); list.current?.scrollTo(0, 0); }}
        onKeyDown={(e) => { if (e.key === "Enter" && typed.trim() && listed[0]) tick(listed[0].id); }} />}
      <div ref={list}>{problems.length > 1 && !typed.trim() && <label><input type="checkbox" checked={!selected.length} onChange={() => onChange([])} /><span>All Problems</span></label>}
        {own.map(row)}{found.length > 0 && <h3>{foundWords}</h3>}{found.map(row)}{guesses.length > 0 && <h3>{guessWords}</h3>}{guesses.map(row)}</div>
      <Button look="textbtn" icon="plus" onPress={() => openPopup("entry", { kind: "problem" })}>Add New Problem</Button></div></details>;
}
