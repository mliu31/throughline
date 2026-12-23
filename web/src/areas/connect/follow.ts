import { api } from "../../lib/api.ts";
import { db, reload } from "../../lib/store.ts";
import { go } from "../../nav.ts";
import type { GatherItem } from "../../lib/types.ts";
import { closePopup, note, openPopup, popupOpen } from "../../ui/popup.tsx";
import { nextMove, pauseAfter } from "./rules.ts";

// A refresh moves along by itself: it opens the next portal, and asks how an import is going. There is one timer for the whole app.
let timer: ReturnType<typeof setTimeout> | undefined, watch = 0, cancels = 0, failures = 0;
const stopWatching = () => { clearTimeout(timer); return ++watch; };
function later(pause: number, work: () => unknown) {
  const mine = stopWatching();
  timer = setTimeout(async () => {
    try { await work(); } catch (error) {
      if (mine !== watch) return;
      // Said once. It keeps trying, a little less often each time.
      if (!failures++) note((error as Error).message);
      later(pauseAfter(failures), ask);
    }
  }, pause);
}
async function ask() {
  const mine = watch;
  await reload();
  if (mine === watch) move();
}
function move() {
  const run = db().gather, next = nextMove(run, popupOpen());
  if (next === "ask") { failures = 0; later(2000, ask); }
  if (next === "open") later(1500, async () => { if (popupOpen()) move(); else if (await openNext()) followRefresh(); });
  if (next === "hold") later(300, move);
  if (next === "show") showSummary(run!.items);
}
export function followRefresh(): void {
  stopWatching();
  failures = 0;
  if (!db().gather) return note("That refresh has ended. Choose Refresh Data to start again.");
  move();
}
// The popup after an import: what came in, and what the portal could not send. `another` offers the next athenahealth practice.
export const showSummary = (items: GatherItem[], another = false) => openPopup("refresh", { items, another });

// Opens whatever comes next. The page leaves for the portal here. True when there was nothing to open.
async function openNext(body: { skip?: string } = {}) {
  const cancelled = cancels, { url, confirm } = await api("gather-next", body);
  if (cancelled !== cancels) return false;
  if (url) { location.assign(url); return false; }
  await reload();
  if (confirm) await confirmImport(confirm);
  return !confirm;
}
// The same, when the person asked for it from a popup.
export async function advance(body: { skip?: string } = {}) {
  if (!(await openNext(body))) return;
  closePopup();
  followRefresh();
}
export async function begin(sources: string[]) {
  await api("gather-start", { sources });
  await advance();
}
export async function cancelRefresh() {
  stopWatching();
  cancels++;
  try {
    await api("gather-stop", {});
    await api("gather-clear", {});
  } catch (error) {
    later(2000, ask);
    throw error;
  }
  await reload();
  note("Refresh canceled. Anything already imported is still here.");
}
// The summary is over: the run is forgotten, so it does not come back.
export async function finish() {
  await api("gather-clear", {});
  closePopup();
  await reload();
}

export interface Preview { name: string; dob?: string; source: string; count: number }
// What a portal sent, before any of it is saved. Asked once for each time the question is shown.
const previews = new Map<string, Promise<Preview | Error>>();
export function previewOf(key: string): Promise<Preview | Error> {
  let asked = previews.get(key);
  if (!asked) previews.set(key, asked = api<Preview>("preview?key=" + encodeURIComponent(key)).catch((error: Error) => error));
  return asked;
}
export const forgetPreview = (key: string) => { previews.delete(key); };
async function confirmImport(importKey: string) {
  const preview = await previewOf(importKey);
  if (preview instanceof Error) { forgetPreview(importKey); throw preview; }
  openPopup("confirmImport", { importKey });
}

// Signs in at one health system, or says what this copy of the app needs first.
export async function connect(source: string, { back = false } = {}) {
  if (!db().configured[source]) return openPopup("setUpSystem", { what: source }, { back });
  location.assign((await api("connect", { source })).url);
}
export async function connectAthenahealth({ back = false } = {}) {
  if (!db().athenaLogin) return openPopup("setUpSystem", { what: "athenahealth" }, { back });
  location.assign((await api("connect-athenahealth", {})).url);
}

// A list on the Records page. The page may still be on its way, so this waits for it.
export async function showGap(id: string, refused: boolean) {
  await finish();
  await go("/records", { source: id });
  const list = "#records-" + CSS.escape(id) + (refused ? " [data-refused]" : " .apicall[data-gap]"), until = Date.now() + 5000;
  const look = () => {
    const found = document.querySelector(list);
    // Two frames later the page has laid itself out, and has finished its own scroll to the health system.
    if (found) requestAnimationFrame(() => requestAnimationFrame(() => found.scrollIntoView()));
    else if (Date.now() < until) setTimeout(look, 50);
  };
  look();
}
