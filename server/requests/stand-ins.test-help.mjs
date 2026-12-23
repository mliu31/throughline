// A mail server and a fax service on this computer that can be told where to stop, for tests of what the app says when a
// letter surely went, may have gone, or surely did not. Neither delivers anything.
import http from "node:http";
import net from "node:net";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { openStore } from "../adapters/store.mjs";
import { digest, emailTo, person } from "./requests.test-help.mjs";
import * as requests from "./service.mjs";

async function tempStore(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "throughline-review-")), store = openStore(dir);
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  return store.files;
}
function useEnv(t, env) {
  const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  t.after(() => { for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value; });
  Object.assign(process.env, env);
}
// A mail server on this computer. `mode` says where it stops: "ok", "hangup" (after EHLO, before anything of the message),
// "refuse-data" (DATA answered 554), or "drop" (hangs up once the message's words have arrived).
async function mailbox(t, mode = "ok") {
  const box = { mode, letters: 0 };
  const server = net.createServer((socket) => {
    let body = "", reading = false;
    socket.on("error", () => {});
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      body += chunk;
      for (;;) {
        const end = reading ? body.indexOf("\r\n.\r\n") : body.indexOf("\r\n");
        if (end < 0) return;
        const part = body.slice(0, end);
        body = body.slice(end + (reading ? 5 : 2));
        if (reading) {
          reading = false;
          box.letters++;
          if (box.mode === "drop") return socket.destroy();
          socket.write("250 ok\r\n");
        } else if (/^EHLO/i.test(part)) {
          if (box.mode === "hangup") return socket.destroy();
          socket.write("250-test\r\n250 AUTH PLAIN\r\n");
        } else if (/^AUTH/i.test(part)) socket.write("235 ok\r\n");
        else if (/^DATA/i.test(part)) {
          if (box.mode === "refuse-data") socket.write("554 no\r\n");
          else { reading = true; socket.write("354 go\r\n"); }
        } else if (/^QUIT/i.test(part)) socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  useEnv(t, { MAIL_USER: "pat@example.com", MAIL_PASSWORD: "right", MAIL_HOST: "127.0.0.1", MAIL_PORT: String(server.address().port) });
  return box;
}
// A fax service that answers the way GotFreeFax documents. A fax waits for the click (`status[job]` unset) until told otherwise.
// `send` is how the next send_free_fax is answered: "ok", "lose" (taken, but the answer never comes back), "refuse",
// "internal" (a JSON-RPC internal error), "turned away" (a 4xx answer with no JSON) or "broken" (a 5xx answer with no JSON).
// `hold` keeps each fax's answer back until release().
async function faxService(t) {
  const service = { jobs: [], status: {}, send: "ok", hold: false, held: [], arrived: null, checks: 0 };
  let arrive = () => {};
  service.next = () => { service.arrived = new Promise((resolve) => { arrive = resolve; }); };
  service.release = () => { while (service.held.length) service.held.shift()(); };
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { name, arguments: args } = JSON.parse(body).params;
    const answer = (value, isError = false) => res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { isError, content: [{ type: "text", text: JSON.stringify(value) }] } }));
    if (name === "check_fax_status") {
      service.checks++;
      if (service.status[args.job_id] === "unknown") return answer("Error: Fax job not found", true);
      const status = service.status[args.job_id] || "awaiting_confirmation";
      return answer({ status, completed_at: new Date().toISOString(), detail: status === "failure" ? "Busy line" : "" });
    }
    if (service.send === "refuse") return answer({ status: "invalid_fax_number", message: "That number is blocked." }, true);
    if (service.send === "internal") return res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32603, message: "Internal error" } }));
    if (service.send === "turned away") return res.writeHead(429).end("Too many");
    if (service.send === "broken") return res.writeHead(502).end("<html>");
    const job = "JOB" + (service.jobs.length + 1);
    service.jobs.push(job);
    if (service.send === "lose") return res.socket.destroy();
    const reply = () => answer({ status: "confirmation_required", job_id: job });
    if (service.hold) { service.held.push(reply); arrive(); } else reply();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  service.url = "http://127.0.0.1:" + server.address().port;
  t.after(() => { service.release(); server.closeAllConnections(); server.close(); });
  useEnv(t, { FAX_URL: service.url });
  return service;
}
const make = async (db, files, hospital = "Lakeside") => { const [id] = await requests.create(db, { ...person, others: [hospital], scans: true, chart: true, typedSignature: true }, files); return db.recordRequests.find((r) => r.id === id); };
const email = (db, files, request, kind = "request") => requests.send(db, { id: request.id, kind, to: emailTo, digest: digest(db, files, request, "email", emailTo, kind) }, files);
const check = async (db, files, request) => (await requests.checkFax(db, { id: request.id }, files))(db).status;

export { check, email, faxService, mailbox, make, tempStore, useEnv };
