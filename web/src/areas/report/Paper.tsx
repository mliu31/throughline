import { Fragment } from "react";
import { longest, questionsOf, type Word, type Words } from "./own.ts";
import { ownTitles } from "./share.ts";
import type { Row } from "./sheet.ts";

// A box the size of its words. The words under it are what is printed, so a box never has to be.
function Box({ word, value, hint, label, onWrite }: { word: Word; value: string; hint: string; label: string; onWrite: (word: Word, text: string) => void }) {
  const list = word === "questions", lines = list ? value.split("\n") : [value], Edit = word === "doctor" ? "input" : "textarea";
  return <span className={"rp-own" + (list ? " list" : "") + (value.trim() ? "" : " blank")}>
    <span className="rp-words" aria-hidden="true">{lines.map((line, i) => <span key={i} className={list && line.trim() ? "rp-item" : undefined}>{line || (value ? "\u200b" : hint)}{!list && line.endsWith("\n") ? "\u200b" : ""}</span>)}</span>
    <Edit value={value} placeholder={hint} aria-label={label} maxLength={longest[word]} rows={word === "doctor" ? undefined : 1} onChange={(e: { target: { value: string } }) => onWrite(word, e.target.value)} /></span>;
}
type Open = ((row: Pick<Row, "name" | "records">) => void) | undefined;
type Write = ((word: Word, text: string) => void) | undefined;
const full = (name: string) => !name || /[.!?…]$/.test(name) ? name : name + ".";
const RowLine = ({ row, onOpen }: { row: Row; onOpen: Open }) => {
  const inside = <><span className="rp-when">{row.when}</span><span>{row.name && <b>{row.words || row.went || row.by ? full(row.name) : row.name}</b>}{[row.words, row.went].filter(Boolean).map((words, i) => <Fragment key={i}> {words}</Fragment>)}{row.by && <> <span className="rp-by">{row.by}</span></>}</span></>;
  return onOpen && row.records.length ? <button type="button" className="rp-row" data-row={row.id} onClick={() => onOpen(row)}>{inside}</button> : <div className="rp-row" data-row={row.id}>{inside}</div>;
};
// One of the patient's own parts. Without `onWrite` it is as it prints: only there when they wrote something.
const Mine = ({ word, hint, words, onWrite }: { word: "why" | "short" | "questions"; hint: string; words: Words; onWrite: Write }) => (onWrite || words[word].trim()) ? <section className={"rp-mine" + (words[word].trim() ? "" : " blank")} data-own={word}><h2>{ownTitles[word]}</h2>
  {onWrite ? <Box word={word} value={words[word]} hint={hint} label={ownTitles[word]} onWrite={onWrite} /> : <span className={"rp-own" + (word === "questions" ? " list" : "")}><span className="rp-words">{word === "questions" ? questionsOf(words).map((one, i) => <span key={i} className="rp-item">{one}</span>) : <span>{words[word].trim()}</span>}</span></span>}</section> : null;
export const Questions = ({ words, onWrite }: { words: Words; onWrite?: Write }) => <Mine word="questions" hint="Add a question for the doctor" words={words} onWrite={onWrite} />;
export interface Piece { id: string; title: string; rows: Row[]; more: string }
export const Pieces = ({ pieces, onOpen }: { pieces: Piece[]; onOpen?: Open }) => pieces.map(({ id, title, rows, more }) => <section key={id} data-part={id}><h2>{title}</h2>{rows.map((row) => <RowLine key={row.id} row={row} onOpen={onOpen} />)}{more && <p className="rp-more">{more}</p>}</section>);
export const Top = ({ title, name, prepared, doubt, words, onWrite }: { title: string; name: string; prepared: string; doubt: string; words: Words; onWrite?: Write }) => <><header><h1>{title}</h1>{name && <p>{name}</p>}
  <p>Prepared {prepared}{onWrite ? <span className={"rp-for" + (words.doctor.trim() ? "" : " blank")}> for <Box word="doctor" value={words.doctor} hint="Doctor’s Name" label="Doctor’s name" onWrite={onWrite} /></span> : words.doctor.trim() && " for " + words.doctor.trim()}</p>
  {doubt && <p className="rp-doubt">{doubt}</p>}</header>
  <Mine word="why" hint="Add your reason for this visit" words={words} onWrite={onWrite} /><Mine word="short" hint="Add a short summary" words={words} onWrite={onWrite} /></>;
// Whose page it is, should the two come apart.
export const NextTop = ({ title, name }: { title: string; name: string }) => <header className="rp-next"><p><span>{title}</span>{name && <span>{name}</span>}<span>Page 2</span></p></header>;
