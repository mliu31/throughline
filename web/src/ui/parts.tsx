import { useRef, useState, type ComponentPropsWithoutRef, type MouseEvent, type ReactNode } from "react";
import { recordTitle } from "../../../shared/words.js";
import { attachmentUrl, viewerUrl } from "../lib/files.ts";
import { calm, dayOf, line, orderDetails, piecesOf, shown, sourceName } from "../lib/text.ts";
import { useDb } from "../lib/store.ts";
import type { RecordNode } from "../lib/types.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { failure, openPopup, popupOpen } from "./popup.tsx";

type Press = (e: MouseEvent<HTMLButtonElement>) => unknown;
// Runs what a button does once at a time, and shows what went wrong in the open popup, or as a message at the bottom.
function usePress(onPress?: Press) {
  const [busy, setBusy] = useState(false), running = useRef(false);
  const press = async (e: MouseEvent<HTMLButtonElement>) => {
    if (running.current) return;
    running.current = true;
    try {
      const work = onPress?.(e);
      if (work instanceof Promise) { setBusy(true); await work; }
    } catch (error) { failure(error); } finally { running.current = false; setBusy(false); }
  };
  return { busy, press };
}
type ButtonProps = Omit<ComponentPropsWithoutRef<"button">, "onClick"> & { onPress?: Press; icon?: IconName; primary?: boolean; look?: "btn" | "textbtn" | (string & {}); waits?: boolean };
// Every button with words. `waits` shows its work is going on, for anything that can take more than a moment.
export function Button({ onPress, icon, primary, look = "btn", waits, className, children, ...rest }: ButtonProps) {
  const { busy, press } = usePress(onPress);
  return <button type="button" {...rest} className={[look, primary && "primary", className].filter(Boolean).join(" ")} aria-busy={waits && busy ? true : rest["aria-busy"]} onClick={press}>
    {icon && <Icon name={icon} size={16} />}{children}</button>;
}
export function IconButton({ label, icon, onPress, size = 17, className, ...rest }: Omit<ButtonProps, "look" | "primary"> & { label: string; icon: IconName; size?: number }) {
  const { press } = usePress(onPress);
  return <button type="button" title={label} aria-label={label} {...rest} className={["iconbtn", className].filter(Boolean).join(" ")} onClick={press}><Icon name={icon} size={size} /></button>;
}
// Text as shown: no middle dots, on a line that can wrap.
export const Pieces = ({ text }: { text: unknown }) => <>{piecesOf(text).map((piece, i) => <span key={i}>{piece}</span>)}</>;
export const BoxIcon = ({ kind, size = 19 }: { kind: string; size?: number }) => <span className={"boxicon " + kind}><Icon name={kind} size={size} /></span>;
// How a record arrived. One look everywhere: the icon and the words tell them apart, not the color.
export const ArrivalTag = ({ state, label }: { state: IconName; label: string }) => <span className="file-state"><Icon name={state} size={13} /><span>{shown(label)}</span></span>;
// A record's tags, the same on its card and in its popup. gaps is what it is missing: undefined for nothing, [] for nothing inside it.
export function RecordTags({ n, gaps }: { n: RecordNode; gaps?: { absent?: boolean }[] }) {
  return <>
    {["scan", "imaging"].includes(n.kind) && <ArrivalTag state="hand" label="Manual" />}
    {gaps && (!gaps.length || gaps.every((gap) => gap.absent) ? <ArrivalTag state="empty" label="Empty" /> : <ArrivalTag state="partial" label="Partial" />)}
  </>;
}
// A fold. What is inside is drawn only once it has been opened.
export function Fold({ summary, children, className, summaryClass, open: first = false, onToggle, ...rest }:
  Omit<ComponentPropsWithoutRef<"details">, "onToggle" | "open"> & { summary: ReactNode; summaryClass?: string; open?: boolean; onToggle?: (open: boolean) => void }) {
  const [open, setOpen] = useState(first), [seen, setSeen] = useState(first);
  return <details {...rest} className={className} open={open} onToggle={(e) => { if (e.target !== e.currentTarget) return; const now = e.currentTarget.open; if (now === open) return; setOpen(now); if (now) setSeen(true); onToggle?.(now); }}>
    <summary className={summaryClass}>{summary}</summary>{seen && children}</details>;
}
export const Disclosure = ({ label, ...rest }: Omit<Parameters<typeof Fold>[0], "summary" | "summaryClass"> & { label: ReactNode }) =>
  <Fold {...rest} summaryClass="disclosure" summary={<><Icon name="next" size={14} /><span>{label}</span></>} />;
// One record as a row. It opens the record.
// Opened from a list in a popup, the record has an arrow back to it.
// `apart` is what tells it from another in the same list that reads the same (naming.ts).
export function RecordRow({ n, inVisit = false, name, apart }: { n: RecordNode; inVisit?: boolean; name?: string; apart?: string }) {
  const db = useDb(), result = !n.reportType && ["test", "treatment", "background"].includes(n.kind) && n.text !== n.title ? n.text : "";
  const subtitle = inVisit ? orderDetails(n) || result || calm(n.author) : line(sourceName(db, n), calm(n.author));
  const relationship = n.placedByPatient ? "Placed by you · " + sourceName(db, n) : n.viaNote ? "Referenced in visit note: " + n.viaNote : n.viaRequest ? "Linked to order: " + n.viaRequest : "";
  return <button type="button" className="recordrow" data-record-row={n.id} onClick={() => openPopup("record", { id: n.id }, { back: popupOpen() })}>
    <BoxIcon kind={n.kind} /><span><strong>{shown(name ?? (n.source === "journal" ? n.title : recordTitle(n.title)))}</strong><small>{shown(line(subtitle, apart))}</small>{inVisit && relationship && <small className="order-link">{shown(relationship)}</small>}</span>
    <time>{dayOf(n)}</time><Icon name="next" size={14} /></button>;
}
export function ViewScan({ scan, label = "View Images", primary = false }: { scan: RecordNode; label?: string; primary?: boolean }) {
  const { viewer } = useDb();
  if (!scan.imaging?.images) return null;
  if (!viewer.installed) return <Button icon="imaging" primary={primary} onPress={() => openPopup("viewerMissing", {})}>{shown(label)}</Button>;
  return <a className={primary ? "btn primary" : "btn"} target="_blank" rel="noopener" href={viewerUrl(scan.imaging.uid)}><Icon name="imaging" size={16} />{shown(label)}</a>;
}
export const FileLink = ({ id, index, children }: { id: string; index: number; children: ReactNode }) =>
  <a className="textbtn" target="_blank" rel="noopener" href={attachmentUrl(id, index)}>{children}<Icon name="external" size={14} /></a>;
