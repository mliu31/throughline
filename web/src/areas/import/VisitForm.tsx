import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api.ts";
import { nodeOf, reload, useDb } from "../../lib/store.ts";
import { today } from "../../lib/text.ts";
import type { PopupProps } from "../../popups.ts";
import { selectedProblem, showRecords, showVisit } from "../../nav.ts";
import { Wait } from "../../ui/Wait.tsx";
import { IconButton } from "../../ui/parts.tsx";
import { clearFailure, closePopup, note, Popup, useOnClose } from "../../ui/popup.tsx";
import { otherFile } from "./bringing.ts";
import { placesOf } from "./matching.ts";
import { beginning, beside, blank, carried, filled, foundOn, leaving, nextToCheck, savedNote, submitLabel, unsaved, type Draft, type PageWords, type Step } from "./paperForm.ts";
import { readInTurn } from "./reading.ts";
import { fileData, readPaper } from "./server.ts";
import { VisitFields } from "./VisitFields.tsx";

// One form for a past visit. Typed in by hand, or filled in from a paper record. Anything the page filled in waits for the patient to check it.
export const VisitForm = ({ files, link }: PopupProps["visitForm"]) => files?.length ? <FromPaper files={files} /> : <ByHand link={link} />;

// The problem picked on the map is already chosen. A form with no problems to choose from sends none.
function useProblem() {
  const db = useDb(), [chosen] = useState(selectedProblem), problems = db.nodes.filter((n) => n.kind === "problem");
  return !problems.length || (chosen && !problems.some(({ id }) => id === chosen)) ? undefined : chosen;
}
async function saveVisit({ values }: Draft, file?: File) {
  return api<{ id: string; paper?: string; joined?: boolean }>(file ? "paper-visit" : "entries", { ...values, ...(file && await fileData(file)), kind: "visit" });
}

// Made for a record that has no visit yet, it starts with the day and place that record gives, and the record is linked to it once it is saved.
function ByHand({ link }: { link: string | undefined }) {
  const db = useDb(), problem = useProblem(), [draft, setDraft] = useState(() => link ? beginning(nodeOf(link), db, problem) : blank(today(), problem));
  const save = async () => {
    const { id } = await saveVisit(draft);
    if (link) await api("visit-placement", { recordId: link, visitId: id });
    closePopup();
    await reload();
    void showVisit(id);
    note(link ? "Visit added, with its record." : "Visit added to your timeline.");
  };
  return <Popup title="Add New Visit"><VisitFields draft={draft} change={setDraft} submit="Save Visit" onSubmit={save} /></Popup>;
}

// Several paper records brought in together. The bar at the top flips between them, and each keeps what was read and what was typed.
// Nothing is saved until Save All, so any record can still be changed. Closing drops them all.
function FromPaper({ files }: { files: File[] }) {
  const db = useDb(), problem = useProblem(), places = useMemo(() => placesOf(db), [db]);
  const [at, setAt] = useState(0), [answers, setAnswers] = useState<Record<number, PageWords>>({}), [drafts, setDrafts] = useState<Record<number, Draft>>({}), [steps, setSteps] = useState<Step[]>(() => files.map(() => ({}))), papers = useRef<string[]>([]), joined = useRef(0), [refused, setRefused] = useState("");
  // Reading a page is heavy work, so only a few run at once.
  const [reading] = useState(() => readInTurn<PageWords>({ count: files.length, together: Math.min(3, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2))),
    read: (i, signal) => readPaper(files[i]!, signal), heard: (i, answer) => setAnswers((was) => ({ ...was, [i]: answer })) }));
  useEffect(() => reading.show(at), [reading, at]);
  useOnClose(reading.close);

  const file = files[at]!, allPapers = files.every(({ type }) => type !== otherFile), url = useFileUrl(file), answer = answers[at], found = useMemo(() => answer ? foundOn(answer, places, file.name) : {}, [answer, places, file]);
  // The record the patient was last on. A file that cannot be read starts from it.
  const [last, setLast] = useState<Draft>(), start = filled(found, problem), draft = drafts[at] ?? (last && file.type === otherFile ? carried(last, start) : start);
  const go = (to: number, now = steps) => { clearFailure(); setRefused(""); setDrafts((was) => ({ ...was, [at]: was[at] ?? draft })); setLast(draft); setSteps(leaving(now, at, draft)); setAt(to); };
  if (!answer) return <Popup title="Reading"><Wait now className="vf-wait" label="Reading the record" /></Popup>;

  const save = async () => {
    if (files.length === 1) {
      const { id, paper, joined: under } = await saveVisit(draft, file);
      closePopup();
      await reload();
      // An import lands on Records, at its paper record.
      void (nodeOf(paper) ? showRecords([paper!]) : showVisit(id));
      return note(savedNote(under ? 0 : 1, under ? 1 : 0, allPapers));
    }
    // This one is checked. Move on to the next one not checked, or save them all once none are left.
    let now = steps.map((step, i) => i === at ? { ...step, done: true } : step);
    const next = nextToCheck(now, at), all = { ...drafts, [at]: draft };
    if (next !== undefined) return go(next, now);
    setRefused("");
    // Saved together, in order. One that fails stops the rest and opens with the reason. Those already saved stay saved.
    for (const i of unsaved(now)) {
      try { const kept = await saveVisit(all[i]!, files[i]); papers.current.push(kept.paper!); if (kept.joined) joined.current++; } catch (error) {
        await reload();
        go(i, now);
        return setRefused((error as Error).message);
      }
      now = now.map((step, n) => n === i ? { ...step, saved: true } : step);
    }
    closePopup();
    await reload();
    // Every one of them, also those saved before one failed.
    void showRecords(papers.current);
    note(savedNote(files.length - joined.current, joined.current, allPapers));
  };
  return <Popup title="Import Data" afterTitle={files.length > 1 && <BatchBar steps={steps} at={at} go={go} />}>
    <VisitFields key={at} draft={draft} change={(next) => { setRefused(""); setDrafts((was) => ({ ...was, [at]: next(was[at] ?? draft) })); }} page={{ file, url, answer, found }} refused={refused} submit={submitLabel(steps, at)} onSubmit={save} /></Popup>;
}
// Which one this is, with arrows to the others.
function BatchBar({ steps, at, go }: { steps: Step[]; at: number; go: (to: number) => void }) {
  const before = beside(steps, at, -1), after = beside(steps, at, 1), done = steps.filter((step) => step.done && !step.saved).length;
  return <div className="vf-batch" role="group" aria-label="Records you added">
    <IconButton label="Previous record" icon="prev" size={16} data-flip="-1" disabled={before === undefined} onPress={() => go(before!)} />
    <span aria-live="polite">Record {at + 1} of {steps.length}{!!done && <small>{"\u2003" + done} done</small>}</span>
    <IconButton label="Next record" icon="next" size={16} data-flip="1" disabled={after === undefined} onPress={() => go(after!)} /></div>;
}
// An address for a file on this computer, let go when it is no longer shown.
function useFileUrl(file: File) {
  const [held, setHeld] = useState({ file, url: "" });
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setHeld({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return held.file === file && held.url ? held.url : undefined;
}
