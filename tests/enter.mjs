// How a test opens a throughline it started on `dir`: the address that copy printed, traded for its session cookie.
import { readFileSync } from "node:fs";
import { launchFile } from "../server/http/auth.mjs";

export async function enter(dir) {
  const opened = await fetch(readFileSync(launchFile(dir), "utf8"), { redirect: "manual" });
  return opened.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
}
