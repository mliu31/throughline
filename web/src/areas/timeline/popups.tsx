import { useState } from "react";
import { api, type Sent } from "../../lib/api.ts";
import { reload, useDb } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import { Field, Form, TextArea } from "../../ui/form.tsx";
import { closePopup, note, Popup } from "../../ui/popup.tsx";
import type { PopupProps } from "../../popups.ts";
import { entryOf } from "./entries.ts";
import { insides } from "./panels.ts";
import { entryLine } from "./timeline.ts";
import { useListed } from "./useListed.ts";
import type { StoryKey } from "./visit.ts";

const fields: [StoryKey, string, string][] = [["complaint", "Complaint", "What I went in for"], ["diagnosis", "Diagnosis", "What they thought it was, even if they weren’t sure"], ["treatment", "Treatment", "What they did or told me to do"]];
export function VisitNotes({ visitId, field }: PopupProps["visitNotes"]) {
  const db = useDb(), { all } = useListed(), entry = entryOf(all.entries, visitId);
  // As it was when this opened. Records that arrive while the person writes change nothing here.
  const [{ story, about }] = useState(() => ({ story: db.visitStories?.[visitId] || {}, about: entryLine(entry) }));
  return <Popup title="My Notes on This Visit">{about && <p className="meta">{shown(about)}</p>}
    <Form name="visitStory" submit="Save" onSubmit={async (values) => {
      await api("visit-story", values as Sent<"visit-story">);
      closePopup();
      await reload();
      insides.get(entry?.id || "")?.querySelector<HTMLElement>("[data-visit-story]")?.focus({ preventScroll: true });
      note("Saved to this visit.");
    }}><input type="hidden" name="visitId" value={visitId} />
      {fields.map(([name, label, hint]) => <Field key={name} label={label}><TextArea name={name} value={story[name] || ""} required={false} autoFocus={name === field} maxLength={2000} rows={2} placeholder={hint} /></Field>)}</Form></Popup>;
}

export { LinkRecords, PlaceVisit } from "./LinkRecords.tsx";
