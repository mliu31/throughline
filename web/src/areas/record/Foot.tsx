import { useEffect, useState, type FormEvent } from "react";
import { titleCase } from "../../../../shared/words.js";
import { api, type Sent } from "../../lib/api.ts";
import { reload, useDb } from "../../lib/store.ts";
import type { RecordNode } from "../../lib/types.ts";
import { SourceField } from "../../ui/form.tsx";
import { Button } from "../../ui/parts.tsx";
import { clearFailure, closePopup, failure, note } from "../../ui/popup.tsx";
import { hasProblem, showByProblem } from "../map/byProblem.ts";
import { canMove } from "./record.ts";

// Which health system a record is filed under. There is nothing to save until another one is picked.
function FiledUnder({ n }: { n: RecordNode }) {
  const { sources } = useDb(), [changed, setChanged] = useState(false), [busy, setBusy] = useState(false);
  const placed = sources[n.source], label = "Health system";
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const choice = Object.fromEntries(new FormData(e.currentTarget));
    clearFailure();
    setBusy(true);
    try {
      await api("record-move", choice as Sent<"record-move">);
      closePopup();
      await reload();
      note("Saved.");
    } catch (error) { failure(error); } finally { setBusy(false); }
  };
  return <form data-form="moveRecord" className={"filedunder" + (changed ? " changed" : "")} onSubmit={save}><input type="hidden" name="id" value={n.id} />
    {placed ? <SourceField chosen={n.parent && sources[n.parent] ? n.parent : ""} label={label} first={{ id: "none", title: titleCase(placed.name) }} except={n.source} existing onChange={() => setChanged(true)} />
      : <SourceField label={label} existing onChange={() => setChanged(true)} />}
    <div className="filedunder-save">{n.orderedBy && placed?.manual && <label className="linkall"><input type="checkbox" name="everyOrder" value="yes" defaultChecked /><span>Do the same for everything ordered by {n.orderedBy}</span></label>}
      <button className="btn primary" type="submit" disabled={busy} aria-busy={busy || undefined}>Save</button></div></form>;
}
// What you can do with the record stays in reach below the part that scrolls.
export function Foot({ n }: { n: RecordNode }) {
  const db = useDb(), [opened, setOpened] = useState(""), [mapped, setMapped] = useState(false);
  useEffect(() => {
    let here = true;
    hasProblem(n.id).then((yes) => { if (here) setMapped(yes); }, () => {});
    return () => { here = false; };
  }, [n.id, db]);
  const reveal = async () => {
    const { file, together } = await api("show-file", { id: n.id });
    setOpened(together ? "Opened the folder. This record is inside " + file + ", with your others." : "Opened " + file + ".");
  };
  return <>{canMove(db, n) && <FiledUnder n={n} />}
    <div className="rec-show"><Button icon="folder" onPress={reveal}>Show locally</Button>
      {mapped && <Button icon="problem" onPress={async () => { await showByProblem(n.id); closePopup(); }}>See by Problem</Button>}</div>
    {opened && <p className="meta rec-saved" role="status">{opened}</p>}</>;
}
