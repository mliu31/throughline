import { useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { useDb } from "../../lib/store.ts";
import { fmt, shown, today } from "../../lib/text.ts";
import { ComboBox, TextArea, type Option } from "../../ui/form.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Fold } from "../../ui/parts.tsx";
import { clearFailure, failure, FormError } from "../../ui/popup.tsx";
import "./import.css";
import { matchPlace, placesOf, sameLetters } from "./matching.ts";
import { PaperPages, type Pointing } from "./PaperPages.tsx";
import { asking, changed, duplicates, missing, notes, sourceOf, type Draft, type Field, type Found, type Mark, type PageWords } from "./paperForm.ts";

const specialties: Option[] = ["Primary care", "Urgent care", "Emergency", "Orthopedics", "Physical therapy", "Cardiology", "Dermatology", "Neurology", "Gastroenterology",
  "Women's health", "Pediatrics", "Mental health", "Eye care", "Dental", "Radiology", "Lab"].map((name) => ({ name }));
const story = [
  ["complaint", "Why you went", "The pain, worry or check-up that brought you in"],
  ["diagnosis", "What they thought", "What they said it was, even if they weren’t sure"],
  ["treatment", "What they did", "Tests, medicines, advice or a follow-up"],
] as const;
const modes = [["In person", "In person"], ["Virtual", "Virtual"], ["", "Not sure"]] as const;

export interface Page { file: File; url?: string; answer: PageWords; found: Found }
// `refused` is why the last try to save this record failed, when it was saved together with others.
// The whole form. With `page`, the paper record is beside it, and every box the page filled in says so until it is checked.
export function VisitFields({ draft, change, page, refused, submit, onSubmit }: { draft: Draft; change: (next: (was: Draft) => Draft) => void; page?: Page; refused?: string; submit: string; onSubmit: () => Promise<unknown> }) {
  const db = useDb(), places = useMemo(() => placesOf(db), [db]), problems = db.nodes.filter((n) => n.kind === "problem"), { values } = draft, found = page?.found ?? {};
  const [busy, setBusy] = useState(false), [pointing, setPointing] = useState<Pointing | null>(null), [flash, setFlash] = useState<{ field: Field; look: string } | null>(null);
  const [lacks, setLacks] = useState<"title" | "date">(), [broken, setBroken] = useState(false), form = useRef<HTMLFormElement>(null);
  // Each record opens at its top, and so does the reason it was not saved. A button that is gone or off has lost the focus, so the form takes it.
  const start = () => {
    form.current!.closest(".dialog")!.scrollTop = 0;
    if (document.activeElement === document.body) form.current!.focus({ preventScroll: true });
  };
  useLayoutEffect(() => { if (page) start(); }, []); // eslint-disable-line
  useLayoutEffect(() => { if (refused) start(); }, [refused]);
  // The reason a save failed comes in over the button and pushes it down, so both are brought back into view.
  const [failures, setFailures] = useState(0), foot = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!failures) return;
    foot.current!.scrollIntoView({ block: "nearest" });
    if (document.activeElement === document.body) button.current!.focus({ preventScroll: true });
  }, [failures]);
  const set = (field: Field | "text" | "problem", value: string, mark?: Mark) => {
    if (field === lacks) setLacks(undefined);
    // A note about saving is out of date once a box the page filled in changes.
    if (field in draft.marks) clearFailure();
    change((was) => changed(was, field, value, mark));
  };
  // Going into a box, by click or by Tab, shows where on the page it came from.
  const point = (field: Field, value = values[field]) => { if (page) setPointing({ choice: sourceOf(found[field], value) }); };
  const show = (field: Field, look: string, ms: number) => { const now = { field, look }; setFlash(now); setTimeout(() => setFlash((was) => was === now ? null : was), ms); };

  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    const needs = missing(draft), box = needs && e.currentTarget.elements.namedItem(needs);
    clearFailure();
    setLacks(needs);
    if (needs) {
      show(needs, "vf-nudge", 700);
      if (box instanceof HTMLElement) { box.closest(".vf-field")!.scrollIntoView({ block: "center", behavior: "smooth" }); box.focus({ preventScroll: true }); }
      return;
    }
    setBusy(true);
    // Saving is the patient's word that what the page filled in is right.
    try { await onSubmit(); } catch (error) { failure(error); setFailures((n) => n + 1); } finally { setBusy(false); }
  };
  const box = (field: Field, label: string, control: ReactNode) =>
    <Box field={field} label={label} needs={field !== lacks ? "" : field === "title" ? "Add where you went." : "Add the date of the visit."} draft={draft} found={found} look={flash?.field === field ? flash.look : ""} onFocus={() => point(field)} control={control}
      right={() => { clearFailure(); change((was) => changed(was, field, was.values[field], "ok")); show(field, "vf-pop", 500); }}
      // Choosing one is checking it.
      pick={(value) => { set(field, value, "ok"); point(field, value); }} />;
  const same = page ? duplicates(db, values, page.answer.saved) : "", said = page ? notes(page.answer, found, broken) : "";
  const picker = (field: "title" | "specialty", label: string, rest: Omit<ComponentProps<typeof ComboBox>, "label" | "value" | "onChange">) =>
    box(field, label, <ComboBox {...rest} label={label} hideLabel id={"vf-" + field} name={field} value={values[field]} onChange={(text) => set(field, text)} onPick={(text) => { set(field, text, "ok"); point(field, text); }} />);

  return <form ref={form} tabIndex={page && -1} data-form="visit" className={"visitform" + (page ? " haspaper" : "")} noValidate onSubmit={send}>
    {refused && <p className="vf-banner warn vf-refused" role="alert">This visit could not be saved. {shown(refused)}</p>}
    {page && <PaperPages file={page.file} url={page.url} pointing={pointing} broken={broken} onBroken={() => setBroken(true)} said={!!page.answer.problem && page.answer.problem !== "wordless"} />}
    <div className="vf-main">
      {page?.answer.otherPerson && <p className="vf-banner warn"><Icon name="shield" size={15} /><span>The birth date on this page is different from yours. Only add it if it is your visit.</span></p>}
      {said && <p className="vf-banner">{page?.answer.problem !== "kept" && <Icon name="spark" size={15} />}<span>{shown(said)}</span></p>}
      {page && <div data-dupe role="status">{same && <div className="vf-banner dupe"><Icon name="copies" size={16} /><span><strong>Duplicate flagged.</strong> {shown(same)}</span></div>}</div>}
      <section className="vf-group">
        {picker("title", "Where did you go?", { options: places, add: "place", blank: "Choose or add a place", blankNew: "Name of the clinic, hospital or health system", maxLength: 140, required: true,
          matches: (typed, option) => sameLetters(typed, option.name) || !!matchPlace(typed, [option]),
          children: <span className="vf-newplace" data-newplace hidden={!values.title.trim() || places.some(({ name }) => name.toLowerCase() === values.title.trim().toLowerCase())}>New place</span> })}
        <div className="vf-row vf-when">
          {box("date", "When?", <input id="vf-date" name="date" type="date" required max={today()} value={values.date} onChange={(e) => set("date", e.target.value)} />)}
          {box("mode", "How?", <div className="vf-toggle" role="group" aria-label="How the visit happened" id="vf-mode">{modes.map(([value, label]) =>
            <button key={value} type="button" data-mode={value} aria-pressed={values.mode === value} onClick={() => { clearFailure(); set("mode", value); }}>{label}</button>)}</div>)}
        </div></section>
      <section className="vf-group"><div className="vf-row">
        {box("clinician", "Who did you see?", <input id="vf-clinician" name="clinician" maxLength={120} autoComplete="off" placeholder="Dr. Ann Lee" value={values.clinician} onChange={(e) => set("clinician", e.target.value)} />)}
        {picker("specialty", "Specialty", { options: specialties, add: "specialty", blank: "Choose or add a specialty", blankNew: "Name of the specialty", maxLength: 100, matches: (typed, option) => sameLetters(typed, option.name) })}
      </div></section>
      <section className="vf-group vf-story"><h3>What Happened</h3><ol>{story.map(([field, label, hint], i) => <li key={field}><span className="vf-step">{i + 1}</span>
        {box(field, label, <TextArea id={"vf-" + field} name={field} required={false} maxLength={2000} rows={2} placeholder={hint} value={values[field]} onInput={(e) => set(field, e.currentTarget.value)} />)}</li>)}</ol>
        <Fold className="vf-more" open={!!values.text} summary={<><Icon name="plus" size={14} /><span>Other notes</span></>}>
          <TextArea name="text" required={false} rows={3} maxLength={10000} aria-label="Other notes" placeholder="Questions you had, how you felt, what to bring next time" value={values.text} onInput={(e) => set("text", e.currentTarget.value)} /></Fold></section>
      {!!problems.length && <section className="vf-group"><h3>Part of a Problem?</h3><div className="vf-chips" role="radiogroup" aria-label="Part of a Problem?">{[{ id: "", title: "Not Linked" }, ...problems].map(({ id, title }) =>
        <label key={id} className="vf-chip"><input type="radio" name="problem" value={id} checked={values.problem === id} onChange={() => set("problem", id)} /><span>{shown(title)}</span></label>)}</div></section>}
      <div ref={foot} className="formsubmit vf-submit"><FormError /><button ref={button} className="btn primary" type="submit" disabled={busy} aria-busy={busy || undefined}>{submit}</button></div>
    </div></form>;
}

