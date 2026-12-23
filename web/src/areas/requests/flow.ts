import { useEffect } from "react";
import { api, renewSession, type Sent } from "../../lib/api.ts";
import { db, makeMemory, reload, useDb } from "../../lib/store.ts";
import { today } from "../../lib/text.ts";
import type { LetterKind, RecordRequest, State } from "../../lib/types.ts";
import { closePopup, note, popupOpen } from "../../ui/popup.tsx";
import { asSent, notSent, ready, wayKey, type Way } from "./rules.ts";

// Letters that went out when the records could not be read again afterwards. They count as sent until fresh records are here.
const gone = makeMemory<{ since: State; letters: (RecordRequest["sent"][number] & { id: string })[] } | null>(null);
export const all = (): RecordRequest[] => {
  const requests = db().recordRequests || [], late = gone.get();
  return late?.since === db() ? requests.map((request) => late.letters.filter(({ id }) => id === request.id).reduce<RecordRequest>(asSent, request)) : requests;
};
export function useRequests() { useDb(); gone.use(); return all(); }
export const find = (id: string) => all().find((request) => request.id === id);
export const link = (path: "request-letter" | "request-email" | "request-signature", id: string, extra: Record<string, string> = {}) => "/api/" + path + "?" + new URLSearchParams({ id, ...extra });
export async function change(body: Pick<Sent<"request-update">, "id" | "action">, message: string) {
  await api("request-update", body);
  closePopup();
  await reload();
  note(message);
}

// What Request Records starts from besides its places. `again` is the way back from the review: the places and the signature, so nobody
// signs twice. It is only ever held here, and it is forgotten when the popups close. `once` is for one opening: a wrong name or birth
// date to put right, or a place to add.
export interface Signed { typed: boolean; image: string }
export const start: { again: { places: string[]; signed: Signed } | null; once: { fix?: boolean; add?: string } | null } = { again: null, once: null };

// Looks for delivery while the app is open, and again when the patient comes back from their email. The due date starts by itself.
let watching: ReturnType<typeof setTimeout>, finding: ReturnType<typeof setTimeout>;
// A fax the service has not answered about yet: the request's own, or one kept apart after the patient sent the letter another way.
const faxing = (request: RecordRequest) => !!request.fax?.waiting || !!request.spareFaxes?.length;
async function checkFaxes() {
  const answers = document.hidden ? [] : await Promise.all(all().filter(faxing).map(({ id }) => api("request-fax-check", { id }).catch((): { status?: string } => ({}))));
  if (!answers.some(({ status }) => status === "sent" || status === "failed" || status === "expired")) return watchFaxes(60000);
  await reload().catch(() => {});
}
function watchFaxes(wait = 4000) {
  clearTimeout(watching);
  if (all().some(faxing)) watching = setTimeout(checkFaxes, wait);
}
// Shows the addresses as soon as a lookup ends.
function watchLookups() {
  clearTimeout(finding);
  const looking = all().filter((request) => request.lookup?.looking).map(({ id }) => id);
  if (looking.length) finding = setTimeout(async () => {
    const now = await api("state").catch(() => null);
    if (!now || looking.every((id) => now.recordRequests.find((request) => request.id === id)?.lookup?.looking)) return watchLookups();
    await reload().catch(() => {});
  }, 1000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && db()) watchFaxes(500); });
export function useWatching() {
  const now = useDb(), [late] = gone.use();
  useEffect(() => { watchFaxes(); watchLookups(); }, [now, late]);
}

// What went wrong with a letter, said on its own row, and the ways already opened for the patient to finish.
export const trouble = makeMemory<Record<string, string>>({}), opened = makeMemory<ReadonlySet<string>>(new Set()), sending = makeMemory(false);
export const say = (id: string, words = "") => trouble.set(({ [id]: _, ...rest }) => words ? { ...rest, [id]: words } : rest);
export const openedKey = (id: string, kind: LetterKind, way: { method: string; to: string }) => id + kind + wayKey(way);
export interface Letter { request: RecordRequest; kind: LetterKind; way: Way }
export const alone = (way: Way) => way.method === "fax" || (way.method === "email" && !!db().mailFrom);

// Ways the patient finishes: their email app, the hospital's form, or paper.
async function open({ request, kind, way }: Letter) {
  if (way.method === "online form") window.open(way.to, "_blank", "noopener");
  else if (way.method === "mail") window.open(link("request-letter", request.id, { kind }), "_blank", "noopener");
  else {
    const ask = () => fetch(link("request-email", request.id, { kind, to: way.to }));
    let response = await ask();
    if (response.status === 401) { await renewSession(); response = await ask(); }
    if (!response.ok) throw Error((await response.json()).error);
    const file = document.createElement("a");
    file.href = URL.createObjectURL(await response.blob());
    file.download = "Records request - " + request.hospital.replace(/[^\p{L}\p{N} .-]/gu, " ") + ".eml";
    file.click();
    setTimeout(() => URL.revokeObjectURL(file.href), 60000);
  }
  opened.set((was) => new Set([...was, openedKey(request.id, kind, way)]));
}
// Reads the records again once letters are out. When that fails, the letters still went, so the rows say so, and it keeps trying.
export async function afterSending(letters: (RecordRequest["sent"][number] & { id: string })[]) {
  try { await reload(); } catch {
    gone.set((was) => ({ since: db(), letters: [...(was?.since === db() ? was.letters : []), ...letters] }));
    const since = db(), again = () => setTimeout(() => { if (db() === since) reload().catch(again); }, 5000);
    again();
  }
}
// What the patient read, bound to how and where it goes. The server sends nothing if its own letter no longer matches (requests.mjs reviewDigest).
async function reviewed({ request, kind, way }: Letter) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode([request.preview?.[kind]?.seal ?? "", way.method, way.to].join("\n")));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
// The letters of the review that is open now. It says by itself what went wrong with them.
export const onScreen = { letters: new Set<string>() };
// A message at the bottom is under an open popup, so it waits until the popup is closed.
const tell = (words: string) => { if (popupOpen()) setTimeout(tell, 300, words); else note(words); };
// Sends what the patient just reviewed, one after another. One that fails says why on its own row and does not stop the rest.
export async function deliver(letters: Letter[]) {
  if (sending.get()) return;
  sending.set(true);
  const went: Parameters<typeof afterSending>[0] = [], failed: { key: string; hospital: string; why: string }[] = [];
  try {
    for (const letter of letters) {
      const { request: { id, hospital }, kind, way } = letter;
      say(id);
      try {
        if (!alone(way)) { await open(letter); continue; }
        await api(way.method === "fax" ? "request-fax" : "request-send", { id, kind, to: way.to, digest: await reviewed(letter) });
        went.push({ id, kind, method: way.method, to: way.to, date: today() });
      } catch (error) {
        const why = (error as Error).message;
        say(id, why);
        failed.push({ key: id + kind, hospital, why });
      }
    }
    await afterSending(went);
  } finally { sending.set(false); }
  const words = notSent(failed);
  if (words && !failed.every(({ key }) => onScreen.letters.has(key))) tell(words);
}

// Offices move, so each page is read again on the day of sending. Only a lookup from an earlier day, or it would loop if the clocks ever disagree.
export const stale = (ids: string[]) => db().canLookUp ? ids.map(find).filter((request): request is RecordRequest => !!request && ready(request, today()) && !((request.lookup?.date || "") >= today()) && !request.lookup?.error && !request.lookup?.looking) : [];
