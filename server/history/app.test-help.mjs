// What the tests that start the whole app share: waiting for it to be ready, stopping it, and the key its records are kept with.
import { once } from "node:events";

// Every store a test opens, here or in an app it starts, uses this key, so nothing is put in this computer's password store.
process.env.RECORDS_KEY = "TEST-TEST-TEST-TEST-TEST-TEST-TEST";

// A server a test runs. One that quits before it is ready says why, instead of leaving the test waiting.
export const started = (child) => new Promise((ready, failed) => { let said = ""; child.stderr.on("data", (text) => { said += text; }); child.stdout.once("data", ready); child.once("exit", (code) => failed(Error("The server quit with " + code + ". " + said))); });
export const stopped = async (child) => { if (child.exitCode !== null || child.signalCode) return; const done = once(child, "exit"); child.kill(); await done; };
