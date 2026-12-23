import { createContext } from "react";
import type { Tags } from "./about.ts";
import type { Entry } from "./entries.ts";

// The entries as listed now, and what each is about. An open one reads its own from here, so the closed ones need not be drawn when the records change.
export const Entries = createContext<{ entries: Map<string, Entry>; about: Map<string, Tags> }>({ entries: new Map(), about: new Map() });
