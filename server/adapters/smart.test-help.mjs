// What the import tests for smart.mjs share: a made up patient, the answers a stand-in FHIR server gives, and one sign-in
// that brings them into a workspace.

import { seed, vendors } from "../records/model.mjs";
import * as smart from "./smart.mjs";

export const pid = "sam", birthDate = "1980-02-03", identity = "https://auth.example";

export const bundle = (...resources) => Response.json({ resourceType: "Bundle", entry: resources.map((resource) => ({ resource })) });
export const visit = (id, more = {}) => ({ resourceType: "Encounter", id, subject: { reference: "Patient/" + pid }, period: { start: "2026-03-01" }, ...more });
export const status = (code, headers = {}, body = null) => new Response(body && JSON.stringify(body), { status: code, headers });
export const words = (text) => new Response(text, { headers: { "content-type": "text/plain" } });

// The search a request is for: "Encounter", or "Condition · problem-list-item" as the import names it.
export const labelOf = (u) => {
  const type = u.pathname.split("/").pop(), category = u.searchParams.get("category") || (u.searchParams.has("type") ? "type=" + u.searchParams.get("type") : "");
  return category ? type + " · " + category : type;
};
export const isFile = (u) => /\/(Binary|Media)\//.test(u.pathname);
export const earlier = "2026-01-01T00:00:00.000Z";

export const workspace = () => ({ ...seed(true), birthDate, sources: { epic: { ...vendors.epic, mode: "Unconnected", lastSync: null } } });
export async function importInto(db) {
  const launch = new URL(await smart.begin("epic", "one-session", "http://localhost:5173/oauth/callback"));
  const key = await smart.receive(new URLSearchParams({ code: "c", state: launch.searchParams.get("state") }), "one-session");
  return smart.confirm(key, "one-session", db);
}
