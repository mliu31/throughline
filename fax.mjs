// Free faxes through GotFreeFax (https://www.gotfreefax.com/mcp-server), a service made for apps like this one.
// It emails the patient a link, and the fax goes out only after they click it. Nothing here can pay or buy.
export const faxPages = 3, faxDays = 5;
const home = "https://www.gotfreefax.com/mcp";
const short = (value) => String(value || "").replace(/\p{C}/gu, " ").replace(/\s+/g, " ").trim().slice(0, 200);

export function faxNumber(value) {
  const digits = String(value || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (!/^[\d\s().+-]+$/.test(value || "") || !/^[2-9]\d{2}[2-9]\d{6}$/.test(digits) || digits.startsWith("900")) throw Error("Enter a US or Canada fax number with its area code.");
  return digits;
}
// Counts the pages in a PDF this app wrote.
export const pageCount = (pdf) => (pdf.toString("latin1").match(/\/Type \/Page\b(?!s)/g) || []).length;

async function ask(name, args) {
  const url = new URL(process.env.FAX_URL || home);
  if (url.protocol !== "https:" && url.hostname !== "127.0.0.1") throw Error("FAX_URL must start with https.");
  let result;
  try {
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(60000), headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    result = (await response.json()).result;
  } catch { /* Reported below. */ }
  const words = result?.content?.find((item) => item.type === "text")?.text;
  if (typeof words !== "string") throw Error("The fax service did not answer. No fax was sent. Try again in a few minutes.");
  let answer = {};
  try { answer = JSON.parse(words) || {}; } catch { /* Errors come as plain words. */ }
  return { failed: result.isError === true, answer, words: short(words.replace(/^Error:\s*/, "")) };
}
export async function submitFax({ to, name, email, files }) {
  if (files.reduce((sum, { bytes }) => sum + pageCount(bytes), 0) > faxPages) throw Error("This is longer than the " + faxPages + " pages a free fax allows. Send it another way.");
  const { failed, answer, words } = await ask("send_free_fax", {
    fax_number: faxNumber(to), sender_name: name, sender_email: email, receiver_name: "Medical Records", cover_sheet: false,
    files: files.map((file) => ({ filename: file.name, content: file.bytes.toString("base64") })),
  });
  if (failed || !/^[\w-]{4,80}$/.test(answer.job_id || "")) {
    throw Error(answer.status === "page_limit_exceeded" ? "This is too long for a free fax. Send it another way." : "The fax service refused this. No fax was sent. It said: " + (answer.message ? short(answer.message) : words));
  }
  return answer.job_id;
}
export async function faxStatus(job) {
  const { failed, answer } = await ask("check_fax_status", { job_id: job });
  const status = String(answer.status || "").toLowerCase();
  if (failed || !["success", "failure"].includes(status)) return { status: "pending" };
  return { status: status === "success" ? "sent" : "failed", at: answer.completed_at, detail: short(answer.detail) };
}
