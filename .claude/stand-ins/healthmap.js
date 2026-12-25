// A safe stand-in for My Health. Paste the whole file into the browser's JavaScript tool with the real app open.
// Nothing is saved: every write is answered here. Then pick a state, and the page draws it from made-up events (what the
// Problem Suggestions page lists still comes from the open workspace's own visits):
//   scene("real") your own records, with writes blocked     scene("none") no problem yet       scene("one") one problem, one thing on it
//   scene("bare") a problem with nothing on it yet          scene("six") six problems that share explanations
//   scene("many") two of your own and 19 found in the records. Yes and No under a found one work, and last until the next scene
//   scene("forty") 5 of your own and 35 found, and some of yours share what might explain them
//   scene("busy") one problem with long names, notes, medicines over several years and more lines than can be read at once
//   scene("loading") never answers                          scene("error") the app does not answer
// A reload ends it.
(() => {
  const real = window.__realFetch ||= window.fetch.bind(window), reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  let now = "real", n = 0, answer = null, saved = [], taken = new Set(), gone = new Set();
  const make = (kind, title, start, shown, more = {}) => ({ id: "x" + ++n, kind, title, start, end: start, precision: "day", shown, dated: "happened", people: [], places: ["North Clinic"], evidence: [{ id: "v" + n, record: "r", rule: "visit", quote: "" }], records: ["r"], ...more });
  // "named" are two of your own saved records, so that a found problem has something to open.
  const built = (problems, charts, events) => ({ records: [{ id: "r", nodes: [], place: "North Clinic", title: "Visit Summary", date: "2024-01-01" }, { id: "named", nodes: saved, place: "North Clinic", title: "Problem List", date: "2024-01-01" }], events, problems, links: [], asks: [], left: [], charts });
  const chart = (events = [], more = {}) => ({ events: events.map((e) => e.id), suggested: [], asks: [], left: [], ...more });
  const names = ["High blood pressure", "Diabetes", "High cholesterol", "Heart problem", "Asthma", "Mole or skin spot", "Pain aggravated by activities of daily living", "Sore throat", "Knee problem", "Allergies", "Depression", "Stomach problem", "Fever", "Acid reflux", "Thyroid problem", "Gastroesophageal reflux disease without esophagitis", "Eye strain", "Anemia", "Sleep problem",
    "Ear infection", "Hair loss", "Acne", "Kidney problem", "Fatigue", "Dizziness", "Headaches", "Jaw problem", "Foot problem", "Elbow problem", "Gum problem", "Urinary problem", "Cold and flu", "Upper back pain", "Sinus and nose problem", "Dental problem"];
  // Problems found in the records after the patient's own. Some visits are about several, and the last has nothing on its chart.
  const crowd = (own, count, shared) => {
    const events = [], charts = {}, kinds = ["injury", "visit", "treatment", "scan", "note"], visits = Array.from({ length: 9 }, (_, i) => make("visit", ["Office Visit", "Follow Up", "X-Ray Exam"][i % 3], 2015 + i + "-03-04", "Mar 4, " + (2015 + i), { people: ["Ana Ruiz, MD"] }));
    events.push(...visits, ...shared.map(([e]) => e));
    const problems = own.map(([title, dots], i) => {
      const mine = Array.from({ length: dots }, (_, k) => make(kinds[(k + i) % 5], "Physical Therapy " + (k + 1), 2016 + Math.floor(k / 3) + "-0" + (k % 3 * 3 + 1) + "-05", "Spring " + (2016 + Math.floor(k / 3))));
      events.push(...mine); charts["p" + i] = chart([...mine, ...shared.filter(([, held]) => held.includes(i)).map(([e]) => e)]);
      return { id: "p" + i, title };
    });
    names.slice(0, count).forEach((title, i) => {
      const last = i === count - 1, at = last ? [] : visits.filter((_, k) => (i * 7 + k * 5) % 11 < Math.max(1, 7 - i / 2)), said = at.length ? Array.from({ length: i % 3 }, (_, k) => make("explanation", title + (k ? ", unspecified" : " finding"), at[0].start, at[0].shown)) : [], id = "f" + i;
      events.push(...said);
      if (gone.has(id)) return;
      charts[taken.has(id) ? "mine-" + id : id] = chart([...at, ...said].sort((a, b) => a.start < b.start ? -1 : 1));
      problems.push(taken.has(id) ? { id: "mine-" + id, title } : { id, title, found: true, by: i % 3 === 2 ? "Jeff" : "record", visits: [], records: i % 4 === 1 || i % 3 === 2 ? [] : ["named"] });
    });
    return built(problems.sort((a, b) => !!a.found - !!b.found), charts, events);
  };
  const scenes = {
    many: () => crowd([["Left Wrist and Thumb", 25], ["Headaches After a Fall", 22]], 19, [[make("explanation", "Hypermobile Joints", "2018-10-01", "Fall 2018"), [0]], [make("explanation", "Overactive Nervous System", "2025-04-10", "Spring 2025"), [0]]]),
    forty: () => crowd([["Left Wrist and Thumb", 25], ["Headaches After a Fall", 22], ["Dizzy Days", 9], ["Eye Strain", 4], ["Ankle Sprains", 6]], 35, [[make("explanation", "Hypermobile Joints", "2018-10-01", "Fall 2018"), [0, 4]], [make("explanation", "Overactive Nervous System", "2025-04-10", "Spring 2025"), [1, 2, 3]], [make("explanation", "Vitamin D Deficiency", "2022-04-10", "Apr 10, 2022"), [1]]]),
    busy: () => {
      const visits = ["Essential Hypertension", "Follow Up", "Office Visit", "Gastroenterology Consultation", "Office Visit", "Medication Review"].map((title, i) => make("visit", title, `202${i < 3 ? 1 : 3}-0${i + 2}-18`, `${["Feb", "Mar", "Apr", "May", "Jun", "Jul"][i]} 18, 202${i < 3 ? 1 : 3}`, { people: i % 2 ? ["Ana Ruiz, MD"] : [] }));
      const from = visits.map(({ id }) => id), drugs = [["Hydrochlorothiazide 25 mg Tablet", "2019-10-28", "Oct 28, 2019 to May 18, 2021"], ["Spironolactone 12.5 mg Tablet", "2019-10-28", "Oct 28, 2019 to May 22, 2021"], ["Lisinopril 2.5 mg Tablet", "2021-03-02", "Mar 2, 2021 to Apr 9, 2021"]].map(([title, start, shown]) => make("treatment", title, start, shown, { from }));
      const events = [...visits, ...drugs, make("explanation", "Hypertension Following Pregnancy", "2017-04-06", "Apr 6, 2017", { from }), make("note", "Virtual consult", "2021-04-20", "Apr 20, 2021", { places: ["My Notes"] }), make("injury", "Fall", "2021-01-20", "Jan 20, 2021")].sort((a, b) => a.start < b.start ? -1 : 1);
      return built([{ id: "a", title: "High blood pressure" }], { a: chart(events) }, events);
    },
    none: () => built([], {}, []),
    bare: () => built([{ id: "a", title: "Left Thumb" }], { a: chart() }, []),
    one: () => { const e = make("visit", "Office Visit", "2024-03-04", "Mar 4, 2024", { people: ["Ana Ruiz, MD"] }); return built([{ id: "a", title: "Left Thumb" }], { a: chart([e]) }, [e]); },
    six: () => {
      const names = ["Right Shoulder and Neck", "Headaches", "Concussion", "Eye Strain", "Ankle Sprains", "A Problem With a Very Long Name That Someone Wrote in Their Own Words"], events = [], charts = {};
      const shared = [make("explanation", "Hypermobile Joints", "2022-05-01", "May 2022"), make("explanation", "Overactive Nervous System", "2024-04-10", "Apr 10, 2024"), make("scan", "MRI Brain Without Contrast", "2023-02-01", "Feb 1, 2023")];
      const held = [[0], [1, 2], [1], [1], [0], []], counts = [26, 12, 14, 3, 6, 1], kinds = ["injury", "visit", "treatment", "scan", "note"];
      events.push(...shared);
      names.forEach((title, i) => { const own = Array.from({ length: counts[i] }, (_, k) => make(kinds[(k + i) % 5], "Physical Therapy " + (k + 1), 2016 + Math.floor(k / 3) + "-0" + (k % 3 * 3 + 1) + "-05", "Spring " + (2016 + Math.floor(k / 3)))); events.push(...own); charts["p" + i] = chart([...own, ...held[i].map((k) => shared[k])]); });
      return built(names.map((title, i) => ({ id: "p" + i, title, ...(i === 4 && { resolvedOn: "2025-01-01" }) })), charts, events);
    },
  };
  window.fetch = async (url, init = {}) => {
    const path = String(url?.url || url);
    if (path.includes("/api/found-problem")) { const { id, yes } = JSON.parse(init.body); (yes ? taken : gone).add(id); return reply(yes ? { problem: "mine-" + id } : { ok: true }); }
    if ((init.method || "GET") !== "GET") return /answer|entries|resolution/.test(path) ? reply({ ok: true, id: "x1" }) : reply({ error: "This is a stand-in. Nothing is sent or saved." }, 400);
    if (!path.includes("/api/events") || now === "real") return real(url, init);
    if (now === "loading") return new Promise((done) => { answer = () => done(reply(scenes.none())); });
    if (now === "error") return reply({ error: "Throughline isn’t answering. Try again in a moment." }, 500);
    return reply(scenes[now]());
  };
  const part = (file) => import(performance.getEntriesByType("resource").findLast(({ name }) => new URL(name).pathname.endsWith("/src/" + file)).name);
  window.scene = async (name) => {
    const { loadEvents, state, changed } = await part("lib/store.ts"), { go } = await part("nav.ts"), wait = (ms) => new Promise((done) => setTimeout(done, ms));
    saved = state.db.nodes.filter((node) => node.kind === "document" || node.kind === "condition").slice(0, 2).map(({ id }) => id); taken.clear(); gone.clear();
    now = name; answer?.(); answer = null; state.events = null; changed(); await go("/health", {}); void loadEvents(); await wait(1200); return document.querySelector("#root").innerText.slice(0, 300);
  };
  return "Ready. scene('many'), scene('six'), scene('none') …";
})();
