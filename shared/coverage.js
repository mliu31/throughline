// What one search of a health system brought back. The import writes it once and every screen reads it from here.
//
//   { got: 12, complete: true, reasons: [] }
//   { got: 2, of: 3, complete: false, reasons: [{ code: "http", status: 403 }, { code: "limit" }] }
//
// `got` is how many records came. `of` is how many were asked for, when the import knew (a record another one points to).
// A search is complete when nothing stood in its way. Each reason says what did:
//   http            the source answered with an error status
//   unreachable     the source could not be reached, even after waiting and asking again
//   busy            the source kept answering that it was too busy, so the import stopped asking it
//   unreadable      the source's answer could not be read, or its pages led back to one already read
//   no-patient      `count` records did not say whose they are, so they were left out
//   not-configured  this copy of the app does not ask for this kind of record
//   limit           there were more of them than one import fetches
//   signed-out      the sign-in ended before this search finished
// What the source said in its own words is kept apart, in the source's `refusals`.
export function searched(got, reasons = [], of) {
  return { got, ...(of === undefined ? {} : { of }), complete: !reasons.length, reasons };
}

// Imports saved before coverage was typed wrote a line: "2 of 3 retrieved · incomplete (403, lookup limit reached)".
// Migration 5 rewrites saved ones. This reads any that still come by, such as a stand-in's. Only "12 retrieved" or
// "2 of 3 retrieved", with nothing after it, is complete. A line that says more and gives no reason the app can read
// is incomplete, and unreadable.
function fromLine(line) {
  const [, got, of] = /^(\d+)(?: of (\d+))? retrieved/.exec(line) || [];
  const said = /incomplete \((.*)\)/i.exec(line)?.[1];
  if (got === undefined && said === undefined) return null;
  const reasons = (said ? said.split(", ") : []).map((part) => {
    if (/^\d{3}$/.test(part)) return { code: "http", status: Number(part) };
    const unclear = /^(\d+) not read: no clear patient$/.exec(part);
    if (unclear) return { code: "no-patient", count: Number(unclear[1]) };
    return { code: { "read error": "unreadable", "lookup limit reached": "limit", "order and referral access not configured": "not-configured" }[part] || "unreadable" };
  });
  if (!reasons.length && !/^\d+(?: of \d+)? retrieved$/.test(line)) reasons.push({ code: "unreadable" });
  return searched(Number(got || 0), reasons, of === undefined ? undefined : Number(of));
}

// The typed value, whatever was saved. Anything that is not a search's result is null, so a vendor's own words, or the
// reason a file did not open, read as words.
export function coverageOf(value) {
  if (typeof value === "string") return fromLine(value);
  if (!value || typeof value !== "object" || !Array.isArray(value.reasons)) return null;
  return value;
}
// A value from a source's coverage, which is always a search's result. One that cannot be read as one ("failed", "") is a
// search that did not come back whole, for a reason the app cannot read. Nothing there is null.
export function resultOf(value) {
  if (value === undefined || value === null) return null;
  return coverageOf(value) || searched(0, [{ code: "unreadable" }]);
}
export const incomplete = (value) => resultOf(value)?.complete === false;
export const someIncomplete = (coverage) => Object.values(coverage || {}).some(incomplete);
// The source turned this search down, rather than failing to send it.
export const refusedBySource = (value) => !!coverageOf(value)?.reasons.some((reason) => reason.code === "http" && reason.status === 403);
// The same search, with nothing left standing in its way.
export const settled = (value) => ({ ...coverageOf(value), complete: true, reasons: [] });