// One box: its name, the control, a button that says it is right while that is still to be checked, and what the page said about it.
function Box({ field, label, needs, draft, found, look, control, onFocus, right, pick }: { field: Field; label: string; needs: string; draft: Draft; found: Found; look: string; control: ReactNode; onFocus: () => void; right: () => void; pick: (value: string) => void }) {
  const mark = draft.marks[field], ask = asking(field, draft, found);
  return <div className={["vf-field", look].filter(Boolean).join(" ")} data-field={field} data-state={mark} onFocus={onFocus}>
    <label htmlFor={"vf-" + field}>{label}</label>{needs && <p className="error" role="alert">{needs}</p>}
    <div className="vf-control">{control}
      <button type="button" className="vf-ok" data-looksright={field} aria-label={label + " looks right"} title="Looks right" onClick={right}><Icon name="check" size={15} /></button></div>
    <div className="vf-from" data-from={field}>{ask?.unsure && <p className="vf-unsure">{ask.unsure}</p>}
      {!!ask?.choices.length && <div className="vf-choices"><p>{ask.question}</p>{ask.choices.map((choice, i) =>
        <button key={i} type="button" className="vf-choice" data-pick={field} data-val={i} aria-pressed={choice.value === draft.values[field]} onClick={() => pick(choice.value)}>
          {shown(field === "date" ? fmt(choice.value, true) : choice.value)}{choice.unsure && <> <small>hard to read</small></>}</button>)}</div>}</div></div>;
}
