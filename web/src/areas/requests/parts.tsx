import { Fragment, useRef, useState, type FormEvent, type ReactNode } from "react";
import { shown } from "../../lib/text.ts";
import type { LetterKind } from "../../lib/types.ts";
import { useKeepKeyboard } from "../../ui/form.tsx";
import { Button } from "../../ui/parts.tsx";
import { clearFailure, failure, FormError } from "../../ui/popup.tsx";
import { link } from "./flow.ts";

export const Outside = ({ to, children }: { to: string; children: string }) => <a target="_blank" rel="noopener noreferrer" href={to}>{shown(children)}</a>;
export const LetterLink = ({ id, kind = "request", label = "Read the Letter" }: { id: string; kind?: LetterKind; label?: string }) =>
  <a className="textbtn" target="_blank" rel="noopener" href={link("request-letter", id, { kind })}>{label}</a>;
// Several lines of one text, each kept on its own line.
export const Lines = ({ text }: { text: string }) => <>{text.split("\n").map((one, i) => <Fragment key={i}>{i > 0 && <br />}{shown(one)}</Fragment>)}</>;
export const Warning = ({ words, fix, onFix }: { words: string; fix: string; onFix: () => void }) =>
  <div className="idwarning" role="status"><p>{shown(words)}</p><Button look="textbtn" onPress={onFix}>{fix}</Button></div>;
export const unclicked = <p>Do not click the link in the email from GotFreeFax. Without your click, it sends nothing.</p>;

// A form with its own error line and its own buttons. `send` says what went wrong by throwing, and nothing typed is lost.
export function AskForm({ name, send, foot, children }: { name: string; send: (form: HTMLFormElement) => Promise<void>; foot: (busy: boolean) => ReactNode; children: ReactNode }) {
  const [busy, setBusy] = useState(false), box = useRef<HTMLFormElement>(null);
  useKeepKeyboard(box, busy);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    clearFailure();
    setBusy(true);
    try { await send(form); } catch (error) { failure(error); } finally { setBusy(false); }
  };
  return <form ref={box} data-form={name} onSubmit={submit}>{children}<div className="formsubmit"><FormError />{foot(busy)}</div></form>;
}
