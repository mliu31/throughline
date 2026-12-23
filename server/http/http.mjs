// How the app answers a request: errors that carry their status, answers that are not JSON, bodies read up to a limit, and a
// log that never holds a patient's words. Nothing here knows about records.

// A refusal with its status. Its message is for the patient to read.
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
// An answer that is not plain JSON: a page, a file, a redirect, or JSON with a status other than 200.
export class Reply {
  constructor(status, body, type = "application/json", headers = {}) {
    Object.assign(this, { status, body, type, headers });
  }
}
export const reply = (status, body, type, headers) => new Reply(status, body, type, headers);
export const redirect = (location) => new Reply(303, "", "", { Location: location });

// The whole body, refused once it passes `max` bytes.
export async function readBody(req, max, tooBig) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > max) throw new HttpError(413, tooBig);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

// Errors a route meant (a rule the patient broke) say why. Anything else is a fault in the app: the patient is told only that
// something went wrong, and the log keeps where it happened.
const faults = [TypeError, RangeError, ReferenceError, EvalError];
export function failure(error, problemWith) {
  if (error instanceof HttpError) return { status: error.status, words: error.message };
  if (error?.name === "ZodError") return { status: 400, words: problemWith(error) };
  if (error instanceof SyntaxError) return { status: 400, words: "Invalid request." };
  if (faults.some((kind) => error instanceof kind)) return { status: 500, words: "Something went wrong. Try again.", fault: true };
  return { status: 400, words: error?.message || "Request failed." };
}

// One line for the person running the app. Only the kind of error and where in the code it was: never its message, an address's
// query or a body, because any of those can hold a name, a diagnosis or a record.
export function logFault(what, error) {
  const at = String(error?.stack || "").split("\n").find((line) => /\.(mjs|js):\d+/.test(line) && !line.includes("node_modules"));
  const place = at?.match(/([\w.-]+\.m?js):(\d+)/);
  console.error(what, [error?.name, error?.code, place && place[1] + ":" + place[2]].filter(Boolean).join(" "));
}

// Vite's own messages under npm run dev quote what a page asked for, query and all, and a query can hold what the patient typed.
// One that names a refused request says only that it was refused. Any other loses whatever follows a "?" in a path.
const refusals = [[/outside of Vite serving allow list/, "A page asked for a file outside the folders it may read, and was refused."],
  [/Malformed URI sequence/, "A page asked for an address that cannot be read, and was refused."]];
export const quiet = (message) => refusals.find(([kind]) => kind.test(message))?.[1] ?? String(message).replace(/\?[^\n]*/g, "");
export const quietLog = (logger) => ({ ...logger, ...Object.fromEntries(["info", "warn", "warnOnce", "error"].map((level) => [level, (message, options) => logger[level](quiet(message), options)])) });
