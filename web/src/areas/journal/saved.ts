import { reload } from "../../lib/store.ts";
import { closePopup, note } from "../../ui/popup.tsx";

// How every form here ends: the popup goes, the page shows what changed, and a message says so.
export async function saved(words = "Saved.") { closePopup(); await reload(); note(words); }
