import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api.ts";
import { db, nodeOf, reload } from "../../lib/store.ts";
import { countLabel, fmt, line, shown } from "../../lib/text.ts";
import { go } from "../../nav.ts";
import { Field, Form, Select, SourceField } from "../../ui/form.tsx";
import { closePopup, note, openPopup, Popup, useOnClose } from "../../ui/popup.tsx";
import type { Review, ScanStudy } from "./bringing.ts";
import { scans } from "./server.ts";

// The scans just sent, before they are kept. Closing this without saving clears them.
export function ScanReview({ id, review: first, papers = [] }: { id: string; review?: Review; papers?: File[] }) {
  const [review, setReview] = useState(first), saved = useRef(false);
  useOnClose(() => { if (!saved.current) scans.cancel(id); });
  useEffect(() => { if (!first) scans.review(id).then(setReview, (error: Error) => openPopup("importData", { error: error.message })); }, [id, first]);
  if (!review) return <Popup title="Check Your Scans" />;
  const { studies, unreadable } = review;
  const save = async ({ site, siteName }: Record<string, string>, form: HTMLFormElement) => {
    const data = new FormData(form), reports = data.getAll("report"), picked = data.getAll("pick").map(Number);
    if (!picked.length) throw Error("Choose at least one scan to save.");
    const { ids } = await api("imaging-save", { id, site, siteName, studies: picked.map((i) => ({ uid: studies[i]!.uid, report: String(reports[i] ?? "") })) });
    saved.current = true;
    closePopup();
    await reload();
    const place = nodeOf(ids[0])?.source;
    if (place) {
      void go("/records", { source: place });
      note("Added to " + (db().sources[place]?.name || "your records") + ".");
    } else if (!papers.length) note("Saved.");
    if (papers.length) openPopup("visitForm", { files: papers });
  };
  return <Popup title="Check Your Scans"><Form name="imaging" submit="Save Scans" onSubmit={save}>
    {!!papers.length && <p className="meta">Then your {papers.length === 1 ? "paper record opens" : papers.length + " paper records open, one at a time"}.</p>}
    <ul className="scanlist">{studies.map((study, i) => <Study key={study.uid} study={study} i={i} />)}</ul>
    {!!unreadable && <p className="scanwarning">{countLabel(unreadable, "scan file")} could not be read and {unreadable === 1 ? "was" : "were"} left out.</p>}
    <SourceField own={studies.every((study) => study.place || study.report || study.saved)} />
  </Form></Popup>;
}
function Study({ study, i }: { study: ScanStudy; i: number }) {
  const known = study.choices.some((choice) => choice.id === study.report);
  return <li><label className="scanpick"><input type="checkbox" name="pick" value={i} defaultChecked={!study.otherPerson} /><span><strong>{shown(study.title)}</strong>
    <small>{shown(line(study.date ? fmt(study.date, true) : "No date", study.type, study.images ? countLabel(study.images, "image") : "No pictures", study.place))}</small>
    {study.patient && <small>Name on the scan: {shown(study.patient)}{study.birthDate && ", born " + fmt(study.birthDate, true)}</small>}</span></label>
    {study.otherPerson && <p className="scanwarning">The birth date on this scan is different from yours. Only add it if it is yours.</p>}
    {study.saved && <p className="meta">Already saved. Any new images will be added to it.</p>}
    <Field label="Report"><Select name="report" first={known ? study.report : ""} choices={[{ id: "", title: "No report linked" }, ...study.choices.map((choice) => ({ id: choice.id, title: line(choice.title, choice.date && fmt(choice.date, true)) }))]} /></Field>
    {study.report && !study.saved && <p className="meta">{study.certain ? "Matched by its scan or order number." : "Same day and same kind of scan. Check that it is the right one."}</p>}</li>;
}
