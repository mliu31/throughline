import { useEffect } from "react";
import { api } from "../../lib/api.ts";
import { changed, loadEvents, state } from "../../lib/store.ts";
import { inHand } from "./TagLine.tsx";

// The computer reads new records in the background, so its suggestions arrive while the page is open. Nothing changes under a tag the person is on: it waits for the next look.
export function useSuggestions(waiting: boolean | undefined) {
  useEffect(() => {
    if (!waiting) return;
    let timer: ReturnType<typeof setTimeout>, gone = false;
    const look = async () => {
      const asked = state.db;
      try {
        const found = await api("suggestions");
        if (gone) return;
        if (state.db === asked && asked && !inHand.size) {
          const more = JSON.stringify(found.suggestions) !== JSON.stringify(asked.suggestions);
          state.db = { ...asked, ...found };
          changed();
          if (more) void loadEvents();
        }
      } catch { /* The next look tries again. */ }
      if (!gone) timer = setTimeout(look, 8000);
    };
    timer = setTimeout(look, 8000);
    return () => { gone = true; clearTimeout(timer); };
  }, [waiting]);
}
