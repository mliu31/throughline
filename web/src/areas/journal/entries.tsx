import { useState, type MouseEvent } from "react";
import { api, type Sent } from "../../lib/api.ts";
import { db, nodeOf, reload, useDb } from "../../lib/store.ts";
import { shown, today } from "../../lib/text.ts";
import { lastSearch, selectedProblem, setSearch } from "../../nav.ts";
import { router } from "../../router.tsx";
import { Field, Form, Input, Select, TextArea, type Values } from "../../ui/form.tsx";
import { Button, Disclosure } from "../../ui/parts.tsx";
import { openPopup, Popup } from "../../ui/popup.tsx";
import { problemChoices, visitChoices } from "./choices.ts";
import { saved } from "./saved.ts";

// The map is next seen at the problem just added, or the one just written about.
function pointMapAt(id: string) {
  if (router.state.location.pathname === "/map") void setSearch("/map", { problem: [id], all: undefined }); else lastSearch["/map"] = { problem: [id] };
}
function ProblemField() {
  const choices = problemChoices(useDb().nodes), on = selectedProblem();
  return <Field label="Related problem"><Select name="problem" choices={choices} first={choices.some(({ id }) => id === on) ? on : ""} /></Field>;
}

export function Entry({ kind: first = "note" }: { kind?: "note" | "problem" }) {
  const { nodes } = useDb(), [kind, setKind] = useState<string>(first);
  return <Popup title="Add an Entry">
    <Button icon="plus" onPress={() => openPopup("visitForm", {})}>Add a Completed Visit</Button>
    <Form name="entry" submit="Save Entry" onSubmit={async (values) => {
      const { title, text, date } = values, added = await api("entries", kind === "problem" ? { kind, title, text, date } : values);
      // Before the page is drawn again, so its link to the map leads there.
      if (kind === "problem") pointMapAt(added.id); else if (nodeOf(values.problem)?.kind === "problem") pointMapAt(values.problem!);
      await saved();
    }}>
      <Field label="Entry type"><Select name="kind" value={kind} onChange={setKind} choices={[{ id: "note", title: "Personal note" }, { id: "problem", title: "New problem in my words" }]} /></Field>
      <Field label="Title"><Input name="title" autoFocus={first === "problem"} /></Field>
      <Field label="My account"><TextArea name="text" /></Field>
      <Field label="Date"><Input name="date" type="date" value={today()} /></Field>
      <div id="notefields" hidden={kind === "problem"}>
        <ProblemField />
        <Field label="Visit, if available"><Select name="encounter" choices={[{ id: "", title: "Link later" }, ...visitChoices(nodes)]} /></Field>
        <Field label="How did it change?"><Select name="outcome" choices={[{ id: "", title: "Unrecorded" }, ...["Improved", "Unchanged", "Worsened", "Unsure"].map((title) => ({ id: title, title }))]} /></Field>
        <Field label="Would I see this clinician again? (private)"><Input name="feedback" required={false} /></Field>
      </div>
    </Form></Popup>;
}

export function Resolution({ id }: { id: string }) {
  const { date, resolvedOn } = nodeOf(id, useDb()) ?? {};
  return <Popup title="When Did This Resolve?"><Form name="resolution" submit="Save" onSubmit={async (values) => { await api("resolution", values as Sent<"resolution">); await saved(); }}>
    <input type="hidden" name="id" value={id} />
    <Field label="Resolution date"><Input name="date" type="date" min={date} max={today()} value={resolvedOn || today()} required={!resolvedOn} /></Field>
    {resolvedOn && <p>Clear the date to remove the resolved status.</p>}</Form></Popup>;
}

export const Scribe = () => <Popup title="Try a Synthetic Transcript"><Form name="scribe" submit="Create Private Draft" onSubmit={async ({ consent }) => {
  const { id } = await api("drafts", { consent: !!consent });
  await reload();
  openPopup("draft", { id });
}}>
  <p>This exercise uses an invented conversation. Review the draft before adding it to your Timeline.</p>
  <label className="check"><input type="checkbox" name="consent" required />I consent to processing this synthetic transcript locally.</label></Form></Popup>;

export function Draft({ id }: { id: string }) {
  // Kept as it was opened: once approved or discarded it is gone from the records.
  const [draft] = useState(() => db().drafts.find((one) => one.id === id));
  if (!draft) return <Popup title="Review Private Draft"><p>Draft no longer exists.</p></Popup>;
  const finish = async (values: Values, action: "approve" | "save" | "discard") => { await api("draft-action", { ...values, action } as Sent<"draft-action">); await saved(action === "discard" ? "Draft discarded." : "Saved."); };
  const other = (action: "save" | "discard") => async (e: MouseEvent<HTMLButtonElement>) => {
    const form = e.currentTarget.form!;
    if (action === "discard" || form.reportValidity()) await finish(Object.fromEntries(new FormData(form)) as Values, action);
  };
  return <Popup title="Review Private Draft">
    <Disclosure label="Synthetic transcript"><p className="nodetext">{shown(draft.transcript)}</p></Disclosure>
    <Form name="draft" submit="Approve as Journal Entry" onSubmit={(values) => finish(values, "approve")}>
      <input type="hidden" name="id" value={id} />
      <Field label="Draft note"><TextArea name="text" value={draft.text} /></Field>
      <ProblemField />
      <div className="formactions"><Button waits onPress={other("save")}>Save Draft</Button><Button waits onPress={other("discard")}>Discard</Button></div>
    </Form></Popup>;
}
