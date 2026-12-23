// What the patient says about their history: entries they write, problems put on visits, answers to the questions events ask,
// and links between records.
import { randomUUID } from "node:crypto";
import { edge } from "../records/model.mjs";
import * as schema from "./schema.mjs";
import { canPlaceRecord } from "../../shared/history.js";

const labels = ["discussed at", "described in", "my related record", "investigated", "tested for", "prescribed for", "effect considered", "I noticed this after"];

export default (app) => {
  const { txt, required, date, today, now, getNode, anyVisit, eventsFor, makeEntry, problemNamed, isTag, tagVisit, setVisitStory, visitPlacement } = app;
  return {
    "POST /api/entries": { apply: (next, { body }) => makeEntry(next, body) },
    "POST /api/answer": { apply: (next, { db, body }) => schema.answer(next, eventsFor(db), body, today()) || {} },
    "POST /api/visit-story": { apply: (next, { body }) => { setVisitStory(next, anyVisit(next, body.visitId).id, body); } },
    // One problem put on a visit or taken off it: one the patient has, or a new one in their words.
    "POST /api/visit-tag": {
      apply: (next, { body }) => {
        const visit = anyVisit(next, body.visitId), id = body.problem ? getNode(next, body.problem, "problem").id : problemNamed(next, required(txt(body.title, 140)), visit).id;
        // A problem taken off a visit is turned down there too, so it does not come back as a suggestion. Putting it on again takes that back.
        const title = getNode(next, id, "problem").title, refused = (next.notProblems?.[visit.id] || []).filter((name) => name.toLowerCase() !== title.toLowerCase());
        if (body.on) tagVisit(next, visit, id);
        else {
          next.edges = next.edges.filter((e) => e.from !== id || !isTag(next, visit, e));
          refused.push(title);
        }
        (next.notProblems ||= {})[visit.id] = refused;
        return { problem: id };
      },
    },
    // The patient's answer to one suggestion. A no is kept, so it is never suggested on that visit again.
    "POST /api/suggestion": {
      apply: (next, { body }) => {
        const visit = anyVisit(next, body.visitId), title = required(txt(body.title, 140));
        if (body.yes) tagVisit(next, visit, problemNamed(next, title, visit).id);
        else ((next.notProblems ||= {})[visit.id] ||= []).push(title);
      },
    },
    // A problem the records name: the patient takes it as theirs, with the visits it was named at, or says it is not one.
    "POST /api/found-problem": {
      apply: (next, { body }) => {
        const built = eventsFor(next), problem = built.problems.find((x) => x.found && x.id === body.id);
        if (!problem) throw Error("Choose a problem.");
        if (!body.yes) {
          ((next.notProblems ||= {})["*"] ||= []).push(problem.title);
          return;
        }
        const mine = makeEntry(next, { kind: "problem", title: problem.title, text: problem.title, date: problem.date || today() });
        for (const id of problem.visits) tagVisit(next, anyVisit(next, id), mine.id);
        for (const { nodes } of built.records.filter((r) => problem.records.includes(r.id))) {
          for (const id of nodes) next.edges.push({ ...edge(mine.id, id, "described in", id), enteredBy: next.patient, annotation: "Named in this record" });
        }
        // What the patient wrote on its report goes with it.
        if (next.reportWords?.[body.id]) { next.reportWords[mine.id] = next.reportWords[body.id]; delete next.reportWords[body.id]; }
        return { problem: mine.id };
      },
    },
    "POST /api/visit-placement": {
      apply: (next, { body }) => {
        const record = getNode(next, body.recordId);
        if (!canPlaceRecord(record)) throw Error("Choose a record to place under a visit.");
        next.visitPlacements ||= {};
        if (body.visitId.startsWith("event:")) {
          const event = eventsFor(next).events.find((e) => ["visit", "treatment"].includes(e.kind) && e.evidence.some(({ id }) => id === body.visitId.slice(6)));
          if (!event) throw Error("Choose a visit.");
          next.visitPlacements[record.id] = { visitId: body.visitId, source: "", display: event.title || event.people[0] || "Visit" };
        } else if (body.visitId) next.visitPlacements[record.id] = visitPlacement(next, body.visitId);
        else delete next.visitPlacements[record.id];
      },
    },
    "POST /api/resolution": {
      apply: (next, { body }) => {
        const problem = getNode(next, body.id, "problem");
        if (!body.date) {
          delete problem.resolvedOn;
          return;
        }
        const end = date(body.date);
        if (new Date(end).toISOString().slice(0, 10) !== end || end < problem.date || end > today()) throw Error("Choose a date between the first entry and today.");
        problem.resolvedOn = end;
      },
    },
    "POST /api/link": {
      apply: (next, { body }) => {
        const a = getNode(next, body.from), z = getNode(next, body.to);
        if (a.id === z.id) throw Error("Choose two different records.");
        if (!labels.includes(body.label)) throw Error("Choose a relationship.");
        const reason = required(txt(body.reason));
        const ev = body.evidence ? getNode(next, body.evidence)
          : { id: randomUUID(), kind: "note", title: "Linked records", text: reason, date: today(), author: next.patient, source: "journal" };
        if (!ev.source) throw Error("Choose a dated source record.");
        const e = { ...edge(a.id, z.id, body.label, ev.id), enteredBy: next.patient, enteredAt: now(), annotation: reason };
        if (next.edges.some((x) => x.id === e.id)) throw Error("These records are already linked.");
        if (!body.evidence) next.nodes.push(ev);
        next.edges.push(e);
      },
    },
    "POST /api/drafts": {
      apply: (next, { body }) => {
        if (!body.consent) throw Error("Consent is required before creating a draft.");
        const transcript =
          "Patient: I felt dizzy when I stood up this morning.\nClinician: What would you like to cover today?\nPatient: I want to review my blood pressure readings and the dose I took.";
        const draft = {
          id: randomUUID(),
          transcript,
          text: transcript.split("\n").filter((x) => x.startsWith("Patient: ")).map((x) => x.slice(9)).join("\n"),
          created: now(),
          consent: true,
        };
        next.drafts.push(draft);
        return draft;
      },
    },
    "POST /api/draft-action": {
      apply: (next, { body }) => {
        const d = next.drafts.find((d) => d.id === body.id);
        if (!d) throw Error("Draft no longer exists.");
        if (body.action === "save") {
          d.text = required(txt(body.text));
          return;
        }
        const result = body.action === "approve" ? makeEntry(next, { ...body, kind: "note", title: "Approved synthetic visit note", date: today() }) : undefined;
        next.drafts = next.drafts.filter((x) => x !== d);
        return result;
      },
    },
  };
};
