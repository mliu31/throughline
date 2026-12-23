// Records coming in: signing in to a health system's portal, a run through several of them, and scans from a disc.
import { placeScans } from "./model.mjs";
import * as smart from "../adapters/smart.mjs";
import { redirect, reply } from "../http/http.mjs";

export default ({ profiles, save, gather, scans, practicing, confirmImport, chooseSource, dropEmptySources, escape, txt }) => {
  // A real health system signs in only from the personal workspace, a vendor's test system only from Test Patient.
  const rightSystems = (db) => {
    if (!db.demo && practicing !== !!db.test) {
      throw Error(db.test ? "Open your personal workspace to sign in to a real health system." : "Open the Test Patient workspace to sign in to a test system.");
    }
  };
  const canConnect = (db) => {
    rightSystems(db);
    if (db.demo) throw Error("Switch to your personal workspace to connect a live source.");
  };
  const begin = (owner, origin, id, source) => smart.begin(id, owner, origin + "/oauth/callback", source);
  return {
    "POST /api/connect": {
      ask: async ({ db, body, owner, origin }) => {
        canConnect(db);
        if (!Object.hasOwn(db.sources, body.source)) throw Error("Add this health system before connecting it.");
        return { url: await begin(owner, origin, body.source, db.sources[body.source]) };
      },
    },
    // One athenahealth sign-in lists every practice that holds the patient's chart. Each chart is filed under its practice.
    "POST /api/connect-athenahealth": {
      ask: async ({ db, owner, origin }) => {
        canConnect(db);
        return { url: await begin(owner, origin, "athena", smart.athenaLogin) };
      },
    },
    "POST /api/gather-start": {
      ask: ({ db, body, owner }) => {
        rightSystems(db);
        return gather.start(owner, db, body.sources) || {};
      },
    },
    "POST /api/gather-next": {
      ask: ({ key, body, owner, origin }) => gather.next(owner, (id) => begin(owner, origin, id, profiles[key].sources[id]),
        { skip: txt(body.skip, 100), waiting: (k) => { try { return !!smart.preview(k, owner); } catch { return false; } } }),
    },
    "POST /api/gather-stop": { ask: ({ owner }) => { gather.stop(owner); return {}; } },
    "POST /api/gather-clear": { ask: ({ owner }) => { gather.clear(owner); return {}; } },
    "GET /api/preview": { ask: ({ query, owner }) => smart.preview(query.key, owner) },
    "POST /api/confirm": {
      apply: (next, { body, owner }) => {
        const item = gather.awaiting(owner, body.key);
        try {
          return { gather: !!item, ...confirmImport(item, body.key, owner, next) };
        } catch (error) {
          if (item) gather.failed(item, error);
          throw error;
        }
      },
    },
    // Leave the portal's page before the import starts. Its logout redirect can interrupt a slow response.
    "GET /oauth/callback": {
      ask: ({ url }) => reply(200, '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="0;url=/oauth/import' +
        escape(url.search) + '"><title>Importing records · throughline</title><link rel="icon" href="/mark.svg"><link rel="stylesheet" href="/share.css"><main><h1>Importing your records</h1><p role="status">This can take a minute. Keep this page open.</p></main></html>', "text/html"),
    },
    "GET /oauth/import": {
      ask: async ({ url, key, owner }) => {
        const step = gather.arrived(owner, url.searchParams.get("state"));
        try {
          if (step && !step.fresh) return redirect("/?gather=1");
          const k = await smart.receive(url.searchParams, owner);
          // Cancelled while the portal was still answering. Save nothing.
          if (step && step.item.status !== "importing") return redirect("/");
          // In a run, the second portal onward imports on its own when it is clearly the same patient. Anything else waits for a check.
          const latest = structuredClone(profiles[key]), found = smart.preview(k, owner);
          // In test mode a different birth date is not refused, so the patient is asked instead.
          const otherBirthDate = process.env.SMART_ENV !== "sandbox" && latest.birthDate && found.dob && latest.birthDate !== found.dob;
          if (step && (latest.sources[found.source]?.patientId || otherBirthDate || gather.samePerson(latest, found))) {
            confirmImport(step.item, k, owner, latest);
            save(key, latest);
            return redirect("/?gather=1");
          }
          if (step) Object.assign(step.item, { status: "confirm", key: k });
          return redirect("/?import=" + k);
        } catch (e) {
          if (step) gather.failed(step.item, e);
          return redirect(step ? "/?gather=1" : "/?syncError=" + encodeURIComponent(e.message));
        }
      },
    },
    "GET /api/imaging": { ask: ({ db, query, owner }) => scans.review(query.id, owner, db) },
    "POST /api/imaging-start": {
      ask: ({ db, owner }) => {
        if (db.demo) throw Error("Switch to your personal workspace to add your scans.");
        return { id: scans.begin(owner) };
      },
    },
    "POST /api/imaging-cancel": { ask: ({ body, owner }) => scans.cancel(body.id, owner) || {} },
    // One scan file or ZIP, sent as it is. It goes straight to disk, because a disc can hold gigabytes.
    "POST /api/imaging-file": { takes: "bytes", ask: ({ query, owner, req }) => scans.receive(query.id, owner, req) },
    "POST /api/imaging-save": {
      apply: (next, { body, owner }) => {
        const source = body.site && body.site !== "scan" && chooseSource(next, body);
        const result = { ids: scans.save(body.id, owner, body.studies, next) };
        if (source) for (const n of next.nodes) if (result.ids.includes(n.id)) n.source = source;
        placeScans(next);
        dropEmptySources(next);
        return result;
      },
    },
  };
};
