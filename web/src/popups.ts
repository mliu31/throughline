import { lazy, type ComponentType } from "react";
import type { Review } from "./areas/import/bringing.ts";
import type { SharedReport } from "./areas/report/share.ts";
import type { GatherItem, LetterKind } from "./lib/types.ts";

// Every popup in the app and what it needs to open. Any page can open any of them: openPopup("record", { id }).
export interface PopupProps {
  // connect: adding and refreshing health systems
  addData: {}; healthSystem: {}; epicSearch: {}; setUpSystem: { what: string }; confirmImport: { importKey: string }; // `returned` is coming back from a hospital's sign-in. `items` is what an import brought.
  refresh: { returned?: boolean; items?: GatherItem[]; another?: boolean };
  // import: files, scans, papers and visits typed in
  importData: { error?: string }; scanReview: { id: string; review?: Review; papers?: File[] }; visitForm: { files?: File[]; link?: string };
  // record. `from` is the record it was opened from
  record: { id: string; from?: string }; rawData: { id: string }; viewerMissing: {};
  // timeline: what a person says about a visit
  visitNotes: { visitId: string; field?: "complaint" | "diagnosis" | "treatment" }; placeVisit: { recordId: string }; linkRecords: { visitId: string };
  // report: `report` is the sheet as it is on screen
  share: { id: string; report: SharedReport }; revoke: { id: string };
  // entries and the rest
  entry: { kind?: "note" | "problem" }; resolution: { id: string }; scribe: {}; draft: { id: string };
  integration: {}; workspace: {};
  // requests: `places` are hospital names already chosen
  requestRecords: { places?: string[] }; requestReview: { ids?: string[] }; requestTrack: { id: string }; requestExtend: { id: string }; requestFaxCancel: { id: string }; requestDelete: { id: string };
  requestLetter: { id: string; kind?: LetterKind };
  // map
  eventRecords: { title: string; ids: string[] };
}
export type PopupName = keyof PopupProps;
type Area = () => Promise<Record<string, unknown>>;
// What each lazy popup is, and which file it comes from.
const origin = new Map<unknown, [Area, string]>(), arrived = new Map<Area, Record<string, unknown>>();
const from = <P,>(area: Area, name: string) => { const later = lazy(async () => ({ default: (await area())[name] as ComponentType<P> })); origin.set(later, [area, name]); return later; };
const connect = () => import("./areas/connect/popups.tsx"), bring = () => import("./areas/import/popups.tsx"), record = () => import("./areas/record/popups.tsx"), timeline = () => import("./areas/timeline/popups.tsx"),
  journal = () => import("./areas/journal/popups.tsx"), report = () => import("./areas/report/popups.tsx"), requests = () => import("./areas/requests/popups.tsx"), map = () => import("./areas/map/popups.tsx");
// React waits a moment before it shows something that loads later, even when it is already here. So once an area's file has come, its popups are drawn directly.
export const popupNow = (name: PopupName) => { const [area, its] = origin.get(popups[name])!; return (arrived.get(area)?.[its] ?? popups[name]) as ComponentType; };
export const popupFiles = [connect, bring, record, timeline, journal, report, requests, map].map((area) => async () => { arrived.set(area, await area()); });
// Each area's popups.tsx exports a component for each of its names, with a capital first letter.
export const popups: { [N in PopupName]: ComponentType<PopupProps[N]> } = {
  addData: from(connect, "AddData"), healthSystem: from(connect, "HealthSystem"), epicSearch: from(connect, "EpicSearch"), setUpSystem: from(connect, "SetUpSystem"), confirmImport: from(connect, "ConfirmImport"), refresh: from(connect, "Refresh"),
  importData: from(bring, "ImportData"), scanReview: from(bring, "ScanReview"), visitForm: from(bring, "VisitForm"),
  record: from(record, "Record"), rawData: from(record, "RawData"), viewerMissing: from(record, "ViewerMissing"),
  visitNotes: from(timeline, "VisitNotes"), placeVisit: from(timeline, "PlaceVisit"), linkRecords: from(timeline, "LinkRecords"),
  entry: from(journal, "Entry"), resolution: from(journal, "Resolution"), share: from(report, "Share"), revoke: from(report, "Revoke"), scribe: from(journal, "Scribe"),
  draft: from(journal, "Draft"), integration: from(journal, "Integration"), workspace: from(journal, "Workspace"),
  requestRecords: from(requests, "RequestRecords"), requestReview: from(requests, "RequestReview"), requestTrack: from(requests, "RequestTrack"), requestExtend: from(requests, "RequestExtend"),
  requestFaxCancel: from(requests, "RequestFaxCancel"), requestDelete: from(requests, "RequestDelete"), requestLetter: from(requests, "RequestLetter"),
  eventRecords: from(map, "EventRecords"),
};
