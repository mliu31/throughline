// The records themselves: what a hospital sent, its files, the papers and scans the patient adds, and the health systems they
// are filed under.
import { randomUUID } from "node:crypto";
import * as directory from "../adapters/hospitals/directory.mjs";
import { sameHospital } from "../requests/drafts.mjs";
import { keptFileKind } from "../../shared/words.js";
import { fileNameOf, otherFile, paperName, shownInBrowser } from "./kept-file.mjs";
import { linkRecord, moveLinks } from "./links.mjs";
import { edge, sourceNamed } from "./model.mjs";
import { fillVisit, sameSitting } from "./sitting.mjs";
import { paperLimit, tooLarge } from "../adapters/paper.mjs";
import { reveal } from "../adapters/reveal.mjs";
import { readBody, reply } from "../http/http.mjs";

export default (app) => {
  const { files, paper, dir, txt, required, today, getNode, projection, chooseSource, dropEmptySources, makeEntry, visitPlacement,
    paperBytes, paperKey, readPapers, wordsOf, savedFile, asRemembered, date, setVisitStory } = app;
  return {
    "GET /api/source": {
      ask: ({ db, query }) => {
        const n = getNode(db, query.id);
        return n.raw || projection(n);
      },
    },
    "GET /api/scan": {
      ask: ({ db, query }) => {
        const n = getNode(db, query.id, "scan");
        if (shownInBrowser(n.mime)) return reply(200, files.read(paper(n)), n.mime);
        // Any other kind is handed over as a file to save and open in its own program. It is never run as a page.
        return reply(200, files.read(paper(n)), otherFile, { "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(fileNameOf(n)) });
      },
    },
    "GET /api/attachment": {
      ask: ({ db, query }) => {
        const a = getNode(db, query.id).attachments?.[query.index];
        if (!a?.available) throw Error("Document content unavailable.");
        const mime = a.contentType.split(";")[0];
        const inline = ["application/pdf", "text/plain", "text/html", "image/jpeg", "image/png"].includes(mime), headers = {};
        if (!inline) headers["Content-Disposition"] = "attachment";
        // Source HTML is untrusted. Show it without scripts, outside requests, or access to this workspace.
        if (mime === "text/html") {
          headers["Content-Security-Policy"] = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
        }
        return reply(200, Buffer.from(a.data, "base64"), inline ? mime : "application/octet-stream", headers);
      },
    },
    "POST /api/show-file": {
      ask: async ({ db, body }) => {
        if (!db.nodes.some((n) => n.id === body.id)) throw Error("This record is no longer here.");
        return reveal(dir);
      },
    },
    // Reads what a paper record says, to fill in its form. Nothing is saved here.
    "POST /api/paper-read": {
      takes: "bytes",
      ask: async ({ db, req, res }) => {
        const bytes = await readBody(req, paperLimit, tooLarge);
        // Closing the form ends the work.
        const left = new AbortController();
        res.on("close", () => left.abort());
        const { found: { born, text, ...found } } = await wordsOf(bytes, { signal: left.signal });
        return { ...found, otherPerson: !!born && !!db.birthDate && born !== db.birthDate, saved: savedFile(db, paperKey(bytes)) };
      },
    },
    "POST /api/paper-text": {
      prepare: async ({ db, body }) => {
        const n = getNode(db, body.id, "scan");
        if (n.fullText) return reply(200, n.fullText);
        const { words } = await wordsOf(files.read(paper(n)));
        if (!words) return reply(200, { text: "", problem: "unreadable" });
        return { id: n.id, words };
      },
      apply: (next, _, { id, words }) => (getNode(next, id, "scan").fullText = words),
    },
    "POST /api/record-move": {
      apply: (next, { body }) => {
        const n = getNode(next, body.id);
        if (!n.source || n.source === "journal") throw Error("Choose a medical record.");
        const placed = Object.hasOwn(next.sources, n.source), source = body.site === "none" && placed ? null : chooseSource(next, body);
        // A file with no hospital yet gets its first one.
        if (!placed) n.source = source;
        else linkRecord(next, n, source === n.source ? null : source, body.everyOrder === "yes");
        dropEmptySources(next);
      },
    },
    "POST /api/health-system": {
      apply: (next, { body }) => {
        if (next.demo) throw Error("Switch to your personal workspace to add a health system.");
        const chosen = directory.choose(body.id, body.name);
        const known = Object.entries(next.sources).find(([, source]) => source.issuer === chosen.issuer &&
          // Practice systems keep the name of a real clinic but never sign in to it.
          (source.platform || process.env.SMART_ENV !== "sandbox"));
        if (known) throw Error(known[1].name === chosen.name ? chosen.name + " is already in your list."
          : chosen.name + " uses the same sign-in as " + known[1].name + ", which is already in your list.");
        next.sources[body.id] = { ...chosen, mode: "Unconnected", lastSync: null };
        // Files already added under this name move to it.
        const own = Object.keys(next.sources).find((id) => next.sources[id].manual && sameHospital(next.sources[id].name, chosen.name));
        if (own) {
          for (const item of [...next.nodes, ...next.recordRequests || []]) if (item.source === own) item.source = body.id;
          moveLinks(next, own, body.id);
          delete next.sources[own];
        }
        return { id: body.id };
      },
    },
    "POST /api/health-system-remove": {
      apply: (next, { body }) => {
        const source = Object.hasOwn(next.sources, body.id) && next.sources[body.id];
        if (!source?.platform) throw Error("Choose a health system you added.");
        if (source.lastSync || next.nodes.some((n) => n.source === body.id)) throw Error("This health system has imported records, so it stays in your list.");
        moveLinks(next, body.id);
        delete next.sources[body.id];
      },
    },
    "POST /api/integration": {
      apply: (next, { body }) => {
        const name = required(txt(body.name, 100)).replace(/\s+/g, " ");
        next.integrationRequests ||= [];
        if (!next.integrationRequests.some((r) => r.name.toLowerCase() === name.toLowerCase())) next.integrationRequests.push({ name, date: today() });
      },
    },
    // A paper record becomes a visit, with the page itself kept under it. Another paper from the same sitting goes under
    // the visit that is already there, and adds only what that visit did not say.
    "POST /api/paper-visit": {
      apply: (next, { body }) => {
        const sitting = sameSitting(next.nodes, { date: date(body.date), title: txt(body.title, 140), clinician: txt(body.clinician, 120) });
        const visit = sitting || makeEntry(next, { ...body, kind: "visit" }), bytes = paperBytes(body.data);
        if (sitting) {
          const { story, ...filled } = fillVisit(sitting, next.visitStories?.[sitting.id], { ...body, clinician: txt(body.clinician, 120), specialty: txt(body.specialty, 100), mode: ["Virtual", "In person"].includes(body.mode) ? body.mode : "" });
          Object.assign(sitting, filled);
          setVisitStory(next, sitting.id, story);
        }
        const known = Object.entries(next.sources).find(([, source]) => sameHospital(source.name, visit.title))?.[0], named = paperName(txt(body.fileName, 140), bytes.mime);
        const n = {
          id: randomUUID(),
          kind: "scan",
          source: known || sourceNamed(next, visit.title),
          author: visit.clinicians[0] || visit.title,
          date: visit.date,
          text: shownInBrowser(bytes.mime) ? "The paper record for this visit." : keptFileKind(named.ending),
          title: named.title || "Paper record",
          ...(named.ending && { ending: named.ending }),
          mime: bytes.mime,
          importedAt: new Date().toISOString(),
          fileKey: paperKey(bytes.data),
        };
        const words = readPapers.get(paperKey(bytes.data));
        if (words) n.fullText = words;
        // The visit keeps the paper it was first read from.
        if (!sitting) visit.paper = n.id;
        files.write(paper(n), bytes.data);
        next.nodes.push(n);
        (next.visitPlacements ||= {})[n.id] = visitPlacement(next, visit.id);
        if (body.problem) next.edges.push(edge(body.problem, n.id, "documented in", n.id));
        return sitting ? { ...visit, paper: n.id, joined: true } : visit;
      },
    },
    "POST /api/scan": {
      apply: (next, { body }) => {
        const { data: bytes, mime } = paperBytes(body.data);
        const source = body.site ? chooseSource(next, body) : "paper";
        const n = {
          id: randomUUID(),
          kind: "scan",
          source,
          author: txt(body.practice, 120) || required(next.sources[source]?.name),
          ...asRemembered(body.date),
          text: txt(body.text) || "Original scanned document.",
          title: required(txt(body.title, 140)),
          mime,
          importedAt: new Date().toISOString(),
          fileKey: paperKey(bytes),
        };
        // Read when the file was chosen. If that had not finished, it is read when the record is opened.
        const words = readPapers.get(paperKey(bytes));
        if (words) n.fullText = words;
        if (body.problem) {
          getNode(next, body.problem, ["problem", "condition"]);
          next.edges.push(edge(body.problem, n.id, "documented in", n.id));
        }
        files.write(paper(n), bytes);
        next.nodes.push(n);
        return { id: n.id };
      },
    },
  };
};
