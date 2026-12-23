// Which words the person sees when something goes wrong, and what the log keeps.
import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { failure, HttpError, logFault } from "./http.mjs";
import { bodies, problemWith } from "../../shared/contract.js";

test("a rule the patient broke says why, and a fault in the app says only that something went wrong", () => {
  assert.deepEqual(failure(Error("Choose a problem."), problemWith), { status: 400, words: "Choose a problem." });
  assert.deepEqual(failure(new HttpError(413, "Choose a file under 100 MB."), problemWith), { status: 413, words: "Choose a file under 100 MB." });
  assert.deepEqual(failure(new SyntaxError("Unexpected token"), problemWith), { status: 400, words: "Invalid request." });
  assert.deepEqual(failure(bodies.link.safeParse({ from: 1 }).error, problemWith), { status: 400, words: "Invalid request." });
  assert.deepEqual(failure(z.object({ a: z.string().max(1) }).safeParse({ a: "ab" }).error, problemWith), { status: 400, words: "That is too long." });
  const fault = failure(new TypeError("Cannot read properties of undefined (reading 'Knee pain')"), problemWith);
  assert.equal(fault.status, 500);
  assert.ok(!fault.words.includes("Knee"));
});

test("the log keeps where an error happened, never its words", (t) => {
  const said = [];
  t.mock.method(console, "error", (...parts) => said.push(parts.join(" ")));
  const error = new TypeError("Rosa Vale has a torn ligament");
  error.code = "E_TEST";
  logFault("A background task failed.", error);
  assert.equal(said.length, 1);
  assert.match(said[0], /^A background task failed\. TypeError E_TEST http\.test\.mjs:\d+$/);
  assert.ok(!said[0].includes("Rosa") && !said[0].includes("ligament"));
});
