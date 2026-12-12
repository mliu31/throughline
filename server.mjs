import http from "node:http";
import https from "node:https";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { edge, generateBrief, loadWorkspace, related, reportType, sectionTitles, seed, vendors } from "./model.mjs";
import * as smart from "./smart.mjs";
import { canPlaceRecord } from "./public/history.js";
const root = path.dirname(fileURLToPath(import.meta.url)),
  dir = path.resolve(
    process.env.ASTER_DATA ||
      path.join(root, ".aster", process.env.SMART_ENV === "sandbox" ? "sandbox" : "local"),
  );
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const port = Number(process.env.PORT || 5173), readerPort = Number(process.env.SHARE_PORT || port + 1);
const sessions = new Map(), profiles = {};
const token = () => randomBytes(32).toString("base64url"),
  hash = (s) => createHash("sha256").update(s).digest("hex");
const escape = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]),
  );
const now = () => new Date().toISOString(), today = () => now().slice(0, 10);
for (const key of ["demo", "personal"]) {
  const file = path.join(dir, key + ".json");
  profiles[key] = fs.existsSync(file) ? loadWorkspace(JSON.parse(fs.readFileSync(file, "utf8"))) : seed(key === "personal");
}
function save(key, db) {
  const file = path.join(dir, key + ".json");
  fs.writeFileSync(file + ".tmp", JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(file + ".tmp", file);
  profiles[key] = db;
}
function txt(v, max = 10000) {
  return String(v || "").trim().slice(0, max);
}
function required(v) {
  if (!v) throw Error("Complete the required fields.");
  return v;
}
function date(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw Error("Choose a valid date.");
  return v;
}
function getNode(db, id, kind) {
  const n = db.nodes.find((n) => n.id === id && (!kind || n.kind === kind));
  if (!n) throw Error("Record not found.");
  return n;
}
function visitPlacement(db, visitId) {
  const visit = db.nodes.find(n => n.id === visitId && n.kind === "visit" && n.source);
  if (visit) return { visitId, source: visit.source, display: visit.title };
  for (const record of db.nodes) {
    const issuer = db.sources[record.source]?.issuer;
    const prefix = record.id.split("/")[0] + "/";
    if (!record.raw || !issuer || !visitId.startsWith(prefix + "Encounter/")) continue;
    const reference = smart.encounterReferences(record.raw, issuer).find(ref => prefix + ref.reference === visitId);
    if (reference) return { visitId, source: record.source, display: reference.display };
  }
  throw Error("Choose a visit from this workspace.");
}
function projection(n) {
  return {
    id: n.id,
    kind: n.kind,
    title: n.title,
    text: n.text,
    date: n.date,
    author: n.author,
    source: n.source,
  };
}
function state(db) {
  const nodes = new Map(db.nodes.map(n => [n.id, n]));
  const conceptLabel = value => value?.text || (value?.coding || []).find(coding => coding.display)?.display;
  return {
    ...db,
    nodes: db.nodes.map(({ raw, attachments, ...n }) => {
      const issuer = db.sources[n.source]?.issuer;
      const prefix = n.id.split("/")[0] + "/";
      const reasonLabel = ref => {
        if (ref?.display) return ref.display;
        const reference = issuer && smart.resourceReference(ref?.reference, issuer, "Condition");
        return reference && conceptLabel(nodes.get(prefix + reference)?.raw?.code);
      };
      return {
        ...n,
        attachments: attachments?.map(({ data, ...a }) => a),
        hasRaw: !!raw,
        resourceType: raw?.resourceType,
        reportType: reportType(raw),
        ...(raw?.resourceType === "DocumentReference" ? { practiceSetting: conceptLabel(raw.context?.practiceSetting) || "" } : {}),
        ...(raw?.resourceType === "Condition" ? {
          visitReason: (raw.category || []).some(category => /^reason for visit$/i.test(category.text || "") ||
            category.coding?.some(code => code.code === "reason-for-visit" || /^reason for visit$/i.test(code.display || ""))),
        } : {}),
        ...(raw && issuer ? {
          encounterReferences: smart.encounterReferences(raw, issuer).map(({ reference, display }) => ({
            id: prefix + reference, display,
          })),
          requestReferences: smart.serviceRequestReferences(raw, issuer).map(({ reference }) => prefix + reference),
        } : {}),
        ...(raw?.resourceType === "ServiceRequest" ? {
          requestedFor: raw.occurrenceDateTime || raw.occurrencePeriod?.start || "",
          requestStatus: raw.status || "",
          requestIntent: raw.intent || "",
        } : {}),
        ...(n.kind === "visit" && raw ? {
          completed: raw.status === "finished",
          encounterStatus: raw.status || "",
          encounterStart: raw.period?.start || "",
          specialty: conceptLabel(raw.serviceType) || "",
          department: (raw.location || []).find(item => item.location?.display)?.location.display || "",
          organization: raw.serviceProvider?.display || "",
          visitTypes: (raw.type || []).filter(type => !type.coding?.some(code => code.system === "http://www.ama-assn.org/go/cpt"))
            .map(conceptLabel).filter(Boolean),
          mode: raw.class?.code === "VR" ? "Virtual" : "",
          reasons: [...(raw.reasonCode || []).map(conceptLabel), ...(raw.reasonReference || []).map(reasonLabel)].filter(Boolean),
          diagnoses: (raw.diagnosis || []).map(entry => reasonLabel(entry.condition)).filter(Boolean),
          clinicians: (raw.participant || []).map(p => p.individual).filter(individual =>
            issuer && ["Practitioner", "PractitionerRole"].some(type => smart.resourceReference(individual?.reference, issuer, type))
          ).map(individual => individual.display).filter(Boolean)
        } : {}),
      };
    }),
    shares: db.shares.map(({ id, title, expires, revoked, created }) => ({
      id,
      title,
      expires,
      revoked,
      created,
    })),
    configured: Object.fromEntries(Object.keys(vendors).map((k) => [k, !!smart.configuration(k).client])),
  };
}
function makeEntry(db, b) {
  const kind = ["problem","visit"].includes(b.kind) ? b.kind : "note";
  const n = {
    id: randomUUID(),
    kind,
    title: required(txt(b.title, 140)),
    text: required(txt(b.text)),
    date: date(b.date),
    author: db.patient,
    source: "journal",
  };
  if (kind === "visit") {
    if (n.date > today() || new Date(n.date).toISOString().slice(0,10) !== n.date || b.attended !== "yes") throw Error("Confirm a completed visit on a valid past or current date.");
    n.completed = true;
    n.specialty = required(txt(b.specialty, 100));
    n.mode = ["Virtual","In person"].includes(b.mode) ? b.mode : "";
    n.clinicians = b.clinician?.trim() ? [txt(b.clinician, 120)] : [];
  }
  if (b.problem) {
    getNode(db, b.problem, "problem");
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
function sections(db, id, value) {
  const valid = new Set(related(db, id).map((n) => n.id));
  if (!Array.isArray(value) || value.length !== 4) throw Error("A brief has four sections.");
  return value.map((v) => ({
    text: txt(v.text, 12000),
    refs: [...new Set(v.refs || [])].filter((k) => valid.has(k)),
  }));
}
function sharePage(s) {
  const sources = s.snapshot.records;
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Shared visit brief · throughline</title><link rel="icon" href="/mark.svg"><link rel="stylesheet" href="/share.css"><main><header><b><img src="/mark.svg" width="30" height="30" alt=""> throughline</b><span>Shared visit brief</span></header><p class="kicker">' +
    (s.snapshot.demo ? "SYNTHETIC CASE · " : "") + "PATIENT-PREPARED BRIEF</p><h1>" + escape(s.title) +
    "</h1><p>" + escape(s.snapshot.patient) + " · Prepared " + escape(s.created.slice(0, 10)) +
    " · Expires " + escape(s.expires.slice(0, 10)) + "</p>" +
    s.snapshot.sections.map((x) =>
      "<section><h2>" + escape(x.title) + "</h2><p>" + escape(x.text) + "</p>" + x.refs.map((id) =>
        '<a href="#r' + sources.findIndex((n) =>
          n.id === id
        ) + '">' + escape(
          sources.find((n) => n.id === id)?.title,
        ) + "</a>"
      ).join(" ") + "</section>"
    ).join("") + "<h2>Source material</h2>" +
    sources.map((n, i) =>
      '<article id="r' + i + '"><b>' + escape(n.title) + "</b><small>" +
      escape([n.date, n.author, n.sourceName].filter(Boolean).join(" · ")) + "</small><p>" + escape(n.text) +
      "</p></article>"
    ).join("") + "</main></html>";
}
const staticFiles = {
  "/wrapped.js": ["wrapped.js", "text/javascript"],
  "/art.js": ["art.js", "text/javascript"],
  "/wrapped.css": ["wrapped.css", "text/css"],
  "/vendor/d3.js": ["../node_modules/d3/dist/d3.min.js", "text/javascript"],
  "/history.js": ["history.js", "text/javascript"],
  "/": ["index.html", "text/html"],
  "/app.js": ["app.js", "text/javascript"],
  "/icons.js": ["icons.js", "text/javascript"],
  "/map.js": ["map.js", "text/javascript"],
  "/styles.css": ["styles.css", "text/css"],
  "/share.css": ["share.css", "text/css"],
  "/mark.svg": ["mark.svg", "image/svg+xml"],
  "/throughline.png": ["throughline.png", "image/png"],
};
async function handler(req, res, reader) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  );
  const send = (code, data, type = "application/json") => {
    res.writeHead(code, { "Content-Type": type + (type.startsWith("text/") ? "; charset=utf-8" : "") });
    res.end(type === "application/json" ? JSON.stringify(data) : data);
  };
  try {
    const url = new URL(req.url, "http://localhost"), p = url.pathname;
    if (p.startsWith("/s/")) {
      const h = hash(p.slice(3)),
        s = Object.values(profiles).flatMap((d) => d.shares).find((x) => x.hash === h);
      if (!s || s.revoked || Date.parse(s.expires) <= Date.now()) {
        return send(410, "This brief link has expired or was revoked.", "text/plain");
      }
      return send(200, sharePage(s), "text/html");
    }
    if (reader && p !== "/share.css" && p !== "/mark.svg") return send(404, "Not found", "text/plain");
    const host = req.headers.host || "";
    if (!reader && !["localhost:" + port, "127.0.0.1:" + port].includes(host)) {
      return send(403, "Open the private workspace on localhost.", "text/plain");
    }
    let sid = (req.headers.cookie || "").match(/(?:^|; )aster=([A-Za-z0-9_-]+)/)?.[1],
      session = sessions.get(sid);
    if (p === "/" && !session) {
      if (req.headers["sec-fetch-site"] === "cross-site") {
        return send(403, "Open throughline directly.", "text/plain");
      }
      sid = token();
      session = { profile: process.env.ASTER_PROFILE === "personal" ? "personal" : "demo" };
      sessions.set(sid, session);
      res.setHeader("Set-Cookie", "aster=" + sid + "; HttpOnly; SameSite=Lax; Path=/");
    }
    if (Object.hasOwn(staticFiles, p)) {
      return send(200, fs.readFileSync(path.join(root, "public", staticFiles[p][0])), staticFiles[p][1]);
    }
    if (!session) return send(401, { error: "Open the workspace to start a session." });
    const key = session.profile,
      db = profiles[key],
      origin = (req.socket.encrypted ? "https://" : "http://") + host;
    if (req.method === "GET") {
      if (p === "/api/state") return send(200, state(db));
      if (p === "/api/brief") {
        return send(
          200,
          db.briefs[url.searchParams.get("id")] || generateBrief(db, url.searchParams.get("id")),
        );
      }
      if (p === "/api/source") {
        const n = getNode(db, url.searchParams.get("id"));
        return send(200, n.raw || projection(n));
      }
      if (p === "/api/scan") {
        const n = getNode(db, url.searchParams.get("id"), "scan");
        return send(200, fs.readFileSync(path.join(dir, n.id + ".scan")), n.mime);
      }
      if (p === "/api/attachment") {
        const n = getNode(db, url.searchParams.get("id")),
          a = n.attachments?.[Number(url.searchParams.get("index"))];
        if (!a?.available) throw Error("Document content unavailable.");
        const mime = a.contentType.split(";")[0];
        const inline = ["application/pdf", "text/plain", "text/html", "image/jpeg", "image/png"].includes(mime);
        if (!inline) res.setHeader("Content-Disposition", "attachment");
        // Source HTML is untrusted. Show it without scripts, outside requests, or access to this workspace.
        if (mime === "text/html") {
          res.setHeader("Content-Security-Policy",
            "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
        }
        return send(200, Buffer.from(a.data, "base64"), inline ? mime : "application/octet-stream");
      }
      if (p === "/api/preview") return send(200, smart.preview(url.searchParams.get("key"), sid + key));
      // Leave the portal's page before the import starts. Its logout redirect can interrupt a slow response.
      if (p === "/oauth/callback") {
        return send(200, '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="0;url=/oauth/import' +
          escape(url.search) + '"><title>Importing records · throughline</title><link rel="icon" href="/mark.svg"><link rel="stylesheet" href="/share.css"><main><h1>Importing your records</h1><p role="status">This can take a minute. Keep this page open.</p></main></html>', "text/html");
      }
      if (p === "/oauth/import") {
        try {
          const k = await smart.receive(url.searchParams, sid + key);
          res.writeHead(303, { Location: "/?import=" + k });
        } catch (e) {
          res.writeHead(303, { Location: "/?syncError=" + encodeURIComponent(e.message) });
        }
        return res.end();
      }
      return send(404, { error: "Not found" });
    }
    if (
      req.method !== "POST" || req.headers.origin !== origin ||
      !req.headers["content-type"]?.startsWith("application/json")
    ) return send(403, { error: "Private workspace request required." });
    let total = 0;
    const parts = [];
    for await (const chunk of req) {
      total += chunk.length;
      if (total > 15 * 1024 * 1024) throw Error("File exceeds 10 MB.");
      parts.push(chunk);
    }
    const b = JSON.parse(Buffer.concat(parts).toString() || "{}");
    if (p === "/api/workspace") {
      session.profile = b.personal ? "personal" : "demo";
      return send(200, {});
    }
    if (p === "/api/connect") {
      if (db.demo) throw Error("Switch to your personal workspace to connect a live source.");
      return send(200, { url: await smart.begin(b.source, sid + key, origin + "/oauth/callback") });
    }
    const next = structuredClone(profiles[key]);
    let result = {};
    if (p === "/api/confirm") smart.confirm(b.key, sid + key, next);
    else if (p === "/api/integration") {
      const name = required(txt(b.name,100)).replace(/\s+/g," ");
      next.integrationRequests ||= [];
      if (!next.integrationRequests.some(r=>r.name.toLowerCase()===name.toLowerCase()))
        next.integrationRequests.push({name,date:today()});
    }
    else if (p === "/api/entries") result = makeEntry(next, b);
    else if (p === "/api/visit-placement") {
      const record = getNode(next, b.recordId);
      if (!canPlaceRecord(record)) throw Error("Choose a record to place under a visit.");
      if (typeof b.visitId !== "string") throw Error("Choose a visit.");
      next.visitPlacements ||= {};
      if (b.visitId) next.visitPlacements[record.id] = visitPlacement(next, b.visitId);
      else delete next.visitPlacements[record.id];
    }
    else if (p === "/api/resolution") {
      const problem = getNode(next, b.id, "problem");
      if (b.date) {
        const end = date(b.date);
        if (new Date(end).toISOString().slice(0, 10) !== end || end < problem.date || end > today())
          throw Error("Choose a date between the first entry and today.");
        problem.resolvedOn = end;
      } else delete problem.resolvedOn;
    }
    else if (p === "/api/link") {
      const a = getNode(next, b.from), z = getNode(next, b.to);
      if (a.id === z.id) throw Error("Choose two different records.");
      const labels = [
        "discussed at",
        "described in",
        "my related record",
        "investigated",
        "tested for",
        "prescribed for",
        "effect considered",
        "I noticed this after",
      ];
      if (!labels.includes(b.label)) throw Error("Choose a relationship.");
      const reason = required(txt(b.reason));
      const ev = b.evidence ? getNode(next, b.evidence) : {
        id: randomUUID(),
        kind: "note",
        title: "Linked records",
        text: reason,
        date: today(),
        author: next.patient,
        source: "journal",
      };
      if (!ev.source) throw Error("Choose a dated source record.");
      const e = {
        ...edge(a.id, z.id, b.label, ev.id),
        enteredBy: next.patient,
        enteredAt: now(),
        annotation: reason,
      };
      if (next.edges.some((x) => x.id === e.id)) throw Error("These records are already linked.");
      if (!b.evidence) next.nodes.push(ev);
      next.edges.push(e);
    } else if (p === "/api/scan") {
      const bytes = Buffer.from(String(b.data || ""), "base64");
      const mime = bytes.subarray(0, 5).toString() === "%PDF-"
        ? "application/pdf"
        : bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        ? "image/png"
        : bytes.subarray(0, 3).toString("hex") === "ffd8ff"
        ? "image/jpeg"
        : "";
      if (!mime || bytes.length > 10 * 1024 * 1024) throw Error("Choose a PDF, PNG, or JPEG up to 10 MB.");
      const n = {
        id: randomUUID(),
        kind: "scan",
        source: "paper",
        author: required(txt(b.practice, 120)),
        date: date(b.date),
        text: txt(b.text) || "Original scanned document.",
        title: required(txt(b.title, 140)),
        mime,
      };
      if (b.problem) {
        getNode(next, b.problem, "problem");
        next.edges.push(edge(b.problem, n.id, "documented in", n.id));
      }
      fs.writeFileSync(path.join(dir, n.id + ".scan"), bytes, { mode: 0o600 });
      next.nodes.push(n);
      result = { id: n.id };
    } else if (p === "/api/drafts") {
      if (!b.consent) throw Error("Consent is required before creating a draft.");
      const transcript =
        "Patient: I felt dizzy when I stood up this morning.\nClinician: What would you like to cover today?\nPatient: I want to review my blood pressure readings and the dose I took.";
      const draft = {
        id: randomUUID(),
        transcript,
        text: transcript.split("\n").filter((x) => x.startsWith("Patient: ")).map((x) => x.slice(9)).join(
          "\n",
        ),
        created: now(),
        consent: true,
      };
      next.drafts.push(draft);
      result = draft;
    } else if (p === "/api/draft-action") {
      const d = next.drafts.find((d) => d.id === b.id);
      if (!d) throw Error("Draft no longer exists.");
      if (b.action === "save") d.text = required(txt(b.text));
      else {
        if (b.action === "approve") {
          result = makeEntry(next, {
            ...b,
            kind: "note",
            title: "Approved synthetic visit note",
            date: today(),
          });
        } else if (b.action !== "discard") throw Error("Unknown draft action.");
        next.drafts = next.drafts.filter((x) => x !== d);
      }
    } else if (p === "/api/brief") {
      getNode(next, b.problem, "problem");
      next.briefs[b.problem] = sections(next, b.problem, b.sections);
    } else if (p === "/api/share") {
      const n = getNode(next, b.problem, "problem"), ss = sections(next, n.id, b.sections);
      const selected = ss.map((x, i) => ({ ...x, title: sectionTitles[i], include: b.included?.includes(i) }))
        .filter((x) => x.include && x.text);
      if (!selected.length) throw Error("Select at least one section.");
      const allowed = new Set(b.records || []);
      selected.forEach((x) => x.refs = x.refs.filter((i) => allowed.has(i)));
      const records = related(next, n.id).filter((r) => allowed.has(r.id)).map((r) => ({
        ...projection(r),
        sourceName: next.sources[r.source]?.name ||
          ({ journal: "Patient journal", paper: "Paper practice" }[r.source]),
      }));
      const secret = token(), days = Number(b.days);
      if (![1, 7, 30].includes(days)) throw Error("Choose a valid expiry.");
      const created = Date.now();
      const s = {
        id: randomUUID(),
        title: n.title,
        created: new Date(created).toISOString(),
        expires: new Date(created + days * 86400000).toISOString(),
        hash: hash(secret),
        revoked: false,
        snapshot: { patient: next.patient, demo: next.demo, sections: selected, records },
      };
      next.shares.push(s);
      result = {
        url: (process.env.SHARE_BASE_URL || ("http://" + host.split(":")[0] + ":" + readerPort)).replace(
          /\/$/,
          "",
        ) + "/s/" + secret,
        expires: s.expires,
      };
    } else if (p === "/api/revoke") {
      const s = next.shares.find((s) => s.id === b.id);
      if (!s) throw Error("Link not found.");
      s.revoked = true;
    } else return send(404, { error: "Not found" });
    save(key, next);
    return send(200, result);
  } catch (e) {
    return send(400, { error: e instanceof SyntaxError ? "Invalid request." : e.message });
  }
}
const tls = process.env.ASTER_TLS_CERT && process.env.ASTER_TLS_KEY;
const ownerHandler = (req, res) => handler(req, res, false);
const ownerServer = tls
  ? https.createServer({
    cert: fs.readFileSync(process.env.ASTER_TLS_CERT),
    key: fs.readFileSync(process.env.ASTER_TLS_KEY),
  }, ownerHandler)
  : http.createServer(ownerHandler);
ownerServer.listen(
  port,
  "127.0.0.1",
  () => console.log("throughline workspace: " + (tls ? "https" : "http") + "://localhost:" + port),
);
http.createServer((req, res) => handler(req, res, true)).listen(
  readerPort,
  "127.0.0.1",
  () => console.log("Share reader: http://localhost:" + readerPort),
);
