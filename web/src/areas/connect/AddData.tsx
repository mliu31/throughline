import { db, useDb } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import { Icon, type IconName } from "../../ui/Icon.tsx";
import { Button, Disclosure } from "../../ui/parts.tsx";
import { DoneButton, failure, openPopup, Popup, PopupFoot } from "../../ui/popup.tsx";
import { connectAthenahealth } from "./follow.ts";
import { personalOnly } from "./personal.tsx";
import { setUpWords } from "./rules.ts";

export interface Way { name: string; detail: string; icon?: IconName; open: () => unknown }
// A menu of ways to go on. What each one opens has an arrow back to it.
export const Ways = ({ ways }: { ways: Way[] }) => <ul className="datachoices">{ways.map(({ name, detail, icon, open }) =>
  <li key={name}><button type="button" onClick={async () => { try { await open(); } catch (error) { failure(error); } }}>{icon && <Icon name={icon} size={20} />}<span><strong>{name}</strong><small>{detail}</small></span><Icon name="next" size={14} /></button></li>)}</ul>;

const back = { back: true };
export const AddData = (_: object) => <Popup title="Add Data"><Ways ways={[
  { icon: "system", name: "Health System", detail: "Sign in to a portal and import your records", open: () => openPopup(db().demo ? "workspace" : "healthSystem", {}, back) },
  { icon: "folder", name: "Import Data", detail: "Scans, paper records, or a visit you type in", open: () => openPopup("importData", {}, back) },
  { icon: "note", name: "Request Records", detail: "For anything a portal doesn’t share", open: () => openPopup(db().demo ? "workspace" : "requestRecords", {}, back) },
]} /></Popup>;

// throughline reads two records systems. Epic signs in at each hospital. athenahealth signs in once and lists every practice's chart.
export const HealthSystem = personalOnly("Add a Health System", (_: object) => <Popup title="Add a Health System" back={() => openPopup("addData", {})}>
  <Ways ways={[
    { name: "Epic MyChart", detail: "Find your hospital and sign in", open: () => openPopup("epicSearch", {}, back) },
    { name: "athenahealth", detail: "Sign in once, then choose the chart at each practice", open: () => connectAthenahealth(back) },
  ]} />
  <p className="meta choicefoot">Somewhere else? <Button look="textbtn" onPress={() => openPopup("addData", {})}>Add your records another way</Button>.</p>
</Popup>);

export function SetUpSystem({ what }: { what: string }) {
  const now = useDb(), { workspace } = now, { title, kind, vendor, variable } = setUpWords(now, what);
  return <Popup title={title} canClose={false}>
    {kind === "practice" ? <p>This copy of throughline signs in only to the vendors’ test systems. Their records stay in the Test Patient workspace.</p>
      : <><p>{shown(vendor)} isn’t set up on this computer yet.</p>
        <Disclosure label="How to Set It Up"><p>Register a patient-facing {kind === "vendor" && "public "}app with {shown(vendor)}. Set <code>{variable}</code> on the local server and restart it.</p>
          <p>Callback: <code>{location.origin}/oauth/callback</code></p>{kind === "vendor" && <p>See the project’s RUNNING.md for sandbox and production configuration.</p>}</Disclosure></>}
    <PopupFoot>{kind === "practice" && workspace !== "test" ? <Button primary onPress={() => openPopup("workspace", {})}>Change Workspace</Button> : <DoneButton />}</PopupFoot>
  </Popup>;
}
