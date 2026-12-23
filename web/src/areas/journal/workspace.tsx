import { api } from "../../lib/api.ts";
import { changed, reload, state, useDb } from "../../lib/store.ts";
import { shown, workspaceNames } from "../../lib/text.ts";
import type { WorkspaceId } from "../../lib/types.ts";
import { go, lastSearch, searched } from "../../nav.ts";
import { Field, Form, Input } from "../../ui/form.tsx";
import { closePopup, note, Popup } from "../../ui/popup.tsx";
import { Ways } from "../connect/AddData.tsx";

async function switchTo(open: WorkspaceId) {
  await api("workspace", { open });
  closePopup();
  await reload();
  // One workspace's events never show in another while its own are worked out.
  state.events = null;
  changed();
  // Every page starts fresh, so no filter names a record of another workspace. The last line draws the links to them again.
  const first = open === "personal" ? "/records" : "/map";
  await go(first, {});
  for (const page of Object.keys(lastSearch) as (keyof typeof lastSearch)[]) if (page !== first) delete lastSearch[page];
  for (const words of Object.values(searched)) words.set("");
  changed();
}
export function Workspace() {
  const { workspace, workspaces } = useDb(), about = { personal: "Your own records", test: "What the Epic and athenahealth test systems sent", demo: "A made-up case about dizziness" };
  return <Popup title="Change Workspace"><Ways ways={(["personal", "test", "demo"] as const).filter((id) => id !== workspace && workspaces.includes(id)).map((id) => ({ name: workspaceNames[id], detail: about[id], open: () => switchTo(id) }))} /></Popup>;
}

export function Integration() {
  const { integrationRequests = [] } = useDb();
  return <Popup title="Request an Integration"><Form name="integration" submit="Save Request Locally" onSubmit={async (values) => {
    await api("integration", values);
    closePopup();
    await reload();
    await go("/records", {});
    note("Request saved locally. Nothing was sent.");
  }}>
    <p>Enter either a practice or hospital name, or the name of its records system. Leave out patient details.</p>
    <Field label="Practice, hospital or EHR"><Input name="name" maxLength={100} placeholder="e.g. My local PT clinic or Jane" /></Field>
    <p>This prototype saves requests on this computer only. Nothing is sent to a developer or clinic.</p>
    {integrationRequests.map(({ name }, i) => <p key={i} className="meta">{shown(name + " · Request saved locally")}</p>)}</Form></Popup>;
}
