import { useRef, useState } from "react";
import { api } from "../../lib/api.ts";
import { reload, useDb, useEvents } from "../../lib/store.ts";
import { countLabel, fmt, shown } from "../../lib/text.ts";
import type { Share as Link } from "../../lib/types.ts";
import { Field, Form, Select } from "../../ui/form.tsx";
import { Button, Disclosure } from "../../ui/parts.tsx";
import { DoneButton, goBack, note, openPopup, Popup, PopupFoot } from "../../ui/popup.tsx";
import { linksFor, partsIn, type SharedReport, without } from "./share.ts";
import "./report.css";

const Links = ({ title, links, named }: { title: string; links: Link[]; named?: boolean }) => links.length > 0 && <section className="rp-links"><h3>{shown(title + " (" + links.length + ")")}</h3>
  {links.map((s) => <div key={s.id}><span>{named && <b>{shown(s.title)}</b>}Made {fmt(s.created, true)}<small>Opens until {fmt(s.expires, true)}</small></span><Button look="textbtn" onPress={() => openPopup("revoke", { id: s.id }, { back: true })}>Revoke Link</Button></div>)}</section>;
export function Share({ id, report }: { id: string; report: SharedReport }) {
  const db = useDb(), { events } = useEvents(), [out, setOut] = useState(new Set<string>()), [link, setLink] = useState<{ url: string; expires: string } | null>(null), { own, gone } = linksFor(db, events?.problems ?? [{ id, title: report.title }], id);
  if (link) return <ShareLink {...link} />;
  // A link that only opens on this computer reaches nobody, so none is made. The ones made before can still be taken back.
  if (db.shareOnlyHere) return <Popup title="Shared Links">{own.length + gone.length ? <><Links title="This Report" links={own} /><Links title="Other Reports" links={gone} named /></> : <p>No links are open.</p>}</Popup>;
  const toggle = (title: string) => setOut((was) => { const next = new Set(was); if (!next.delete(title)) next.add(title); return next; });
  return <Popup title="Share This Report"><Form name="share" submit="Create Link" onSubmit={async ({ days }) => {
    const made = await api("share", { problem: id, report: without(report, out), days });
    await reload();
    setLink(made);
  }}>
    <Field label="Link expires in"><Select name="days" first="7" choices={["1", "7", "30"].map((days) => ({ id: days, title: countLabel(+days, "day") }))} /></Field>
    {partsIn(report).length > 1 && <Disclosure label="Leave Something Out" className="rp-out">{partsIn(report).map((title) => <label key={title} className="check"><input type="checkbox" checked={!out.has(title)} onChange={() => toggle(title)} />{title}</label>)}</Disclosure>}
  </Form><Links title="Links to This Report" links={own} /><Links title="Other Links" links={gone} named /></Popup>;
}
function ShareLink({ url, expires }: { url: string; expires: string }) {
  const box = useRef<HTMLInputElement>(null);
  const copy = async () => { try { await navigator.clipboard.writeText(url); note("Link copied."); } catch { box.current?.select(); } };
  return <Popup title="Your Share Link" canClose={false}>
    <p>Opens until {fmt(expires, true)}.</p>
    <input id="shareurl" aria-label="Link" ref={box} readOnly value={url} />
    <Button icon="link" primary onPress={copy}>Copy Link</Button>
    <PopupFoot><DoneButton /></PopupFoot></Popup>;
}
export const Revoke = ({ id }: { id: string }) => <Popup title="Revoke This Link?"><p>It stops opening for everyone who has it.</p>
  <PopupFoot><Button primary onPress={async () => { await api("revoke", { id }); await reload(); goBack(); note("Link revoked."); }}>Revoke Link</Button></PopupFoot></Popup>;
