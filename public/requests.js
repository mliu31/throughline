// The screens for asking hospitals for records. The letters and deadlines come from the server.
import { doneButton, esc, icon } from "./icons.js";

const link = (path, request, extra = {}) => "/api/" + path + "?" + new URLSearchParams({ id: request.id, ...extra });
const days = (count) => count + (count === 1 ? " day" : " days");
const names = { request: "Request", late: "Overdue notice", incomplete: "Missing records notice" };
const methods = { email: "email", fax: "fax", mail: "mail", "online form": "the hospital’s online form", "portal message": "a portal message", "in person": "hand, in person" };

export function requestStatus(request, today) {
  const first = request.sent.find((item) => item.kind === "request");
  if (request.done) return { step: "done", text: "Finished" };
  if (request.fax?.waiting) return { step: "fax", text: "Click the link in your email to send the fax" };
  if (!first) {
    const ways = (request.contacts || []).map(({ method }) => method);
    return { step: "write", text: request.lookup?.looking ? "Finding the records office" : request.practice || request.testPatient || !ways.length ? "Letter ready. Not sent yet." : "Ready to send by " + ways.join(" or ") };
  }
  const left = Math.round((Date.parse(request.due) - Date.parse(today)) / 86400000);
  return left < 0 ? { step: "late", text: "Overdue by " + days(-left) } : { step: "wait", text: left ? "Answer due in " + days(left) : "Answer due today" };
}

