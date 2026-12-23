// What the app does with a patient's history: asks Jeff about new visits, offers each visit its problems, takes the patient's
// own entries and tags, and works out the events every chart, timeline and report reads.
import { createHmac, randomUUID } from "node:crypto";
import { everyVisit } from "../../shared/history.js";
import { reader } from "../adapters/jeff.mjs";
import { date, required, today, token, txt } from "../http/input.mjs";
import { edge } from "../records/model.mjs";
import { root } from "../root.mjs";
import { slug, visitProblems } from "./problems.mjs";
import * as schema from "./schema.mjs";
import * as jeff from "./suggest.mjs";

export default (app) => {
  const { store, getNode, fileKeyOf } = app, state = (db) => app.state(db);
  // Which problems each visit may be about. Jeff reads in the background after an import, so its suggestions fill in over the next minutes.
  // Each workspace has its own answers and its own list of what is due, so the Test Patient's records never reach the personal one's.
  const reading = reader({ command: process.env.JEFF_COMMAND, cwd: root, store });
  process.on("exit", () => reading.stop());
  const workspaceOf = (db) => db.demo ? "demo" : db.test ? "test" : "personal";
  const suggesting = (db) => !db.demo && reading.workspace(workspaceOf(db)).left > 0;
  const visitWords = new WeakMap();
  function anyVisit(db, id) {
    const visit = db.nodes.find((n) => n.id === id && n.kind === "visit") ||
      Object.keys(db.sources).flatMap((source) => everyVisit(state(db), source)).find(({ visit }) => visit.id === id)?.visit;
    if (!visit) throw Error("Record not found.");
    return visit;
  }
  function suggestionsFor(db, nodes) {
    if (db.demo) return {};
    if (!visitWords.has(db)) {
      const saved = new Map(db.nodes.map((n) => [n.id, n])), shown = { ...db, nodes };
      visitWords.set(db, Object.keys(db.sources).concat("journal").flatMap((source) => everyVisit(shown, source)).map(({ visit, records }) => ({
        visit, named: visitProblems({ visit, records }, saved, db.visitStories?.[visit.id]), ids: [visit.id, ...records.map((n) => n.id)], words: jeff.hospitalWords(visit, records), passages: jeff.passagesOf(visit, records.map((n) => ({ ...n, attachments: saved.get(n.id)?.attachments })), db.visitStories?.[visit.id]) })));
    }
    const visits = visitWords.get(db), problems = db.nodes.filter((n) => n.kind === "problem"), jeffs = reading.workspace(workspaceOf(db));
    const tagsOn = (visit) => new Set(db.edges.filter((e) => e.label === "discussed at" && e.to === visit.id).map((e) => e.from));
    if (jeffs.due) {
      // The visits that new records belong to, and any older visit with no problem on it and no suggestion of Jeff's still to answer. Newest first.
      const added = new Set(jeffs.due), chosen = visits.filter(({ visit, named, ids, passages }) => !named.length && !schema.notHeld.has(visit.encounterStatus) && (ids.some((id) => added.has(id)) ||
        !tagsOn(visit).size && !jeff.suggest({ visit, passages, problems, tagged: new Set(), dismissed: db.notProblems?.[visit.id] }, jeffs.chance).length))
        .sort((a, b) => (b.visit.date || "").localeCompare(a.visit.date || ""));
      jeffs.look(chosen.flatMap(({ passages }) => passages), jeff.namesFor(problems), chosen.map(({ visit }) => visit.id));
    }
    return Object.fromEntries(visits.map(({ visit, named, words, passages }) => {
      if (schema.notHeld.has(visit.encounterStatus)) return [visit.id, []];
      // What the hospital said a visit was for, by the fixed rules in problems.mjs. Jeff is asked only where it said nothing: on the others,
      // a test found that he adds more wrong or repeated problems than true ones, whatever the bar.
      if (named.length) {
        const tagged = tagsOn(visit), refused = (db.notProblems?.[visit.id] || []).map((name) => name.toLowerCase()), hidden = (db.notProblems?.["*"] || []).map((name) => name.toLowerCase());
        const offered = named.map((title) => { const own = problems.find((n) => schema.covers(n.title, title)); return own ? { id: own.id, title: own.title } : { title }; });
        return [visit.id, offered.filter(({ id, title }, i) => offered.findIndex((x) => x.title.toLowerCase() === title.toLowerCase()) === i && !tagged.has(id) && !refused.includes(title.toLowerCase()) && (id || !hidden.includes(title.toLowerCase())))];
      }
      return [visit.id, jeff.suggest({ visit, words, passages, problems, tagged: tagsOn(visit), dismissed: db.notProblems?.[visit.id], read: !jeffs.left }, jeffs.chance)];
    }).filter(([, found]) => found.length));
  }
  // The patient's problem of this name, or a new one.
  const problemNamed = (db, title, visit) => db.nodes.find((n) => n.kind === "problem" && n.title.toLowerCase() === title.toLowerCase()) ||
    makeEntry(db, { kind: "problem", title, text: title, date: visit.date || today() });
  const isTag = (db, visit, e) => e.label === "discussed at" && e.to === visit.id && db.nodes.some((n) => n.id === e.from && n.kind === "problem");
  function tagVisit(db, visit, id) {
    if (db.edges.some((e) => e.from === id && isTag(db, visit, e))) return;
    db.edges.push({ ...edge(id, visit.id, "discussed at", visit.id), enteredBy: db.patient, annotation: "Tagged on this visit" });
  }
  function setVisitStory(db, visitId, b) {
    const story = Object.fromEntries(["complaint", "diagnosis", "treatment"].map(key => [key, txt(b[key], 2000)]).filter(([, text]) => text));
    const { [visitId]: previous, ...stories } = db.visitStories || {};
    db.visitStories = Object.keys(story).length ? { ...stories, [visitId]: story } : stories;
  }
  // Page addresses hold a problem's id, and browsers keep addresses. So the id of one the records name says nothing without this file's own secret.
  const idSecret = store.get("problemIds") || token();
  store.set("problemIds", idSecret);
  const foundId = (title) => "found:" + createHmac("sha256", idSecret).update(slug(title)).digest("base64url").slice(0, 22);
  // What the records and the patient's answers add up to. It is worked out when asked for, and only the answers are saved.
  function eventsFor(db) {
    const view = state(db);
    return schema.build(view, db, { today: today(), fileKey: fileKeyOf, suggestions: view.suggestions, problemId: foundId });
  }
  // A day, or as much of one as is known: "Spring 2019" is kept as it was said, and sorted by its first day.
  function asRemembered(value) {
    const vague = !/^\d{4}-\d{2}-\d{2}$/.test(value || "") && schema.when(txt(value, 40), today());
    return vague ? { date: vague.start, ...(vague.precision !== "day" && { when: vague.shown }) } : { date: date(value) };
  }
  function makeEntry(db, b) {
    const kind = ["problem","visit"].includes(b.kind) ? b.kind : "note";
    // A note or a problem can be as exact as the patient remembers.
    const on = kind === "visit" ? { date: date(b.date) } : kind === "note" && b.date === "" ? { date: "" } : asRemembered(b.date);
    const n = {
      id: randomUUID(),
      kind,
      title: required(txt(b.title, 140)),
      // A visit can be just a place and a day. A note or a problem needs words.
      text: kind === "visit" ? txt(b.text) : required(txt(b.text, 50000)),
      ...on,
      author: db.patient,
      source: "journal",
    };
    if (kind === "visit") {
      if (n.date > today() || new Date(n.date).toISOString().slice(0,10) !== n.date) throw Error("Choose the day of the visit, today or before.");
      n.completed = true;
      n.specialty = txt(b.specialty, 100);
      n.mode = ["Virtual","In person"].includes(b.mode) ? b.mode : "";
      n.clinicians = b.clinician?.trim() ? [txt(b.clinician, 120)] : [];
      setVisitStory(db, n.id, b);
    }
    if (b.problem) {
      getNode(db, b.problem, ["problem", "condition"]);
      db.edges.push(edge(b.problem, n.id, kind === "visit" ? "discussed at" : "described in", n.id));
    }
    if (b.encounter) {
      getNode(db, b.encounter, "visit");
      db.edges.push(edge(n.id, b.encounter, "discussed at", n.id));
    }
    if (b.outcome) n.outcome = txt(b.outcome, 80);
    if (b.feedback) n.feedback = txt(b.feedback, 150);
    db.nodes.push(n);
    return n;
  }
  return { reading, workspaceOf, suggesting, visitWords, anyVisit, suggestionsFor, problemNamed, isTag, tagVisit, setVisitStory, foundId, eventsFor,
    asRemembered, makeEntry };
};
