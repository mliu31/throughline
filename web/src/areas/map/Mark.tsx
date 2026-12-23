import type { KeyboardEvent, ReactNode } from "react";
import { shown } from "../../lib/text.ts";
import type { EventKind } from "../../lib/types.ts";
import { Icon } from "../../ui/Icon.tsx";
import "./map.css";
import { looks } from "./words.ts";

// One circle on the map with its name: a problem, or something on its chart.
export interface MarkProps { id: string; kind: EventKind | "problem"; label: string; name: string[]; sub: string[]; x: number; y: number; r: number; above?: boolean; on?: boolean; dim?: boolean; found?: boolean | undefined; guess?: boolean | undefined; onOpen: () => void; onPoint?: (id: string) => void }
export function Mark({ id, kind, label, name, sub, x, y, r, above, on, dim, found, guess, onOpen, onPoint }: MarkProps) {
  const lines = [...name, ...sub], top = above ? -r - 10 - (lines.length - 1) * 16 : r + 19, main = kind === "problem";
  const key = (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } };
  return <g className={["hm-node", "k-" + kind, main && "main", found && "found", guess && "guess", on && "on", dim && "dim"].filter(Boolean).join(" ")} data-node={id} tabIndex={0} role="button" aria-label={label} onClick={onOpen} onKeyDown={key} {...(onPoint && { onMouseEnter: () => onPoint(id), onMouseLeave: () => onPoint(""), onFocus: () => onPoint(id), onBlur: () => onPoint("") })} transform={`translate(${x} ${y})`}>
    <circle className="ring" r={r + 5} /><circle className="dot" r={r} /><g transform={`translate(${-r * .55} ${-r * .55})`}><Icon name={main ? "problem" : looks[kind]} size={r * 1.1} /></g>
    <text>{lines.map((line, i) => <tspan key={i} className={i < name.length ? "t" : "c"} x="0" y={top + i * 16}>{shown(line)}</tspan>)}</text></g>;
}
// What is tied to the picked one stays bright, and the rest steps back.
export const nearOf = (ties: [string, string][], ids: string[], pick: string | null) => new Set(pick && ids.includes(pick) ? [pick, ...ties.filter((t) => t.includes(pick)).flat()] : ids);
export const Line = ({ d, on, quiet }: { d: string; on: boolean; quiet: boolean }) => <path className={"hm-tie" + (on ? " lit" : quiet ? " dim" : "")} d={d} />;
export const Stage = ({ width, height, label, children }: { width: number; height: number; label: string; children: ReactNode }) => <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={label}>{children}</svg>;
