import type { ReactNode } from "react";
import { Logo } from "./Logo.tsx";
import "./wait.css";

// The app's one sign that it is working, wherever something is still coming: its mark, with the line running through
// the loop. It sits in the middle of the room it is given. `page` puts it in the middle of the window's height, in the
// page's own column, so it is in the same place whichever page is opening.
// `line` is a small one that sits where words will come, with any words about the wait beside it. A wait that is usually
// over at once shows after a moment, so nothing flashes. `now` shows it at once, for work that always takes a while.
// `label` says what is coming, for someone who cannot see the mark.
export function Wait({ label, page, line, now, id, className, children }: { label?: string; page?: boolean; line?: boolean; now?: boolean; id?: string; className?: string; children?: ReactNode }) {
  return <div id={id} className={["wait", page && "page", line && "line", now && "now", className].filter(Boolean).join(" ")} role="status" aria-label={label}>
    <Logo size={line ? 22 : 44} running />{children && <span>{children}</span>}</div>;
}
