// Which events are appointments, worked out from the same events as My Health. Every count can be checked against the list it came from.
import type { Events, HealthEvent, RecordNode } from "../../lib/types.ts";
import { eventName, peopleOf, placesOf } from "../map/words.ts";

// How an appointment happened. Only what the records say: most paper records don't, and those are left unsorted, never called something.
export type CareKind = "In Person" | "Phone or Video";
// `open` is the entry it is on in My Health, under Problem Suggestions.
export interface Appointment { id: string; open: string; day: string; name: string; who: string[]; where: string[]; kind: CareKind | "" }

const day = /^\d{4}-\d\d-\d\d$/;
// A visit that did not happen.
const notHeld = new Set(["planned", "cancelled", "entered-in-error", "noshow"]);
// The rules by which the records say someone was seen. A prescription, an order or a signed plan is not a visit.
const seen = new Set(["visit", "labeled-visit", "note-heading", "you-saw", "my-appointment"]);
const savedOf = (e: HealthEvent, nodes: Map<string, RecordNode>) => (e.visits || []).map((id) => nodes.get(id)).filter((n): n is RecordNode => !!n);

// A visit that took place on a known day, or a therapy session that did. One whose every saved copy was canceled or entered by mistake did not happen.
export function isAppointment(e: HealthEvent, saved: RecordNode[]): boolean {
  if (!day.test(e.start) || e.precision !== "day") return false;
  if (saved.length && saved.every((n) => notHeld.has(n.encounterStatus || ""))) return false;
  if (e.kind === "visit") return true;
  return e.kind === "treatment" && (!e.end || e.end === e.start) && e.evidence.some((x) => seen.has(x.rule));
}
// How an appointment happened, when its saved visit says. Otherwise it is counted and left unsorted.
export function kindOf(saved: RecordNode[]): CareKind | "" {
  const words = saved.flatMap((n) => [n.mode, ...n.visitTypes || []]).filter(Boolean).join(" ");
  if (/virtual|phone|telephone|video|telehealth/i.test(words)) return "Phone or Video";
  if (/in.?person|ambulatory|office visit/i.test(words)) return "In Person";
  return "";
}

export function appointmentsIn(built: Events, nodes: RecordNode[], year: number, upTo = "9999"): Appointment[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return built.events.filter((e) => e.start.startsWith(String(year)) && e.start.slice(5) <= upTo).flatMap((e) => {
    const saved = savedOf(e, byId);
    return isAppointment(e, saved) ? [{ id: e.id, open: e.visits?.[0] || e.id, day: e.start, name: eventName(e), who: peopleOf(e), where: placesOf(e), kind: kindOf(saved) }] : [];
  }).sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0);
}

