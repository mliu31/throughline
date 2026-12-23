// Asking hospitals for records: writing the letters, finding where each goes, sending them and keeping track of the answers.
import * as directory from "../adapters/hospitals/directory.mjs";
import { listDrafts, removeDraft } from "./drafts.mjs";
import * as requests from "./service.mjs";
import { homePage } from "../adapters/hospitals/websites.mjs";
import { reply } from "../http/http.mjs";

export default ({ files, txt, lookFor, settleDraft, profiles, save }) => {
  // Writing a PDF and sending an email take time. They finish first, then what they changed is saved onto the latest workspace.
  // A send is also saved as under way before anything leaves (service.mjs keeps that outbox), through `keep`.
  const sending = (how, settles) => ({
    prepare: ({ key, body }) => how(profiles[key], body, files, (change) => {
      const next = structuredClone(profiles[key]), result = change(next);
      save(key, next);
      return result;
    }),
    apply: (next, { body }, finish) => {
      const result = finish(next) || {};
      if (settles || result.status === "sent") settleDraft(next, body.id);
      return result;
    },
  });
  return {
    "GET /api/request-signature": { ask: ({ db, query }) => reply(200, requests.signatureOn(db, query.id, files), "image/png") },
    "GET /api/request-letter": {
      ask: async ({ db, query }) => {
        const letter = await requests.letterFile(db, query.id, query.kind || "request", files);
        return reply(200, letter.bytes, "application/pdf", { "Content-Disposition": "inline; filename*=UTF-8''" + encodeURIComponent(letter.name) });
      },
    },
    "GET /api/request-email": {
      ask: async ({ db, query }) => reply(200, await requests.draft(db, query.id, query.kind || "request", txt(query.to, 160), files), "message/rfc822",
        { "Content-Disposition": 'attachment; filename="Records request.eml"' }),
    },
    "GET /api/health-systems": {
      ask: ({ query }) => directory.search(txt(query.q, 100), undefined, Infinity, Object.hasOwn(directory.platforms, query.platform) ? query.platform : ""),
    },
    "POST /api/request-find": {
      ask: ({ db, key, body }) => {
        const request = !db.demo && requests.find(db, body.id);
        if (!request || db.sources[request.source]?.sandbox) throw Error("Choose a real hospital.");
        const website = txt(body.website, 300);
        if (website && !homePage(website)) throw Error("Enter the hospital’s website, such as www.example.org.");
        return lookFor(key, request, website) || {};
      },
    },
    "POST /api/request-send": sending(requests.send, true),
    "POST /api/request-fax": sending(requests.sendFax, false),
    "POST /api/request-fax-check": sending(requests.checkFax, false),
    "POST /api/request-create": {
      prepare: async ({ db, body }) => {
        const draft = structuredClone(db);
        const ids = await requests.create(draft, body, files, db.demo ? [] : listDrafts(files));
        const rewritten = new Set((db.recordRequests || []).map(({ id }) => id).filter((id) => !draft.recordRequests.some((r) => r.id === id)));
        return { draft, ids, rewritten };
      },
      apply: (next, _, { draft, ids, rewritten }) => {
        next.recordRequests = [...(next.recordRequests || []).filter((r) => !rewritten.has(r.id)), ...draft.recordRequests.filter(({ id }) => ids.includes(id))];
        next.contactDetails = draft.contactDetails;
        for (const id of ids) settleDraft(next, id);
        return { ids };
      },
      // A new letter needs somewhere to go, so the lookup starts right away.
      after: (next, { key }, { ids }) => {
        for (const id of ids) {
          const request = requests.find(next, id);
          if (!next.sources[request.source]?.sandbox) lookFor(key, request);
        }
      },
    },
    "POST /api/request-update": {
      apply: (next, { body }) => {
        const hospital = next.recordRequests?.find(({ id }) => id === body.id)?.hospital;
        // A send that stopped partway is said once: that it was said is saved, and the patient reads why nothing changed.
        try { requests.update(next, body, files); } catch (error) { if (error.told) return reply(409, { error: error.message }); throw error; }
        settleDraft(next, body.id, hospital);
      },
    },
    "POST /api/request-draft-remove": {
      apply: (next, { body }) => {
        if (next.demo) throw Error("Draft not found.");
        removeDraft(files, body.id);
      },
    },
  };
};
