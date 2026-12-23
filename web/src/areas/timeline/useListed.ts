import { useMemo } from "react";
import { useDb, useEvents } from "../../lib/store.ts";
import { everything, listed } from "./entries.ts";

// Every entry there is, for the page and for the popups it opens. Before the events are here, only the saved visits are.
export function useListed() {
  const { nodes, edges, sources, visitPlacements } = useDb(), { events } = useEvents();
  const held = useMemo(() => everything({ nodes, edges, sources, ...(visitPlacements ? { visitPlacements } : {}) }), [nodes, edges, sources, visitPlacements]);
  return { held, all: useMemo(() => listed(held, nodes, events), [held, nodes, events]), events };
}
