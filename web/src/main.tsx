import { RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { db, reload } from "./lib/store.ts";
import { router } from "./router.tsx";
import "./styles.css";
import { popupFiles } from "./popups.ts";
import { note, openPopup } from "./ui/popup.tsx";
import { Wait } from "./ui/Wait.tsx";

// Scroll bars show only while their own area is moving.
const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
document.addEventListener("scroll", (e) => {
  const area = e.target === document ? document.documentElement : e.target as Element;
  area.classList.add("scrolling");
  clearTimeout(timers.get(area));
  timers.set(area, setTimeout(() => area.classList.remove("scrolling"), 900));
}, { capture: true, passive: true });

// A browser keeps what is typed into a box in a file of its own, to offer it again later. These are health records, so nothing typed
// here may be kept. Edge and Chrome ignore "off". They never keep a code that is used once.
document.addEventListener("focusin", ({ target }) => { if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) target.autocomplete = "one-time-code"; }, true);

const app = createRoot(document.querySelector("#root")!);
try {
  // What the address asks for when a hospital's sign-in sends the person back here.
  const asked = new URLSearchParams(location.search), home = location.pathname.replace(/\/$/, "") === import.meta.env.BASE_URL.replace(/\/$/, "");
  // If the records are slow to arrive, the mark waits in the middle of the window.
  app.render(<Wait page label="Opening Throughline" />);
  await reload();
  app.render(<RouterProvider router={router} />);
  // Fetch the popups once the page is up, so each opens at once.
  setTimeout(() => { for (const load of popupFiles) void load().catch(() => {}); }, 1500);
  if (home && asked.size) {
    const source = /^[\w-]+$/.exec(asked.get("source") || "")?.[0], importing = asked.get("import");
    await router.navigate({ to: source || importing || asked.has("gather") || !db().demo ? "/records" : "/health", search: source && source !== "all" ? { source } : {}, replace: true });
    if (importing) openPopup("confirmImport", { importKey: importing });
    if (asked.has("gather")) openPopup("refresh", { returned: true });
    if (asked.has("syncError")) note(asked.get("syncError")!);
  }
  if (!asked.has("gather") && db().gather?.items.some((item) => item.status === "importing")) (await import("./areas/connect/GatherBanner.tsx")).followRefresh();
} catch (error) {
  // Nothing is drawn yet, so the page says what happened and offers the one thing to do.
  app.render(<section className="listcard notopen"><h2>{(error as Error).message}</h2><button type="button" className="btn primary" onClick={() => location.reload()}>Try Again</button></section>);
}
