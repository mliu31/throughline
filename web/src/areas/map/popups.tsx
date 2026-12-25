import { nodeOf } from "../../lib/store.ts";
import type { PopupProps } from "../../popups.ts";
import { RecordRow } from "../../ui/parts.tsx";
import { apartIn, recordName } from "../timeline/naming.ts";
import { openPopup, Popup } from "../../ui/popup.tsx";

// Opens the one record there is, or a list of them.
export const openNodes = (title: string, ids: string[]) => ids.length === 1 ? openPopup("record", { id: ids[0]! }) : openPopup("eventRecords", { title, ids });

// The records one thing came from, oldest first.
export function EventRecords({ title, ids }: PopupProps["eventRecords"]) {
  const records = ids.map((id) => nodeOf(id)).filter((n) => n !== undefined).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const apart = apartIn(records);
  // The shared row opens a record on its own. From this list it opens with an arrow back.
  return <Popup title={title}>{records.map((n) => <RecordRow key={n.id} n={n} name={recordName(n)} apart={apart.get(n.id)} />)}</Popup>;
}
