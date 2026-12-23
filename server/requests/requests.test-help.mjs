// What several tests of records requests share: today, a made-up patient, a hospital's addresses, a free port, a letter written
// and read, and a mail server on this computer.
import net from "node:net";
import { once } from "node:events";
import * as requests from "./service.mjs";

const today = new Date().toLocaleDateString("en-CA"), day = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
const person = { name: "Pat Sample", birthDate: "1990-01-02", address: "1 Example St\nSampletown", phone: "555-0100", email: "pat@example.com" };
const ask = (hospital) => ({ ...person, others: [hospital], scans: true, chart: true, typedSignature: true });
const faxTo = "(608) 555-0199", emailTo = "records@lakeside.example";
const freePort = async () => { const probe = net.createServer(); probe.listen(0, "127.0.0.1"); await once(probe, "listening"); const { port } = probe.address(); probe.close(); await once(probe, "close"); return port; };

// A mail server on this computer. It keeps what it is given and delivers nothing. `hold` keeps its answer back until released:
// the moment a message is in the server's hands but not yet confirmed. `drop` hangs up instead of confirming.
async function mailbox(t, { hold = false, drop = false } = {}) {
  const held = [], waiters = [], box = { letters: [], count: 0 };
  // Resolves once `n` messages have been handed over.
  box.arrival = (n = 1) => new Promise((resolve) => { if (box.count >= n) resolve(); else waiters.push([n, resolve]); });
  box.release = () => { while (held.length) held.shift()(); };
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
          box.letters.at(-1).message = part;
          box.count++;
          for (const [n, resolve] of waiters) if (box.count >= n) resolve();
          if (drop) { socket.destroy(); return; }
          const answer = () => socket.write("250 ok\r\n");
          if (hold) held.push(answer); else answer();
        } else if (/^EHLO/i.test(part)) socket.write("250-test\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH/i.test(part)) socket.write(Buffer.from(part.split(" ")[2], "base64").toString().endsWith("\0right") ? "235 ok\r\n" : "535 no\r\n");
        else if (/^RCPT/i.test(part)) { box.letters.push({ to: part.match(/<(.*)>/)[1] }); socket.write("250 ok\r\n"); }
        else if (/^DATA/i.test(part)) { reading = true; socket.write("354 go\r\n"); }
        else if (/^QUIT/i.test(part)) socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { box.release(); server.close(); });
  box.port = server.address().port;
  box.env = { MAIL_USER: "pat@example.com", MAIL_PASSWORD: "right", MAIL_HOST: "127.0.0.1", MAIL_PORT: String(box.port) };
  return box;
}
const make = async (db, files, hospital) => { const [id] = await requests.create(db, ask(hospital), files); return db.recordRequests.find((r) => r.id === id); };
const digest = (db, files, request, method, to, kind = "request") => requests.digestFor(db, { id: request.id, kind, method, to }, files);
const fax = (db, files, request, kind = "request") => requests.sendFax(db, { id: request.id, kind, to: faxTo, digest: digest(db, files, request, "fax", faxTo, kind) }, files);

export { ask, day, digest, emailTo, fax, faxTo, freePort, mailbox, make, person, today };
