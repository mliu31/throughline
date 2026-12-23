// What the server hands the pages. Field names are the server's own. A question mark is a value that can be missing, and the page
// then leaves it out.
export type Kind = "document" | "request" | "problem" | "system" | "visit" | "test" | "treatment" | "note" | "condition" | "scan" | "imaging" | "background";
export interface Ref { id: string; display: string }
export interface FileInfo { title: string; contentType: string; available: boolean; reason?: string; absent?: boolean }
export interface Confirmed { gather: boolean; source?: string; platform?: string; count: number; added: number; incomplete: boolean }
export interface PaperWords { text: string; scanned: boolean; pages: number; read: number; problem?: string }
export interface Imaging {
  uid: string; folder: string; accession: string; orderedBy: string; types: string[]; images: number; files: number;
  series: { type: string; name: string; number: number; images: number; about?: string }[]; noReport?: boolean;
}
export interface RecordNode {
  id: string; kind: Kind; title: string; text: string; date?: string; when?: string; author: string; source: string; parent?: string; orderedBy?: string;
  hasRaw?: boolean; resourceType?: string; facts?: [string, string[]][]; searches?: string[]; reportType?: string; attachments?: FileInfo[];
  documentNumbers?: string[]; practiceSetting?: string; visitReason?: string; encounterReferences?: Ref[]; resultReferences?: Ref[]; requestReferences?: string[];
  requestNames?: string[]; requestedFor?: string; requestStatus?: string; requestIntent?: string; fromRequest?: string[];
  completed?: boolean; encounterStatus?: string; encounterStart?: string; specialty?: string; department?: string; organization?: string; visitTypes?: string[]; mode?: string;
  reasons?: string[]; diagnoses?: string[]; clinicians?: string[]; complaint?: string; diagnosis?: string; treatment?: string;
  mime?: string; ending?: string; importedAt?: string; fileKey?: string; fullText?: PaperWords; imaging?: Imaging;
  resolved?: boolean; resolvedOn?: string; outcome?: string; feedback?: string; paper?: string; group?: string;
  // Worked out by shared/history.js when records are listed under a visit.
  placedByPatient?: boolean; viaNote?: string; viaRequest?: string;
}
export interface Edge { id: string; from: string; to: string; label: string; evidence: string; enteredBy?: string; annotation?: string; enteredAt?: string }
export interface Source {
  name: string; vendor?: string; platform?: string; issuer?: string; practice?: string; sandbox?: boolean; manual?: boolean; mode?: string; lastSync?: string | null;
  patientId?: string; coverage?: Record<string, Coverage>; refusals?: Record<string, string>; notices?: unknown; granted?: string[];
}
// What one search of a health system brought back (shared/coverage.js).
export type CoverageReason = { code: "http"; status: number } | { code: "no-patient"; count: number }
  | { code: "unreachable" | "busy" | "unreadable" | "not-configured" | "limit" | "signed-out" };
