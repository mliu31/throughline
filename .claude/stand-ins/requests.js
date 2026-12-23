// Paste into javascript_tool on http://localhost:5173. Shows request states on the real app without saving or sending.
// Every POST, whatever it is for, is answered inside the page and never reaches the server. Reload the page to end it.
// Needs at least one request already in the profile: the scenes borrow the shape of its letter.
// Scenes: many, one, mailed, looking, done, pending, followup, longname
window.open = () => null; // A form that would open in a new tab stays shut.
window.part = (file) => import(performance.getEntriesByType("resource").findLast(({ name }) => new URL(name).pathname.endsWith("/src/" + file)).name);
window.scene = async (name) => {
  window.realFetch ||= window.fetch.bind(window);
  const day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA"), T = day(0);
  const uw = "https://www.uwhealth.org/medical-records";
  const uwContacts = [
    { method: "email", to: "himroiuwni@uwhealth.org", page: uw, note: "The website lists 2 email addresses. Pick the one for your location.", options: [{ to: "hisreleasemedicalinf@uwhealth.org", quote: "in Wisconsin Mail: UW Health Release of Information 8501 Excelsior Dr Madison, WI 53717" }, { to: "himroiuwni@uwhealth.org", quote: "Mail: UW Health SwedishAmerican Release of Information 1401 E State St Rockford, IL 61104" }] },
    { method: "fax", to: "(779) 256-2402", page: uw, note: "The website lists 2 fax numbers. Pick the one for your location.", options: [{ to: "(779) 256-2402", quote: "Mail: UW Health SwedishAmerican Release of Information 1401 E State St Rockford, IL 61104" }, { to: "(608) 262-6663", quote: "in Wisconsin Mail: UW Health Release of Information 8501 Excelsior Dr Madison, WI 53717" }] },
    { method: "online form", to: "https://records.datavant.com/request/uw-health", page: uw }];
  const fax = [{ method: "fax", to: "(608) 555-0199", page: "https://www.lakeside.example/records" }, { method: "email", to: "records@lakeside.example", page: "https://www.lakeside.example/records" }];
  const mail = [{ method: "email", to: "roi@northside.example", page: "https://www.northside.example/records" }];
  const online = [{ method: "fax", to: "833-555-0101", page: "https://www.campbellclinic.com/resources/medical-records/", note: "The clinic lists this fax number for providers, not patients." }, { method: "online form", to: "https://www.campbellclinic.com/resources/medical-records/", page: "https://www.campbellclinic.com/resources/medical-records/" }];
  const ok = { date: T, site: "www.lakeside.example" };
  const make = (base, id, hospital, contacts, lookup = ok, more = {}) => ({ ...base, id, hospital, contacts, lookup, practice: false, testPatient: false, created: T, sent: [], fax: undefined, done: undefined, due: "", known: [], source: undefined, contact: "", way: undefined, ...more });
  const scenes = {
    many: (b) => [make(b, "a", "UW Health", uwContacts), make(b, "b", "Lakeside Medical Center", fax), make(b, "c", "Northside Health", [{ ...fax[0], to: "(608) 555-0144", page: "https://www.northside.example/records" }]), make(b, "d", "Riverside Orthopaedics", online, { ...ok, anyState: true }), make(b, "e", "DHMC", [], { date: T, reason: "site", site: "" }), make(b, "f", "Hillside Clinic", [], { date: T, reason: "none", site: "www.hillside.example" })],
    one: (b) => [make(b, "b", "Lakeside Medical Center", fax)],
    mailed: (b) => [make(b, "c", "Northside Health", mail), make(b, "d", "Riverside Orthopaedics", online)],
    looking: (b) => [make(b, "b", "Lakeside Medical Center", [], { looking: true }), make(b, "c", "Northside Health", mail)],
    done: (b) => [make(b, "b", "Lakeside Medical Center", fax, ok, { fax: { status: "pending", waiting: true, to: "(608) 555-0199", date: T, kind: "request" } }), make(b, "c", "Northside Health", mail, ok, { sent: [{ kind: "request", method: "email", to: "roi@northside.example", date: T }], due: day(30) })],
    pending: (b) => [...scenes.many(b).slice(0, 3), make(b, "g", "Faxed Hospital", fax, ok, { fax: { status: "pending", waiting: true, to: "(608) 555-0199", date: T, kind: "request" } }), make(b, "h", "Failed Fax Clinic", fax, ok, { fax: { status: "failed", detail: "Busy line", to: "(608) 555-0199", date: T, kind: "request" } }), ...scenes.followup(b), make(b, "k", "Waiting Hospital", fax, ok, { sent: [{ kind: "request", method: "fax", to: "(608) 555-0199", date: day(-5), delivered: true }], due: day(25) }), make(b, "m", "Finished Clinic", mail, ok, { sent: [{ kind: "request", method: "email", to: "roi@northside.example", date: day(-50) }], due: day(-20), done: day(-21) })],
    followup: (b) => [make(b, "l", "Overdue Hospital", fax, ok, { created: day(-40), sent: [{ kind: "request", method: "fax", to: "(608) 555-0199", date: day(-40), delivered: true }], due: day(-10), preview: { ...b.preview, late: { ...b.preview.request, letter: { ...b.preview.request.letter, title: "Second notice: my records request is overdue", list: [] } } } })],
    longname: (b) => [make(b, "n", "The University of Northern Wisconsin Comprehensive Orthopaedic and Sports Medicine Rehabilitation Institute", fax), make(b, "c", "Northside Health", mail)],
  };
  window.sceneLog = [];
  window.sceneIds = scenes[name]({ preview: { request: { letter: {} } } }).filter((r) => ["many", "one", "mailed", "looking", "done", "longname", "followup"].includes(name) || ["a", "b", "c"].includes(r.id)).map((r) => r.id);
  window.fetch = async (url, options) => {
    const path = String(url);
    if (path.includes("request-email")) return new Response(JSON.stringify({ error: "Blocked in this preview." }), { status: 400 });
    if (path.includes("/api/request-") && (options?.method === "POST" || path.includes("request-email"))) { window.sceneLog.push([path, options?.body]); return new Response(JSON.stringify(path.includes("request-create") ? { ids: window.sceneIds } : path.includes("request-fax") ? { status: "pending" } : {}), { headers: { "Content-Type": "application/json" } }); }
    if ((options?.method || "GET") !== "GET") { window.sceneLog.push([path, "blocked"]); return new Response(JSON.stringify({ error: "Blocked in this preview." }), { status: 400, headers: { "Content-Type": "application/json" } }); }
    const answer = await window.realFetch(url, options); /* the stand-in letter is signed with a typed name */
    if (!/\/api\/state$/.test(path)) return answer;
    const state = await answer.json(), base = state.recordRequests[0];
    return new Response(JSON.stringify({ ...state, recordRequests: scenes[name]({ ...base, preview: { ...base.preview, request: { ...base.preview.request, letter: { ...base.preview.request.letter, signed: "typed" } } } }).map((r) => (r.preview ||= base.preview, r.preview.request.letter.signed = "typed", r)) }), { headers: { "Content-Type": "application/json" } });
  };
  await (await window.part("lib/store.ts")).reload();
};
// window.scene("many") draws the scene on the open page. window.openReview() opens Review and Send with it.
window.openReview = async () => { const { openPopup } = await window.part("ui/popup.tsx"); openPopup("requestReview", { ids: window.sceneIds }); };
"ready";
