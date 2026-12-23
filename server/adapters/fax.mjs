// Free faxes through GotFreeFax (https://www.gotfreefax.com/mcp-server), a service made for apps like this one.
// It emails the patient a link, and the fax goes out only after they click it. Nothing here can pay or buy.
export const faxPages = 3;
const home = "https://www.gotfreefax.com/mcp";
const short = (value) => String(value || "").replace(/\p{C}/gu, " ").replace(/\s+/g, " ").trim().slice(0, 200);

export function faxNumber(value) {
  const digits = String(value || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (!/^[\d\s().+-]+$/.test(value || "") || !/^[2-9]\d{2}[2-9]\d{6}$/.test(digits) || digits.startsWith("900")) throw Error("Enter a US or Canada fax number with its area code.");
  return digits;
}
// Counts the pages in a PDF this app wrote.
export const pageCount = (pdf) => (pdf.toString("latin1").match(/\/Type \/Page\b(?!s)/g) || []).length;

// Failures that come before the request leaves this computer: the service was never reached, so it cannot have taken anything.
const unreached = (error) => /^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|EADDRNOTAVAIL|UND_ERR_CONNECT_TIMEOUT|CERT_|ERR_TLS_|UNABLE_TO_|DEPTH_ZERO_|SELF_SIGNED_)/.test(error?.cause?.code || "") || error?.cause?.message === "bad port";
// The service may have taken it, but its answer was lost on the way back. Only the service's own refusal is sure.
const unsure = () => Object.assign(Error("The fax service did not answer, so the fax may be on its way. Look for an email from GotFreeFax first. If it is not there, send it again."), { unsure: true, unheard: true });
async function ask(name, args) {
  const url = new URL(process.env.FAX_URL || home);
  if (url.protocol !== "https:" && url.hostname !== "127.0.0.1") throw Error("FAX_URL must start with https.");
  let reply, turnedAway = false;
  try {
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(60000), headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    // A 4xx answer is the service turning the call away before doing anything with it.
    turnedAway = response.status >= 400 && response.status < 500;
    reply = await response.json();
  } catch (error) {
    if (turnedAway) return { failed: true, answer: {}, words: "" };
    if (unreached(error)) throw Object.assign(Error("The fax service did not answer. No fax was sent. Try again in a few minutes."), { unheard: true });
    throw unsure();
  }
  // A JSON-RPC error that says the call itself could not be read is the service refusing it. Any other, such as a server
  // error (-32000 and below), may come after the service took the fax.
  if (reply?.error) {
    if (turnedAway || [-32700, -32600, -32601, -32602].includes(reply.error.code)) return { failed: true, answer: {}, words: short(reply.error.message) };
    throw unsure();
  }
  if (turnedAway) return { failed: true, answer: {}, words: "" };
  const words = reply?.result?.content?.find((item) => item.type === "text")?.text;
  if (typeof words !== "string") throw unsure();
  let answer = {};
  try { answer = JSON.parse(words) || {}; } catch { /* Errors come as plain words. */ }
  return { failed: reply.result.isError === true, answer, words: short(words.replace(/^Error:\s*/, "")) };
}
export async function submitFax({ to, name, email, files }) {
  if (files.reduce((sum, { bytes }) => sum + pageCount(bytes), 0) > faxPages) throw Error("This is longer than the " + faxPages + " pages a free fax allows. Send it another way.");
  const { failed, answer, words } = await ask("send_free_fax", {
    fax_number: faxNumber(to), sender_name: name, sender_email: email, receiver_name: "Medical Records", cover_sheet: false,
    files: files.map((file) => ({ filename: file.name, content: file.bytes.toString("base64") })),
  });
  if (failed || !/^[\w-]{4,80}$/.test(answer.job_id || "")) {
    const said = answer.message ? short(answer.message) : words;
    throw Error(answer.status === "page_limit_exceeded" ? "This is too long for a free fax. Send it another way." : "The fax service refused this. No fax was sent." + (said ? " It said: " + said : ""));
  }
  return answer.job_id;
}
// Where a fax stands. `answered` is the service saying the link was never clicked: only its own not-clicked words count, so a
// status it has never used before (a clicked fax retrying a busy line, say) keeps the fax waiting. `unknown` is the service
// saying it does not know the fax, as it may for an old one. Not hearing back about a fax says nothing about whether it went.
export async function faxStatus(job) {
  const { failed, answer, words } = await ask("check_fax_status", { job_id: job }).catch((error) => { throw error.unheard ? Error("The fax service did not answer. Try again in a few minutes.") : error; });
  const status = String(answer.status || "").toLowerCase();
  if (failed || !["success", "failure"].includes(status)) return { status: "pending", answered: !failed && ["awaiting_confirmation", "confirmation_required"].includes(status), unknown: failed && /\bnot found\b/i.test(words + " " + (answer.message || "")) };
  return { status: status === "success" ? "sent" : "failed", at: answer.completed_at, detail: short(answer.detail) };
}
