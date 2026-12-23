import { use, useEffect, useLayoutEffect } from "react";
import { api } from "../../lib/api.ts";
import { db, reload, useDb } from "../../lib/store.ts";
import { countLabel, fmt, shown } from "../../lib/text.ts";
import { go } from "../../nav.ts";
import { Form } from "../../ui/form.tsx";
import { Button } from "../../ui/parts.tsx";
import { closePopup, note, Popup } from "../../ui/popup.tsx";
import { advance, followRefresh, forgetPreview, previewOf, showSummary, type Preview } from "./follow.ts";

async function confirm(key: string) {
  const { gather, source, platform, count, added, incomplete } = await api("confirm", { key }).catch(async (error) => {
    // In a refresh, that health system has now failed. The line across the top says so, and the next step waits until this popup is closed.
    if (db().gather) await reload().then(() => { if (db().gather) followRefresh(); }, () => {});
    throw error;
  });
  await reload();
  if (gather) { closePopup(); return followRefresh(); }
  if (!source) { closePopup(); return note("Saved."); }
  await go("/records", { source });
  showSummary([{ id: source, name: db().sources[source]?.name || "Your health system", status: "done", records: count, added, incomplete }], platform === "athena");
}
// Nothing shows until the portal's answer is here.
export function ConfirmImport({ importKey }: { importKey: string }) {
  const preview = use(previewOf(importKey));
  useEffect(() => () => forgetPreview(importKey), [importKey]);
  return preview instanceof Error ? <Gone words={preview.message} /> : <Question importKey={importKey} {...preview} />;
}
function Gone({ words }: { words: string }) {
  useLayoutEffect(() => { closePopup(); note(words); }, [words]);
  return <Popup title="Is This You?" />;
}
function Question({ importKey, name, dob, source, count }: { importKey: string } & Preview) {
  const { patient, gather } = useDb(), refreshing = !!gather && !gather.finished;
  // A practice found through athenahealth's shared sign-in joins the list when the import is confirmed.
  useEffect(() => { void go("/records", db().sources[source] ? { source } : {}); }, [source]);
  // Confirm imports. Not Me turns them down, and in a refresh moves on to the next health system.
  return <Popup title="Is This You?" canClose={false}>
    <Form name="confirm" submit="Confirm" onSubmit={() => confirm(importKey)} beforeSubmit={<Button data-decline="" onPress={() => refreshing ? advance({ skip: source }) : closePopup()}>Not Me</Button>}>
      <p>The portal sent {countLabel(count, "record")} for <strong>{shown(name)}</strong>{dob ? ", born " + fmt(dob, true) : ""}. They will be added to {shown(patient)}’s records.</p>
    </Form></Popup>;
}
