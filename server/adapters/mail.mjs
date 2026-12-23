// The patient's own email account, and handing one message to its mail server. Nothing here decides what a message says or
// when it goes.
import { Readable } from "node:stream";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import SMTPConnection from "nodemailer/lib/smtp-connection/index.js";

// Email goes out through the patient's own account. Its password stays in the environment and is never saved or shown.
export function mailAccount(env = process.env) {
  const user = env.MAIL_USER, pass = env.MAIL_PASSWORD, domain = (user || "").split("@")[1]?.toLowerCase();
  if (!user || !pass) return;
  const hosts = { "gmail.com": "smtp.gmail.com", "googlemail.com": "smtp.gmail.com", "icloud.com": "smtp.mail.me.com", "me.com": "smtp.mail.me.com", "yahoo.com": "smtp.mail.yahoo.com", "fastmail.com": "smtp.fastmail.com", "aol.com": "smtp.aol.com" };
  const host = env.MAIL_HOST || hosts[domain];
  if (!host) return;
  const port = Number(env.MAIL_PORT || (host === "smtp.mail.me.com" ? 587 : 465)), local = ["127.0.0.1", "localhost"].includes(host);
  // Anything that leaves this computer must be encrypted.
  return { user, options: { host, port, secure: port === 465, requireTLS: !local && port !== 465, auth: { user, pass }, connectionTimeout: 15000, socketTimeout: 60000 } };
}

// Hands one message to the mail server, and says whether its words were handed over. The server is given the words only once it
// has taken the sign-in, the sender, the recipient and DATA, so a failure before then surely sent nothing.
async function post(options, mail) {
  const compiled = new MailComposer(mail).compile(), envelope = compiled.getEnvelope(), raw = await compiled.build();
  let handed = false;
  const words = new Readable({ read() { handed = true; this.push(raw); this.push(null); } });
  const connection = new SMTPConnection(options);
  let broke;
  const broken = new Promise((_, reject) => { broke = reject; });
  broken.catch(() => {});
  connection.on("error", (error) => broke(error));
  const step = (work) => Promise.race([broken, new Promise((resolve, reject) => work((error, info) => error ? reject(error) : resolve(info)))]);
  try {
    await step((done) => connection.connect(done));
    if (connection.allowsAuth) await step((done) => connection.login(options.auth, done));
    await step((done) => connection.send(envelope, words, done));
  } catch (error) {
    throw Object.assign(error, { handed });
  } finally {
    connection.close();
  }
}

// MailComposer builds a message from its parts, for sending or for a draft the patient's email app can open.
export { MailComposer, post };