export interface Coverage { got: number; of?: number; complete: boolean; reasons: CoverageReason[] }
export interface Person { name: string; birthDate: string; otherNames: string; address: string; phone: string; email: string; recordNumber?: string }
export type SendMethod = "email" | "fax" | "mail" | "online form" | "portal message" | "in person";
export type LetterKind = "request" | "late" | "incomplete";
export interface Contact { method: "email" | "fax" | "online form"; to: string; page: string; quote?: string; note?: string; otherSite?: boolean; options?: { to: string; quote: string; here?: boolean }[] }
export interface LetterPreview {
  email: { subject: string; text: string };
  letter: { from: string; to: string; date: string; title: string; identity: string; body: string[]; closing: string; list: string[]; listNote: string; signed: string };
  // What exactly goes out with these words. Send carries it back, bound to the way chosen.
  seal?: string;
}
export interface RecordRequest {
  id: string; hospital: string; source?: string; created: string; person: Person; wants: { scans: boolean; chart: boolean }; delivery: "disc" | "link";
  known: { title: string; date: string }[]; contact: string; way?: { method: SendMethod; to: string }; drafted?: unknown; signed: "drawn" | "typed";
  sent: { kind: LetterKind; method: SendMethod; date: string; to: string; delivered?: string }[]; extended?: boolean; missing?: string; done?: string; due: string; practice?: boolean; testPatient?: boolean;
  fax?: { status: string; to: string; date: string; kind: LetterKind; detail?: string; waiting?: boolean }; spareFaxes?: { to: string; date: string; kind: LetterKind }[]; preview?: Partial<Record<LetterKind, LetterPreview>>;
  state?: "draft" | "ready" | "sending" | "waiting" | "sent" | "extended" | "done"; outbox?: { kind: LetterKind; method: SendMethod; to: string; started: string; checked?: boolean };
  contacts: Contact[]; lookup?: { looking?: boolean; error?: string; date?: string; site?: string; page?: string; reason?: string; anyState?: boolean; typed?: string };
}
export interface GatherItem { id: string; name: string; status: "waiting" | "signing" | "importing" | "confirm" | "done" | "failed" | "skipped"; message?: string; records?: number; added?: number; incomplete?: boolean }
export interface Share { id: string; title: string; expires: string; revoked: boolean; created: string }
export interface Draft { id: string; transcript: string; text: string; created: string; consent: boolean }
export interface BriefSection { text: string; refs: string[] }
// The person's own records, a made-up case, or what the vendors' test systems sent.
export type WorkspaceId = "personal" | "demo" | "test";
// GET /api/state
export interface State {
  patient: string; birthDate?: string; demo: boolean; workspace: WorkspaceId; workspaces: WorkspaceId[]; nodes: RecordNode[]; edges: Edge[]; sources: Record<string, Source>; shares: Share[]; drafts: Draft[]; briefs: Record<string, BriefSection[]>;
  visitPlacements?: Record<string, { visitId: string; source: string; display: string }>; visitStories?: Record<string, { complaint?: string; diagnosis?: string; treatment?: string }>;
  notProblems?: unknown; integrationRequests?: { name: string; date: string }[]; contactDetails?: Person; portalReach?: Partial<Person>; hospitalContacts?: Record<string, { contacts: Contact[] }>;
  places?: Record<string, string>; onRecord?: { name?: string; birthDate?: string }; viewer: { port: number; installed: boolean }; refreshedAt: Record<string, string | null>; missingScans?: Record<string, number>;
  shareOnlyHere?: boolean; canLookUp?: boolean; mailFrom?: string; sandbox?: boolean; configured: Record<string, boolean>; athenaLogin?: boolean; suggestions: Record<string, { title: string }[]>; suggesting?: boolean;
  gather: { items: GatherItem[]; finished: boolean } | null; agentDrafts: { id: string; created: string; hospital: string; wants: { scans: boolean; chart: boolean }; contacts: Contact[] }[]; recordRequests: RecordRequest[];
}

// GET /api/events, worked out by schema.mjs. Never saved.
export type EventKind = "injury" | "note" | "visit" | "explanation" | "scan" | "treatment";
export interface Evidence { id: string; record: string; rule: string; quote: string; said: string; wrote: string }
export interface HealthEvent {
  id: string; kind: EventKind; title: string; start: string; end: string; precision: string; shown: string; dated: string; about?: string; people: string[]; places: string[];
  evidence: Evidence[]; records: string[]; visits?: string[]; vaccine?: boolean; helped?: "yes" | "little" | "no"; back?: "yes" | "no"; specialty?: string; test?: boolean; from?: string[];
}
export interface EventRecord { id: string; nodes: string[]; source: string; place: string; arrived: "portal" | "scan" | "me" | "paper"; type: string; title: string; date: string; test?: boolean }
export interface EventLink { event: string; problem: string; status: "confirmed" | "suggested" | "refused"; by: string; why: string }
export type Ask = { id?: string; kind: "date"; evidence: string; place: string; wrote: string; title: string; like?: string; shown?: string } | { id?: string; kind: "same"; evidence: string; with: string; places: [string[], string[]]; shown: [string, string] };
export interface Left { record: string; why: string }
export interface Chart { events: string[]; suggested: string[]; asks: Ask[]; left: Left[] }
// `found`: the records name it, and the patient has not taken it as theirs. `by` is "record" when a hospital named it, and "Jeff" when it is only a guess. `visits` and `records` are where it was named.
export interface EventProblem { id: string; title: string; date?: string; resolvedOn?: string; found?: boolean; by?: "record" | "Jeff"; visits?: string[]; records?: string[] }
export interface Events {
  records: EventRecord[]; events: HealthEvent[]; problems: EventProblem[]; links: EventLink[]; asks: Ask[]; left: Left[]; charts: Record<string, Chart>;
}
