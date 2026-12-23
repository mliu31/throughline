// Small things every area needs: a new secret and its fingerprint, words made safe for a page, today and now, and what a
// person typed, cut to size and checked.
import { createHash, randomBytes } from "node:crypto";

export const token = () => randomBytes(32).toString("base64url"),
  hash = (s) => createHash("sha256").update(s).digest("hex");
export const escape = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]),
  );
// The patient's own calendar day, as the browser counts it. UTC would be tomorrow every evening in America.
export const now = () => new Date().toISOString(), today = () => new Date().toLocaleDateString("en-CA");
export function txt(v, max = 10000) {
  return String(v || "").trim().slice(0, max);
}
export function required(v) {
  if (!v) throw Error("Complete the required fields.");
  return v;
}
export function date(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw Error("Choose a valid date.");
  return v;
}
