import type { z } from "zod";
import type { bodies } from "../../../shared/contract.js";
import type { Confirmed, Events, PaperWords, State } from "./types.ts";

// What each route takes, from the contract the server parses with, and what it answers with.
type Bodies = { [P in keyof typeof bodies]: z.input<(typeof bodies)[P]> };
interface Replies {
  state: State; events: Events; suggestions: Pick<State, "suggestions" | "suggesting">;
  confirm: Confirmed; connect: { url: string }; "connect-athenahealth": { url: string }; "gather-next": { url?: string; confirm?: string };
  drafts: { id: string }; entries: { id: string }; "paper-visit": { id: string; paper?: string }; "found-problem": { problem?: string };
  "imaging-save": { ids: string[] }; "paper-text": Partial<PaperWords>; "request-create": { ids: string[] }; "request-fax-check": { status?: string };
  share: { url: string; expires: string }; "show-file": { file: string; together?: boolean };
}
type Body<P> = P extends keyof Bodies ? Bodies[P] : unknown;
// A form's fields, which the server parses against the contract like any other body.
export type Sent<P extends keyof Bodies> = Bodies[P];
type Reply<P> = P extends keyof Replies ? Replies[P] : Record<string, unknown>;

// A session ends after a day unused or a week in all, and only the address throughline printed starts another. The page
// reloads to say so, and nothing waits for an answer that cannot come. It reloads once: when the reloaded page is refused
// too, it says where to go rather than reload for ever. Any answer that knows the session lets it reload again later.
const reloaded = "throughline-reloaded";
// Whether this tab may reload now, and from then on not again. Without storage a loop cannot be told apart, so it never does.
function mayReload() {
  try {
    if (sessionStorage.getItem(reloaded) !== null) return false;
    sessionStorage.setItem(reloaded, "1");
    return true;
  } catch {
    return false;
  }
}
export async function renewSession(): Promise<never> {
  if (!mayReload()) throw Error("Open the newest link. It’s in the window where you started Throughline.");
  location.reload();
  return new Promise<never>(() => {});
}
const answered = (res: Response) => { if (res.status !== 401) try { sessionStorage.removeItem(reloaded); } catch { /* nothing to forget */ } };
// Every question to the server. No body asks, a body saves. A question with words in its address names what it answers with.
export async function api<T = never, P extends string = string>(path: P, body?: Body<P>, again = true): Promise<[T] extends [never] ? Reply<P> : T> {
  const res = await fetch("/api/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .catch(() => { throw Error("Throughline isn’t answering. Try again in a moment."); });
  if (res.status === 401 && again) {
    await renewSession();
    return api<T, P>(path, body, false);
  }
  answered(res);
  const answer = await res.json() as ([T] extends [never] ? Reply<P> : T) & { error?: string };
  if (!res.ok) throw Error(answer.error || "Request failed.");
  return answer;
}
// A file sent as it is (a scan being imported).
export async function sendFile<T>(path: string, file: Blob, signal?: AbortSignal, again = true): Promise<T> {
  const res = await fetch("/api/" + path, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file, signal: signal ?? null });
  if (res.status === 401 && again) {
    await renewSession();
    return sendFile<T>(path, file, signal, false);
  }
  answered(res);
  const answer = await res.json() as T & { error?: string };
  if (!res.ok) throw Error(answer.error || "Request failed.");
  return answer;
}