export function requestScreens({ api, modal, form, field, input, textarea, action, fmt, note, reload, today, dialog, state }) {
  const all = () => state().recordRequests || [];
  const find = (id) => all().find((request) => request.id === id);
  const letterLink = (request, kind = "request", label = "Read the letter") =>
    '<a class="btn" target="_blank" rel="noopener" href="' + esc(link("request-letter", request, { kind })) + '">' + icon("document", 16) + esc(label) + "</a>";

  function row(request) {
    const { step, text } = requestStatus(request, today()), first = request.sent.find((item) => item.kind === "request");
    const asked = [request.wants.scans && "original scans", request.wants.chart && "full medical record"].filter(Boolean).join(" and ");
    const fax = request.fax, faxNote = !fax ? "" : fax.waiting ? "GotFreeFax emailed " + request.person.email + ". Nothing is faxed to " + fax.to + " until you click the link. It works for five days. After you click, delivery can take a few minutes."
      : fax.status === "failed" ? "The fax to " + fax.to + " did not go through." + (fax.detail ? " The fax service said: " + fax.detail : "") + " You can send it again." : "The link for your fax has expired. You can send it again.";
    const buttons = {
      fax: action("Check now", "requestFaxCheck", "refresh", "btn", request.id) + letterLink(request, fax?.kind) + action("Cancel fax", "requestFaxCancel", "", "textbtn", request.id),
      write: action("Send", "requestSend", "arrow", "btn primary", request.id) + letterLink(request) + action("Delete", "requestRemove", "", "textbtn", request.id),
      wait: action("Records arrived", "requestArrived", "check", "btn", request.id) + (request.extended ? "" : action("They asked for more time", "requestExtended", "", "textbtn", request.id)) + letterLink(request),
      late: action("Send overdue notice", "requestLate", "arrow", "btn primary", request.id) + action("Records arrived", "requestArrived", "check", "btn", request.id) +
        (request.extended ? "" : action("They asked for more time", "requestExtended", "", "textbtn", request.id)) + letterLink(request),
      done: letterLink(request) + action("Reopen", "requestReopen", "", "textbtn", request.id),
    }[step];
    return '<li class="recordrequest ' + step + '"><div><strong>' + esc(request.hospital) + '</strong><span class="requeststatus">' + esc(text) + "</span></div><p class=\"meta\">" +
      esc("Asked for " + asked + (first ? " · Due " + fmt(request.due, true) + (request.extended ? " with the one extension" : "") : "")) + "</p>" +
      (request.sent.length ? '<p class="meta">' + request.sent.map((item) => esc(names[item.kind] + " sent " + fmt(item.date, true) + " by " + methods[item.method] + (item.to ? " to " + item.to : "") + (item.delivered ? ". Delivered." : ""))).join("<br>") + "</p>" : "") +
      (faxNote ? '<p class="' + (fax.waiting ? "meta" : "scanwarning") + '">' + esc(faxNote) + "</p>" : "") +
      '<div class="formactions">' + buttons + "</div></li>";
  }
  function draftRow(draft) {
    const { wants, contacts } = draft;
    return '<li class="recordrequest"><div><strong>' + esc(draft.hospital) + '</strong><span class="requeststatus">Draft from your agent</span></div><p class="meta">' +
      esc("Asks for " + [wants.scans && "original scans", wants.chart && "full medical record"].filter(Boolean).join(" and ") + (contacts.length ? "" : " · No address found yet")) + "</p>" + contacts.map((contact) => '<p class="meta">' + esc(contact.method === "online form" ? "Online form" : contact.method === "fax" ? "Fax " + contact.to : "Email " + contact.to) + "</p>" + found(contact)).join("") +
      '<div class="formactions">' + action("Review", "requestReview", "document", "btn primary", draft.id) + action("Delete", "requestDraftRemove", "", "textbtn", draft.id) + "</div></li>";
  }
  // Looks for delivery while the page is open, so the due date starts by itself.
  let watching;
  function watchFaxes(wait = 4000) {
    clearTimeout(watching);
    const waiting = all().filter((request) => request.fax?.waiting);
    if (waiting.length) watching = setTimeout(async () => {
      const answers = document.hidden ? [] : await Promise.all(waiting.map(({ id }) => api("request-fax-check", { id }).catch(() => ({}))));
      if (answers.some(({ status }) => status === "sent" || status === "failed")) await reload().catch(() => {});
      else watchFaxes(60000);
    }, wait);
  }
  // Shows the addresses as soon as a lookup ends.
  let finding;
  function watchLookups() {
    clearTimeout(finding);
    const looking = all().filter((request) => request.lookup?.looking).map(({ id }) => id);
    if (looking.length) finding = setTimeout(async () => {
      const now = await api("state").catch(() => null);
      if (!now || looking.every((id) => now.recordRequests.find((request) => request.id === id)?.lookup?.looking)) return watchLookups();
      await reload().catch(() => {});
      const shown = dialog.open && dialog.querySelector("[data-looking]")?.dataset.looking, request = shown && find(shown);
      if (request && !request.lookup?.looking) send(request);
    }, 1500);
  }
  const section = () => {
    const drafts = state().agentDrafts || [];
    const open = all().filter((request) => !request.done), done = all().filter((request) => request.done);
    if (!all().length && !drafts.length) return "";
    const order = { fax: 0, late: 1, write: 2, wait: 3 };
    watchFaxes();
    watchLookups();
    open.sort((a, b) => order[requestStatus(a, today()).step] - order[requestStatus(b, today()).step] || (a.due || "").localeCompare(b.due || ""));
    // What the patient has to do stands out. What a hospital has to do, and what is over, stays folded away.
    const waiting = open.filter((request) => requestStatus(request, today()).step === "wait"), yours = open.filter((request) => !waiting.includes(request));
    const fold = (label, requests) => requests.length ? '<details class="requestfold"><summary>' + icon("next", 14) + "<span>" + esc(label) + "</span></summary><ul>" + requests.map(row).join("") + "</ul></details>" : "";
    return '<section class="requests" aria-label="Records requests">' + (yours.length || drafts.length ? '<div class="requesttodo"><h2>Pending Medical Records Requests</h2><ul>' + drafts.map(draftRow).join("") + yours.map(row).join("") + "</ul></div>" : "") +
      fold("Waiting for " + (waiting.length === 1 ? waiting[0].hospital : waiting.length + " hospitals") + " to answer" + (waiting.length ? " · " + (waiting.length === 1 ? "due " : "next due ") + fmt(waiting[0].due, true) : ""), waiting) + fold("Finished requests (" + done.length + ")", done) + "</section>";
  };

  function write(only) {
    const picked = only && new Set(JSON.parse(only));
    const db = state(), busy = new Set(all().filter((r) => !r.done).map((r) => r.hospital.toLowerCase()));
    const sources = Object.entries(db.sources);
    modal("Request records by letter", form("recordRequest",
      "<p>throughline writes one letter for each hospital. You read and send each one. Nothing is sent yet.</p>" +
      '<fieldset><legend>Hospitals and clinics</legend>' + sources.map(([key, source]) => {
        const waiting = busy.has(source.name.toLowerCase());
        return '<label class="choice"><input type="checkbox" name="source" value="' + esc(key) + '"' + (waiting || source.sandbox ? " disabled" : !picked || picked.has(key) ? " checked" : "") + "><span>" + esc(source.name) + (source.sandbox ? " <small>Test system, not a real hospital</small>" : waiting ? " <small>Already requested</small>" : "") + "</span></label>";
      }).join("") + field("others", "Any others, one per line", textarea("others", "", false)) + "</fieldset>" +
      '<fieldset><legend>What to ask for</legend><label class="choice"><input type="checkbox" name="scans" checked><span>All my scans, as original DICOM files</span></label>' +
      '<label class="choice"><input type="checkbox" name="chart" checked><span>My full medical record</span></label>' +
      '<label class="choice"><input type="checkbox" name="listScans" checked><span>Add a list of the scans I only have a report for <small>It shows the name and date of each one</small></span></label></fieldset>' +
      '<fieldset><legend>How to get them</legend><label class="choice"><input type="radio" name="delivery" value="link" checked><span>A secure download link by email</span></label>' +
      '<label class="choice"><input type="radio" name="delivery" value="disc"><span>A disc or USB drive by mail</span></label></fieldset>' +
      aboutYou() +
      '<p class="meta">These details stay on this computer, in your letters.</p>', "Write the letters"));
    signaturePad();
  }
  // Sandbox records belong to a made-up patient, whose name must not go on a real letter.
  const madeUp = (db) => Object.values(db.sources).some((source) => source.sandbox && source.lastSync) && (db.contactDetails?.name || db.patient).toLowerCase() === db.patient.toLowerCase();
  const aboutYou = () => {
    const db = state(), known = { ...db.contactDetails }, saved = db.savedSignature;
    const made = madeUp(db);
    if (made) known.name = known.birthDate = "";
    return '<fieldset><legend>About you</legend>' + field("name", "Full legal name", input("name", known.name || (made || db.patient === "My workspace" ? "" : db.patient))) +
      field("birthDate", "Date of birth", input("birthDate", known.birthDate || (made ? "" : db.birthDate) || "", "date")) + field("otherNames", "Other names on your records (optional)", input("otherNames", known.otherNames || "", "text", false)) +
      field("address", "Mailing address", textarea("address", known.address || "")) + field("phone", "Phone", input("phone", known.phone || "", "tel")) + field("email", "Email", input("email", known.email || "", "email")) + "</fieldset>" +
      '<fieldset class="signing"><legend>Signature</legend>' + (saved ? '<label class="choice"><input type="checkbox" name="savedSignature" checked><span>Use my saved signature' + (saved === "typed" ? " <small>Your typed name</small>" : "") + "</span></label>" +
        action("Forget my saved signature", "requestForget", "", "textbtn").replace("<button", '<button type="button"') : "") +
      '<div class="newsignature"><canvas id="signature" width="760" height="180" aria-label="Sign here with a mouse, finger or pen"></canvas><div class="formactions">' + action("Clear", "requestClear", "", "textbtn").replace("<button", '<button type="button"') + "</div>" +
      '<label class="choice"><input type="checkbox" name="typedSignature"><span>Sign with my typed name instead <small>Some hospitals only accept a drawn signature</small></span></label>' +
      '<label class="choice"><input type="checkbox" name="keepSignature" checked><span>Keep this signature on this computer for later letters <small>Nothing is sent until you press Send</small></span></label></div></fieldset>';
  };
  // Before the first draft from an agent can become a letter, it needs the patient's details and signature.
  function details(draftId) {
    modal("Your details", form("requestDetails", "<p>Add your real details once. They go in each letter, so your agent’s drafts are ready to check and send.</p><input type=\"hidden\" name=\"draft\" value=\"" + esc(draftId) + "\">" +
      aboutYou().replace(/<label class="choice"><input type="checkbox" name="keepSignature".*?<\/label>/, "") + '<p class="meta">Your details and signature stay on this computer until you send a letter.</p>', "Save and see the letter"));
    signaturePad();
  }
  const signature = (data) => {
    const on = (name) => data.get(name) === "on", typed = on("typedSignature");
    return { ...Object.fromEntries(["name", "birthDate", "otherNames", "address", "phone", "email"].map((name) => [name, data.get(name)])), savedSignature: on("savedSignature"), keepSignature: on("keepSignature"),
      typedSignature: typed, signature: signed && !typed ? dialog.querySelector("#signature").toDataURL("image/png") : "" };
  };
  async function review(id) {
    const { contactDetails, savedSignature } = state();
    if (!contactDetails || !savedSignature || madeUp(state())) return details(id);
    const { ids: [letter] } = await api("request-draft", { id });
    await reload();
    send(find(letter));
  }
  let signed = false;
  function signaturePad() {
    const canvas = dialog.querySelector("#signature"), pen = canvas.getContext("2d");
    signed = false;
    Object.assign(pen, { lineWidth: 4, lineCap: "round", lineJoin: "round", strokeStyle: "#111" });
    const at = (e) => {
      const box = canvas.getBoundingClientRect();
      return [(e.clientX - box.left) * canvas.width / box.width, (e.clientY - box.top) * canvas.height / box.height];
    };
    canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      pen.beginPath();
      pen.moveTo(...at(e));
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!canvas.hasPointerCapture(e.pointerId)) return;
      pen.lineTo(...at(e));
      pen.stroke();
      signed = true;
    });
  }

  // Where an address came from, so the patient can check it before anything leaves.
  // One hospital system can have an office for each location. Few are filled in and checked, many are chosen from.
  const offices = (contact) => !contact?.options ? "" : field("office", "Which location?", '<select data-office>' + (contact.options.length > 3 ? '<option value="">Choose one</option>' : "") +
    contact.options.map(({ to, quote }) => '<option value="' + esc(to) + '"' + (contact.options.length < 4 && to === contact.to ? " selected" : "") + ">" + esc(to + (quote ? " · " + quote : "")) + "</option>").join("") + "</select>");
  const firstTo = (contact) => contact?.options?.length > 3 ? "" : contact?.to || "";
  dialog.addEventListener("change", (event) => {
    if (event.target.matches("[data-office]")) event.target.closest("form").elements.to.value = event.target.value;
  });
  function found(contact) {
    if (!contact) return "";
    const host = new URL(contact.page).hostname;
    return '<p class="meta">Found on <a target="_blank" rel="noopener noreferrer" href="' + esc(contact.page) + '">' + esc(host) + "</a>" + (contact.quote ? ": “" + esc(contact.quote) + "”" : "") + "</p>" +
      (contact.note ? '<p class="scanwarning">' + esc(contact.note) + "</p>" : "") +
      (contact.otherSite ? '<p class="scanwarning">This address belongs to a different website than the page. Open the page and check it before you send.</p>' : "");
  }
  const outside = (url, label) => '<a target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' + esc(label) + "</a>";
  // Why a way to send is missing, and the one thing that would help.
  function whyNot({ id, contacts, lookup }) {
    if (lookup.error) return '<p class="scanwarning">' + esc(lookup.error) + "</p>";
    if (!lookup.date || contacts.length) return "";
    const home = lookup.site && outside("https://" + lookup.site, lookup.site);
    const text = lookup.reason === "refused" ? home + " does not let apps read it. Open it and look for “medical records”."
      : lookup.reason === "none" ? "throughline read " + home + " and found no records email, fax number or online form." + (lookup.page ? " " + outside(lookup.page, "Open their records page") + ". It may have a form to print." : "")
      : "throughline does not know this hospital’s website yet.";
    return "<p>" + text + "</p>" + form("requestSite", '<input type="hidden" name="id" value="' + esc(id) + '">' + field("website", lookup.reason === "site" ? "Hospital’s website" : "Is that the wrong website? Enter the right one", input("website", "", "text")), "Check this website");
  }
  function cannotSend(request) {
    if (request.practice) return "<p>" + esc(request.hospital) + " is a test system, not a real hospital. There is nobody to send this letter to.</p>" +
      '<div class="popupfoot">' + letterLink(request) + action("Delete letter", "requestDelete", "", "btn primary", request.id) + "</div>";
    if (request.testPatient) return "<p>This letter has the sandbox test patient’s name, " + esc(request.person.name) + ". Write it again with your own name before you send it to a real hospital.</p>" +
      '<div class="popupfoot">' + letterLink(request) + action("Write it with my name", "requestRewrite", "", "btn primary", request.id) + "</div>";
  }
  async function send(request, kind = "request", byHand = false) {
    const title = { request: "Send to ", late: "Send overdue notice to ", incomplete: "Ask for missing records from " }[kind] + request.hospital, blocked = cannotSend(request);
    if (blocked) return modal(title, blocked);
    if (kind === "request" && !byHand) {
      const { lookup } = request;
      // Offices move, so the page is read again on the day of sending.
      // Only a lookup from an earlier day. Comparing for a different day would loop if the clocks ever disagree.
      if (state().canLookUp && !(lookup.date >= today()) && !lookup.error && !lookup.looking) {
        await api("request-find", { id: request.id });
        await reload();
        request = find(request.id);
      }
      if (request.lookup.looking) return modal(title, '<div data-looking="' + esc(request.id) + '"><p role="status"><b>Checking the hospital’s website</b> for its records email, fax number and online form. This usually takes a few seconds.</p>' +
        '<div class="popupfoot">' + letterLink(request) + action("Type an address myself", "requestByHand", "", "btn", request.id) + "</div></div>");
    }
    const from = state().mailFrom, search = "https://duckduckgo.com/?" + new URLSearchParams({ q: request.hospital + " medical records request email fax" });
    const { contacts, lookup } = request, suggested = (method) => contacts.find((contact) => contact.method === method), last = request.sent.findLast((item) => item.to), online = suggested("online form");
    // Start on the best way found: one the hospital lists for patients, with nothing to check.
    const best = contacts.find((contact) => !contact.note) || contacts.find((contact) => !/providers/.test(contact.note)) || contacts[0];
    const start = last ? last.method : best?.method || (request.contact || !lookup.date ? "email" : "other"), first = ["email", "fax"].includes(start) ? start : "other";
    const address = (method) => last?.method === method ? last.to : firstTo(suggested(method));
    const hidden = '<input type="hidden" name="id" value="' + esc(request.id) + '"><input type="hidden" name="kind" value="' + esc(kind) + '">';
    const sent = (method, to) => form("requestSent", hidden + method +
      field("date", "Date sent", '<input type="date" name="date" required min="' + esc(request.created) + '" max="' + today() + '" value="' + today() + '">') + to, "Mark as sent");
    const only = (method) => '<input type="hidden" name="method" value="' + method + '">';
    const way = (value, label) => '<label class="choice"><input type="radio" name="way" value="' + value + '"' + (value === first ? " checked" : "") + "><span>" + label + "</span></label>";
    const listed = (method) => { const many = suggested(method)?.options?.length, to = many > 3 ? many + " locations listed" : address(method) || (method === "email" && request.contact); return to ? " <small>" + esc(to) + "</small>" : lookup.date ? " <small>None found on their website</small>" : ""; };
    const again = state().canLookUp && kind === "request" ? action(contacts.length || lookup.date ? "Look again" : "Try again", "requestFind", "refresh", "textbtn", request.id) : "";
    modal(title,
      '<div class="formactions">' + letterLink(request, kind) + (kind === "request" ? "" : letterLink(request, "request", "Original request")) + "</div>" +
      whyNot(request) + (contacts.length && lookup.anyState ? '<p class="scanwarning">Hospitals in other states can share this name. Check that ' + outside("https://" + lookup.site, lookup.site) + " is yours before you send.</p>" : "") +
      (contacts.length || lookup.date ? "" : '<p>You can find the contact details on the hospital’s own website. Look for “medical records” or “release of information”. <a target="_blank" rel="noopener noreferrer" href="' + esc(search) + '">Search the web for this hospital</a></p>') +
      '<fieldset class="sendways"><legend>How to send it</legend>' + way("email", "Email" + listed("email")) + way("fax", "Fax" + listed("fax")) + way("other", "Online form, mail or another way" + (online ? " <small>" + esc(new URL(online.to).hostname) + "</small>" : "")) + again + "</fieldset>" +
      '<div class="sendway" data-way="email">' + form("requestEmail", hidden + offices(suggested("email")) + field("to", "Records office email", input("to", address("email") || request.contact || "", "email")) + found(suggested("email")) +
        '<p class="meta">' + (from ? "Goes from " + esc(from) + " with the letter attached." : "Downloads an email with the letter attached. Open it, check it and press Send.") + " The letter includes your birth date and address.</p>", from ? "Send now" : "Download the email") +
        (from ? "" : '<div data-aftersend hidden><h3>After you send it</h3><p role="status">The email is in your downloads. Send it, then mark it as sent here.</p>' + sent(only("email"), field("to", "Sent to", input("to", "", "text", false))) + "</div>") + "</div>" +
      '<div class="sendway" data-way="fax">' + form("requestFax", hidden + offices(suggested("fax")) + field("to", "Fax number", input("to", address("fax"), "tel")) + found(suggested("fax")) +
        '<p class="meta">Free, to the US and Canada, up to 2 faxes a day. The letter goes to <a target="_blank" rel="noopener noreferrer" href="https://www.gotfreefax.com/privacy.aspx">GotFreeFax</a>, a company in Canada, under its <a target="_blank" rel="noopener noreferrer" href="https://www.gotfreefax.com/terms.aspx">terms</a>. It says it deletes letters after 5 days. The letter includes your birth date and address.</p>' +
        '<p class="meta">It then emails ' + esc(request.person.email) + " a link. The fax goes out only after you click it.</p>", "Send fax") +
        "<details><summary>I faxed it myself</summary>" + sent(only("fax"), field("to", "Fax number", input("to", address("fax"), "tel"))) + "</details></div>" +
      '<div class="sendway" data-way="other">' + (online ? '<p><a class="btn" target="_blank" rel="noopener noreferrer" href="' + esc(online.to) + '">Open the hospital’s form' + icon("external", 14) + "</a></p>" + found(online) : "") +
        "<p>Many hospitals have an online form. Attach the letter if it lets you. For paper mail, certified mail gives you proof of the date.</p>" +
        sent(field("method", "How you sent it", '<select name="method">' + Object.keys(methods).filter((method) => !["email", "fax"].includes(method)).map((method) => '<option value="' + method + '"' + (method === start || (first !== "other" && method === "online form") ? " selected" : "") + ">" + method[0].toUpperCase() + method.slice(1) + "</option>").join("") + "</select>"),
          field("to", "Sent to (optional)", input("to", "", "text", false))) + "</div>");
  }
  function arrived(request) {
    modal("Records from " + request.hospital, "<p>Add scans from the ZIP or disc first. For reports and notes on paper or PDF, use Add paper record.</p><div class=\"formactions\">" + action("Add scans", "imaging", "imaging") +
      action("Add paper record", "scan", "plus") + action("Everything arrived", "requestDone", "check", "btn primary", request.id) + "</div><h3>Is something missing?</h3>" +
      form("requestMissing", '<input type="hidden" name="id" value="' + esc(request.id) + '">' + field("missing", "What is missing", textarea("missing", request.missing || "")) , "Write to the hospital"));
  }
  async function change(body, message) {
    await api("request-update", body);
    dialog.close();
    await reload();
    note(message);
  }

  const actions = {
    recordRequests: write,
    requestClear() {
      const canvas = dialog.querySelector("#signature");
      canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
      signed = false;
    },
    requestSend: (id) => send(find(id)),
    requestByHand: (id) => send(find(id), "request", true),
    async requestFind(id) {
      await api("request-find", { id });
      await reload();
      await send(find(id));
    },
    async requestRewrite(id) {
      const { source, hospital } = find(id);
      await api("request-update", { id, action: "remove" });
      await reload();
      write(JSON.stringify(source ? [source] : []));
      if (!source) dialog.querySelector("[name=others]").value = hospital;
    },
    requestReview: (id) => review(id).catch((error) => note(error.message)),
    async requestDraftRemove(id) {
      await api("request-draft-remove", { id });
      await reload();
      note("Draft deleted.");
    },
    async requestForget() {
      await api("request-details", { forget: true });
      dialog.close();
      await reload();
      note("Saved signature deleted. Letters you already wrote keep theirs.");
    },
    requestLate: (id) => send(find(id), "late"),
    requestArrived: (id) => arrived(find(id)),
    requestExtended: (id) => modal("They asked for more time", "<p>HIPAA lets a hospital take up to 30 more days, once. It must write to you before the first deadline with the reason and the date it will finish.</p>" +
      '<div class="popupfoot">' + action("Add 30 days", "requestExtend", "", "btn primary", id) + "</div>"),
    requestExtend: (id) => change({ id, action: "extended" }, "The due date moved by 30 days."),
    async requestFaxCheck(id) {
      const { status } = await api("request-fax-check", { id });
      await reload();
      note({ sent: "Delivered. throughline is tracking the due date.", failed: "The fax did not go through." }[status] || "Not delivered yet. Click the link in your email if you have not.");
    },
    requestFaxCancel: (id) => modal("Cancel this fax?", "<p>Do not click the link in the email from GotFreeFax. Without your click, it sends nothing. Your letter stays here, and you can send it another way.</p>" +
      '<div class="popupfoot">' + action("Cancel fax", "requestFaxDrop", "", "btn primary", id) + "</div>"),
    requestFaxDrop: (id) => change({ id, action: "cancel-fax" }, "Fax cancelled. Do not click the emailed link."),
    requestDone: (id) => change({ id, action: "done" }, "Request finished."),
    requestReopen: (id) => change({ id, action: "reopen" }, "Request reopened."),
    requestRemove: (id) => modal("Delete this letter?", "<p>The letter to " + esc(find(id).hospital) + " was not sent.</p>" + '<div class="popupfoot">' + action("Delete letter", "requestDelete", "", "btn primary", id) + "</div>"),
    requestDelete: (id) => change({ id, action: "remove" }, "Letter deleted."),
  };
  const submits = {
    async recordRequest(data) {
      const on = (name) => data.get(name) === "on";
      const { ids } = await api("request-create", { ...signature(data), delivery: data.get("delivery"), sources: data.getAll("source"), others: data.get("others").split("\n"), scans: on("scans"), chart: on("chart"), listScans: on("listScans") });
      await reload();
      if (ids.length === 1) return send(find(ids[0]));
      dialog.close();
      note(ids.length + " letters are ready. Read and send each one.");
    },
    async requestDetails(data) {
      await api("request-details", signature(data));
      await reload();
      await review(data.get("draft"));
    },
    async requestEmail(data) {
      const b = Object.fromEntries(data), request = find(b.id);
      if (!state().mailFrom) {
        const response = await fetch(link("request-email", request, { kind: b.kind, to: b.to }));
        if (!response.ok) throw Error((await response.json()).error);
        const file = document.createElement("a");
        file.href = URL.createObjectURL(await response.blob());
        file.download = "Records request - " + request.hospital.replace(/[^\p{L}\p{N} .-]/gu, " ") + ".eml";
        file.click();
        setTimeout(() => URL.revokeObjectURL(file.href), 60000);
        const after = dialog.querySelector("[data-aftersend]");
        after.hidden = false;
        after.querySelector("[name=to]").value = b.to;
        return after.scrollIntoView({ block: "center" });
      }
      await api("request-send", b);
      dialog.close();
      await reload();
      note("Sent to " + b.to + ".");
    },
    async requestFax(data) {
      const { email } = await api("request-fax", Object.fromEntries(data));
      await reload();
      modal("One more step", "<p><b>Open the email from GotFreeFax and click its link.</b> It went to " + esc(email) + ". Check your spam folder if you do not see it.</p><p>The fax goes out after you click. throughline then checks that it was delivered and starts the due date.</p>" +
        '<div class="popupfoot">' + doneButton() + "</div>");
    },
    async requestSite(data) {
      const id = data.get("id");
      await api("request-find", { id, website: data.get("website") });
      await reload();
      await send(find(id));
    },
    requestSent: (data) => change({ ...Object.fromEntries(data), action: "sent" }, "Saved. throughline is tracking the due date."),
    async requestMissing(data) {
      await api("request-update", { ...Object.fromEntries(data), action: "missing" });
      await reload();
      send(find(data.get("id")), "incomplete");
    },
  };
  return { section, actions, submits };
}
