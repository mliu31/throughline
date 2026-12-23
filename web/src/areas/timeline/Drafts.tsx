import { useDb } from "../../lib/store.ts";
import { fmt, shown, unmarked } from "../../lib/text.ts";
import { Icon } from "../../ui/Icon.tsx";
import { openPopup } from "../../ui/popup.tsx";

// Notes written from a transcript wait here until the patient has read them.
export function Drafts() {
  const { drafts } = useDb();
  if (!drafts.length) return null;
  return <section className="tl-card tl-drafts"><h2>Drafts to Review ({drafts.length})</h2>
    {drafts.map(({ id, text, created }) => <button type="button" key={id} onClick={() => openPopup("draft", { id })}><span>{shown(unmarked(text))}</span><time>{fmt(created, true)}</time><Icon name="next" size={16} /></button>)}</section>;
}
