import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { athenaPractice, connectionId } from "./hospitals/directory.mjs";
import { chartTypes, edge, normalize, rtypes, sandboxSourceNames, vendors } from "../records/model.mjs";
import { incomplete, searched, someIncomplete } from "../../shared/coverage.js";
import { importFailure, refusal } from "../../shared/words.js";
const states = new Map(), previews = new Map();
// Epic needs a category, or a document type, on most searches. Each value comes from its API specification.
const epicSearches = {
  Observation: ["vital-signs", "laboratory", "imaging", "genomics", "social-history", "survey", "functional-mental-status",
    "obstetrics-gynecology", "external-results", "external-vital-signs"],
  Condition: ["problem-list-item", "encounter-diagnosis", "medical-history", "reason-for-visit", "health-concern", "infection",
    "genomics", "external-problem-list-item", "external-encounter-diagnosis"],
  DiagnosticReport: ["LAB", "RAD", "LP29708-2", "LP7839-6", "external-diagnosticreport"],
  DocumentReference: ["clinical-note", "type=11502-2", "imaging-result", "external-clinical-note", "document-information",
    "correspondence"],
  CarePlan: ["38717003", "734163000", "736271009"],
};
// Epic sends an app to every hospital on its own only when all of its APIs are on the USCDI v3 list. The production
// registration leaves these out, so a real hospital is never asked for them. The sandbox keeps them for testing.
// https://fhir.epic.com/Documentation?docId=patientfacingfhirapps
const beyondStandard = {
  types: ["FamilyMemberHistory", "QuestionnaireResponse", "Appointment"],
  searches: {
    Observation: ["genomics", "functional-mental-status", "obstetrics-gynecology"],
    Condition: ["medical-history", "reason-for-visit", "infection", "genomics"],
    DocumentReference: ["imaging-result", "document-information", "correspondence"],
    CarePlan: ["736271009"],
  },
};
// Parameters a vendor refuses to search without. athenahealth needs the kind of medication record, so every kind is asked for.
const required = {
  athena: { MedicationRequest: "intent=proposal,plan,order,original-order,reflex-order,filler-order,instance-order,option" },
};
const searchesFor = (sandbox) => sandbox ? epicSearches : Object.fromEntries(Object.entries(epicSearches)
  .map(([type, searches]) => [type, searches.filter((search) => !beyondStandard.searches[type]?.includes(search))]));
const nonce = () => randomBytes(32).toString("base64url");
// athenahealth's shared FHIR server serves every practice. Signing in there lists each chart the patient's login reaches.
// https://docs.athenahealth.com/api/guides/base-fhir-urls
export const athenaShared = {
  sandbox: "https://api.preview.platform.athenahealth.com/fhir/r4",
  production: "https://api.platform.athenahealth.com/fhir/r4",
};
export const athenaLogin = { name: "athenahealth", platform: "athena", shared: true };
// Records are kept under their sign-in address. A practice reached only through the shared server adds its number.
const prefixFor = (platform, issuer, practice) => connectionId(platform, practice ? issuer + "#" + practice : issuer);
// One registration with a vendor covers every hospital that uses it. A source from the directory names its platform.
export function configuration(key, source) {
  const platform = source?.platform || key;
  if (!Object.hasOwn(vendors, platform)) throw Error("Unknown EHR source.");
  const prefix = platform.toUpperCase();
  const sandbox = process.env.SMART_ENV === "sandbox";
  const bases = {
    athena: athenaShared.sandbox,
    epic: "https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4",
  };
  // The shared server is the vendor's own, so it takes the test registration in test mode.
  const shared = platform === "athena" && (source?.shared || Object.values(athenaShared).includes(source?.issuer));
  return {
    platform,
    issuer: shared ? athenaShared[sandbox ? "sandbox" : "production"] : source?.platform ? source.issuer : sandbox ? bases[platform] : vendors[platform].issuer,
    // A sandbox registration is not valid at a real hospital.
    client: sandbox && source?.platform && !shared ? undefined : process.env[prefix + "_CLIENT_ID"],
    sandbox,
  };
}
function secure(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw Error("SMART endpoints require HTTPS.");
  }
  return url;
}
// A FHIR server can say why it refused. Keep its words, so a gap can be explained.
async function statedReason(res) {
  return outcomeText(await res.text().then(JSON.parse).catch(() => null));
}
// The words, then the server's own error numbers. The numbers tell causes apart that share the same words.
function outcomeText(body, limit = 300) {
  if (body?.resourceType !== "OperationOutcome") return "";
  return [...new Set((body.issue || []).map((issue) => {
    const codes = (issue.details?.coding || []).map(({ code }) => code).filter(Boolean).join(", ");
    // "Client not authorized for…" names what was left out, so it beats the general sentence.
    const named = /not authorized for /.test(issue.diagnostics || "") && issue.diagnostics;
    return [named || issue.details?.text || issue.diagnostics || issue.details?.coding?.[0]?.display, codes && "(code " + codes + ")"].filter(Boolean).join(" ");
  }).filter(Boolean))].join(" ").slice(0, limit);
}
// How long to wait before asking a busy server again. Tests make the waits instant.
// `patience` is how much of one run the source may spend making the app ask again: the waits, and the tries that failed
// before them. Three minutes holds the longest wait a server may name (30 seconds) six times, or a short "slow down" on
// every read of a whole import, so a source having a bad moment still gets its answers through. A source that is down,
// swamped or answering everything late spends it within a few minutes. After that nothing is asked twice, and the next
// read it does not answer stops the run, so the patient sits on "Importing" for a few minutes at most, not half an hour.
// `total` is the longest one run may take, however healthy the source: a source that answers every read, but each one
// slowly, would otherwise keep the patient on "Importing" for a quarter of an hour. What is left when it runs out is not asked.
export const retry = { waits: [1000, 3000], longest: 30000, patience: 180000, total: 300000, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };
// Seconds, or a date. Seconds may have a fraction ("0.5"), which is waited as the next whole second. A date names its month
// ("Wed, 21 Oct 2026 07:28:00 GMT"): a bare number such as "3.9" would otherwise read as a date long past. Whatever else a
// server sends there is ignored.
function retryAfter(res) {
  const value = res.headers.get("retry-after")?.trim();
  if (!value) return undefined;
  const ms = /^(\d+(\.\d*)?|\.\d+)$/.test(value) ? Math.ceil(Number(value)) * 1000
    : /[a-z]/i.test(value) ? Date.parse(value) - Date.now() : NaN;
  return Number.isNaN(ms) ? undefined : Math.max(0, ms);
}
// Reads in a row that could not reach a source, or that it was too busy to answer, before the import stops asking it
// (see receive).
const unanswered = 3;
// The network's own failure: no connection, or one that dropped partway through an answer. A redirect, which the app
// never follows, is the source's answer, and a fault in the app's own code is neither.
const redirected = (error) => error instanceof TypeError && error.cause?.message === "unexpected redirect";
const unreachable = (error) => ["TimeoutError", "AbortError"].includes(error?.name) || (error instanceof TypeError && !redirected(error) &&
  (["fetch failed", "terminated"].includes(error.message) || /^UND_ERR_/.test(error.cause?.code || "") || error.cause?.name === "SocketError"));
// A busy server says so with 429, a 5xx, or a 400 it calls transient.
const busyStatus = (status, said = "") => [429, 500, 502, 503, 504].includes(status) || (status === 400 && /transient/i.test(said));
// A read the source did not answer, even after waiting and asking again: "unreachable" or "busy". Anything else it answered.
const stalled = (error) => !error ? "" : unreachable(error) ? "unreachable" : busyStatus(error.status, error.reason) ? "busy" : "";
// Asking again spends the run's patience (see retry). A read made outside a run spends none.
const spend = (run, ms) => { if (run) run.left -= ms; };
// A wait the run has no patience left for is not waited, and spends the rest of it.
function exhausted(run, wait) {
  if (!run || wait <= run.left) return false;
  run.left = 0;
  return true;
}
// A busy server may say how long to wait. A network that drops the connection is asked again too. 401 (the sign-in ended)
// and 403 (refused) are answers, so they are never asked again. A wait longer than a patient would sit through, or longer
// than the run has patience left for, is not waited: the answer stands.
async function patiently(read, run) {
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= retry.waits.length, began = Date.now();
    let res;
    try {
      res = await read();
    } catch (error) {
      if (!unreachable(error)) throw error;
      spend(run, Date.now() - began);
      const wait = retry.waits[attempt];
      if (last || exhausted(run, wait)) throw error;
      spend(run, wait);
      await retry.sleep(wait);
      continue;
    }
    if (res.ok) return res;
    if (!busyStatus(res.status, res.status === 400 ? await statedReason(res.clone()) : "")) return res;
    spend(run, Date.now() - began);
    const wait = retryAfter(res) ?? retry.waits[attempt];
    if (last || wait > retry.longest || exhausted(run, wait)) return res;
    spend(run, wait);
    await res.body?.cancel();
    await retry.sleep(wait);
  }
}
// The answer is read whole inside the try: a source that sends its headers and then stalls partway through the body has
// not answered, and is asked again like one that never answered at all.
async function request(url, { run, ...options } = {}) {
  const send = async () => {
    const res = await fetch(secure(url), { ...options, redirect: "error", signal: AbortSignal.timeout(25000) });
    if (res.ok) res.answer = await res.json();
    return res;
  };
  const res = options.method === "POST" ? await send() : await patiently(send, run);
  if (!res.ok) throw Object.assign(Error("EHR returned HTTP " + res.status), { status: res.status, reason: await statedReason(res) });
  return res.answer;
}
// More pages than one import reads. A next link that leads back to a page already read is the source's own fault.
const pagingLimit = () => Object.assign(Error("Pagination limit reached"), { coverage: "limit" });
const pagingLoop = () => Object.assign(Error("Pages lead back to one already read"), { coverage: "unreadable" });
// The run has taken as long as it may (see retry). What it has not asked is cut for the last reason a read went
// unanswered, or as unreachable.
function overtime(run) {
  if (!run.down && Date.now() - run.began >= retry.total) run.down = run.last || "unreachable";
  return run.down;
}
// Why a read failed, as a coverage reason (shared/coverage.js).
const reasonFor = (error) => error.status === 401 ? { code: "signed-out" } : error.status ? { code: "http", status: error.status }
  : error.coverage ? { code: error.coverage } : unreachable(error) ? { code: "unreachable" } : { code: "unreadable" };
function remember(store, value) {
  for (const [k, v] of store) if (v.until < Date.now()) store.delete(k);
  const k = nonce();
  store.set(k, { ...value, until: Date.now() + 600000 });
  return k;
}
function consume(store, key, session) {
  const item = store.get(key);
  if (!item || item.session !== session || item.until < Date.now()) {
    throw Error("This authorization has expired. Connect again.");
  }
  store.delete(key);
  return item;
}
export async function begin(sourceKey, session, redirect, source) {
  const { platform: key, client, issuer, sandbox } = configuration(sourceKey, source);
  if (!client) {
    if (sandbox && source?.platform) throw Error("This copy of throughline uses practice systems. Real hospitals need the production setup.");
    throw Error(
      "Register a patient-facing public client and set " + key.toUpperCase() +
        "_CLIENT_ID before connecting.",
    );
  }
  const conf = await request(issuer + "/.well-known/smart-configuration", {
    headers: { Accept: "application/json", ...(key === "epic" ? { "Epic-Client-ID": client } : {}) },
  });
  const auth = secure(conf.authorization_endpoint),
    token = secure(conf.token_endpoint).href,
    verifier = nonce();
  const oidNonce = nonce();
  const epicCharts = Object.keys(chartTypes).filter((type) => sandbox || !beyondStandard.types.includes(type));
  const defaultReads = ["Patient", "Binary", ...(key === "epic" ? ["Media", ...Object.keys(rtypes), ...epicCharts]
    : Object.keys(rtypes).filter((type) => type !== "ServiceRequest"))];
  const scopes = (process.env[key.toUpperCase() + "_SCOPES"] ||
    ["launch/patient", ...defaultReads.map((type) => `patient/${type}.read`)].join(" ")).trim().split(/\s+/);
  const supportedReads = new Set([...defaultReads, "ServiceRequest", ...Object.keys(chartTypes)]);
  const patientRead = (scope) => /^patient\/([A-Za-z]+)\.(read|r|rs)$/.exec(scope)?.[1];
  if (key === "athena" && !scopes.includes("openid")) scopes.push("openid");
  if (scopes.some((scope) => scope !== "launch/patient" && !(key === "athena" && scope === "openid") &&
    !supportedReads.has(patientRead(scope)))) throw Error("Only patient read scopes are supported.");
  const requested = new Set(scopes.map(patientRead));
  const serviceRequests = requested.has("ServiceRequest");
  const charts = Object.keys(chartTypes).filter((type) => key === "epic" ? epicCharts.includes(type) : requested.has(type));
  const state = remember(states, {
    key, sourceKey, name: source?.name || vendors[key].name, shared: !!source?.shared, practice: source?.practice, session, redirect, client, issuer, token, verifier, oidNonce, sandbox, serviceRequests, charts,
    jwks: conf.jwks_uri, oidIssuer: conf.issuer,
  });
  if (key === "athena") auth.searchParams.set("nonce", oidNonce);
  for (
    const [k, v] of Object.entries({
      response_type: "code",
      client_id: client,
      redirect_uri: redirect,
      scope: scopes.join(" "),
      aud: issuer,
      state,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    })
  ) auth.searchParams.set(k, v);
  return auth.href;
}
export function localRef(reference, issuer) {
  if (!reference) return "";
  const url = URL.parse(reference, issuer + "/");
  if (!url) return "";
  const shared = Object.values(athenaShared).find((base) => issuer.startsWith(new URL(base).origin + "/"));
  const bases = shared ? [issuer, shared] : [issuer];
  const base = bases.find((b) => url.href.startsWith(b + "/"));
  return base ? url.href.slice(base.length + 1) : "";
}
// FHIR allows 64 characters in an ID. Epic sends longer ones.
const resourceId = /^[A-Za-z0-9.-]{1,256}$/;
export function resourceReference(reference, issuer, type) {
  const ref = localRef(reference, issuer).replace(/\/_history\/[A-Za-z0-9.-]+$/, "");
  const [resourceType, id, extra] = ref.split("/");
  return resourceType === type && extra === undefined && resourceId.test(id || "") ? ref : "";
}
export function typedReferences(refs, issuer, type) {
  const matches = new Map();
  for (const item of refs) {
    const reference = resourceReference(item?.reference, issuer, type);
    if (!reference) continue;
    const display = typeof item.display === "string" ? item.display : "";
    if (!matches.has(reference) || display) matches.set(reference, { reference, display });
  }
  return [...matches.values()];
}
export function encounterReferences(resource, issuer) {
  const refs = resource?.resourceType === "DocumentReference" ? resource.context?.encounter || [] : [];
  return typedReferences([...refs, resource?.encounter, resource?.context], issuer, "Encounter");
}
// Allergies, vaccines and devices name the patient in another field. Appointments list them as a participant.
function belongsTo(resource, issuer, pid) {
  const named = [resource.subject, resource.patient].filter(Boolean);
  const people = named.length ? named : (resource.participant || []).map((entry) => entry.actor)
    .filter((actor) => resourceReference(actor?.reference, issuer, "Patient"));
  return people.length > 0 && people.every((entry) => resourceReference(entry.reference, issuer, "Patient") === "Patient/" + pid);
}
export function resultReferences(resource, issuer) {
  return typedReferences(resource?.resourceType === "DiagnosticReport" ? resource.result || [] : [], issuer, "Observation");
}
// A panel names the findings inside it. Read those too.
const findingReferences = (resource, issuer) => [...resultReferences(resource, issuer),
  ...typedReferences(resource?.resourceType === "Observation" ? resource.hasMember || [] : [], issuer, "Observation")];
export function serviceRequestReferences(resource, issuer) {
  const type = resource?.resourceType;
  const refs = type === "DocumentReference" ? resource.context?.related || [] :
    ["DiagnosticReport", "Observation", "Encounter"].includes(type) ? resource.basedOn || [] : [];
  return typedReferences(refs, issuer, "ServiceRequest");
}
// A note's words are the first plain-text file of it that opened.
function noteText(n) {
  const plain = n.attachments?.find((a) => a.available && a.contentType?.startsWith("text/plain"));
  if (plain) n.text = Buffer.from(plain.data, "base64").toString("utf8");
}
// The files a note or report carries, in the order they are read: its own, then a report's study images. Each is keyed by
// where it came from (its link, as an address on the source, or else the hash the source gave of it) and its kind, since
// one link can serve a note as a web page and as a document. A file kept from last time is matched to the same file,
// wherever the hospital lists it now.
function filesOf(r, issuer) {
  const report = r?.resourceType === "DiagnosticReport";
  const images = report ? typedReferences((r.media || []).map((entry) => entry.link), issuer, "Media") : [];
  const place = (a) => a.reference || (typeof a.url === "string" && a.url ? localRef(URL.parse(a.url, issuer + "/"), issuer) || a.url : "")
    || (typeof a.hash === "string" && a.hash ? "sha1:" + a.hash : "");
  return [...(report ? r.presentedForm || [] : (r?.content || []).map((c) => c?.attachment)), ...images].filter(Boolean)
    .map((a) => ({ a, report, key: place(a) && place(a) + " " + (a.contentType || "") }));
}
// A file the source sends on to another site is not followed there.
const external = (error) => { throw redirected(error) ? Error("External attachment was not retrieved") : error; };
// A gap, in the words the patient reads (shared/words.js).
const gapWords = (reason) => refusal(searched(0, [reason]));
// Why something was not read, said once: a source that stopped answering because it was busy says so with the status
// it was busy with, when there is one.
function lose(reasons, reason) {
  const said = [...reasons.values()].some((each) => reason.code === "busy" ? each.code === "http" && busyStatus(each.status) : JSON.stringify(each) === JSON.stringify(reason));
  if (!said) reasons.set(JSON.stringify(reason), reason);
}
// `lost` collects why files did not arrive when trying again could bring them: the search they came with is incomplete.
async function readAttachments(r, issuer, headers, budget, pid, run, lost) {
  const attachments = [];
  for (let { a, report } of filesOf(r, issuer)) {
    const item = {
      title: a.title || a.display || (a.reference ? "Study image" : report ? "Report" : "Clinical document"),
      contentType: a.contentType || "application/octet-stream",
    };
    try {
      let bytes;
      // The source stopped answering. A file that has to be read is not asked for.
      if (overtime(run) && (a.reference || (!a.data && a.url))) {
        run.cut = true;
        throw Object.assign(Error(gapWords({ code: run.down })), { coverage: run.down });
      }
      if (a.reference) {
        const media = await request(issuer + "/" + a.reference, { headers, run }).catch(external);
        // Epic's study images carry no patient. They are reached only through this patient's own report.
        if (media.resourceType !== "Media" || (media.subject && !belongsTo(media, issuer, pid)) || !media.content) {
          throw Error("Study image unavailable");
        }
        a = media.content;
        item.title = a.title || item.title;
        item.contentType = a.contentType || item.contentType;
      }
      if (a.data) bytes = Buffer.from(a.data, "base64");
      else if (!a.url) {
        // Neither the file nor a link came. The source may say why with a standard "data absent" code.
        const absent = [...a._data?.extension || [], ...a.extension || []]
          .find((x) => x.url === "http://hl7.org/fhir/StructureDefinition/data-absent-reason")?.valueCode;
        item.absent = true;
        throw Error("The source sent no file" + (absent ? ". Its stated reason: " + absent : " and no link to one"));
      } else {
        const u = URL.parse(a.url, issuer + "/");
        if (!u || !localRef(u, issuer).startsWith("Binary/")) {
          throw Error("External attachment was not retrieved");
        }
        // The file is read whole inside the try, so one that stalls partway is asked again (see request).
        const read = (accept) => async () => {
          const res = await fetch(secure(u), { headers: { ...headers, Accept: accept }, redirect: "error", signal: AbortSignal.timeout(20000) });
          if (!res.ok) return res;
          const chunks = [];
          let size = 0;
          for await (const chunk of res.body) {
            size += chunk.length;
            if (size > 10 * 1024 * 1024 || size > budget.remaining) {
              throw Error("Attachment size limit reached");
            }
            chunks.push(chunk);
          }
          res.bytes = Buffer.concat(chunks);
          return res;
        };
        let res = await patiently(read(item.contentType), run).catch(external);
        // Some files are served only inside a FHIR Binary, not as raw bytes.
        if ([400, 406, 415].includes(res.status)) res = await patiently(read("application/fhir+json"), run).catch(external);
        if (!res.ok) {
          const said = await statedReason(res);
          throw Object.assign(Error(["Attachment returned HTTP " + res.status, said].filter(Boolean).join(": ")), { status: res.status, reason: said });
        }
        bytes = res.bytes;
        if (res.headers.get("content-type")?.includes("json")) {
          const binary = JSON.parse(bytes.toString("utf8"));
          if (binary.resourceType !== "Binary" || !binary.data) throw Error("Binary content unavailable");
          item.contentType = binary.contentType;
          bytes = Buffer.from(binary.data, "base64");
        }
      }
      if (bytes.length > 10 * 1024 * 1024 || bytes.length > budget.remaining) {
        throw Error("Attachment size limit reached");
      }
      budget.remaining -= bytes.length;
      item.data = bytes.toString("base64");
      item.available = true;
    } catch (e) {
      // The sign-in ended. That is no fault of this file: the import stops, as it does when a search is turned away.
      if (e.status === 401) throw e;
      // A file the source could not send does not stop the run: only searches and lookups count toward that.
      const reason = reasonFor(e);
      if (stalled(e) || e.coverage) lose(lost, reason);
      item.available = false;
      // A status ("Attachment returned HTTP 403: …") and the app's own sentences are worded where they are shown. What the
      // network or a parser said ("fetch failed") never reaches the patient.
      item.reason = e.status || e.coverage || e.constructor === Error ? e.message : gapWords(reason);
    }
    attachments.push(item);
  }
  return attachments;
}
export async function receive(query, session) {
  const s = consume(states, query.get("state"), session);
  if (query.has("error") || !query.get("code")) throw Error("Patient authorization was not granted.");
  const grant = await request(s.token, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: query.get("code"),
      client_id: s.client,
      redirect_uri: s.redirect,
      code_verifier: s.verifier,
    }),
  });
  const pid = grant.patient;
  let chartPractice;
  if (!resourceId.test(pid || "") || !grant.access_token) {
    throw Error("No patient context was granted.");
  }
  // What the source allowed. It tells an API that is off apart from a record the source holds back.
  const granted = typeof grant.scope === "string" ? [...new Set(grant.scope.split(/\s+/)
    .map((scope) => /^patient\/([A-Za-z]+)\.(read|[cu]?rs?)\b/i.exec(scope)?.[1]).filter(Boolean))] : undefined;
  if (s.key === "athena") {
    const parts = String(grant.id_token || "").split(".");
    if (parts.length !== 3) throw Error("Missing identity token.");
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString());
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    const keys = await request(s.jwks);
    const jwk = keys.keys?.find((k) =>
      k.kid === header.kid && k.kty === "RSA" && (!k.use || k.use === "sig")
    );
    if (
      header.alg !== "RS256" || !jwk ||
      !verify(
        "RSA-SHA256",
        Buffer.from(parts[0] + "." + parts[1]),
        createPublicKey({ key: jwk, format: "jwk" }),
        Buffer.from(parts[2], "base64url"),
      )
    ) throw Error("Invalid identity token signature.");
    if (
      claims.iss !== s.oidIssuer || claims.nonce !== s.oidNonce || ![claims.aud].flat().includes(s.client) ||
      !(claims.exp > Date.now() / 1000) || (claims.azp && claims.azp !== s.client)
    ) throw Error("Invalid identity token context.");
    // athenahealth puts the practice number in each patient ID, and in a practice's own address. They must agree.
    chartPractice = /^a-(\d+)\.E-/.exec(pid)?.[1];
    if ((s.shared || !s.sandbox) && (!chartPractice || (grant.ah_practice && grant.ah_practice !== "a-1.Practice-" + chartPractice))) {
      throw Error("athenahealth did not say which practice this chart belongs to.");
    }
    const practice = s.practice || /\/(\d+)\/brand\//.exec(s.issuer)?.[1];
    if (!s.sandbox && !s.shared && practice !== chartPractice) {
      throw Error("Select the " + s.name + " patient chart in athenahealth.");
    }
  }
  const headers = { Authorization: "Bearer " + grant.access_token, Accept: "application/fhir+json" };
  const patient = await request(s.issuer + "/Patient/" + pid, { headers }).catch((error) => {
    throw error.status === 401 ? Error(importFailure.signedOut) : error;
  });
  if (patient.id !== pid || patient.resourceType !== "Patient") throw Error("Patient context mismatch.");
  const name = patient.name?.[0],
    display = name?.text || [...(name?.given || []), name?.family].filter(Boolean).join(" ") || pid;
  // A chart chosen at the shared server is filed under its practice. Test mode keeps the vendor's test system.
  const home = s.shared && !s.sandbox ? athenaHome(chartPractice, patient, grant) : null;
  const sourceKey = home ? prefixFor("athena", home.issuer, home.practice) : s.shared ? "athena" : s.sourceKey;
  const filedIssuer = home?.issuer || s.issuer, filedPractice = home ? home.practice : s.practice;
  const prefix = prefixFor(s.key, filedIssuer, filedPractice);
  const records = new Map(), coverage = {}, refusals = {}, notices = {}, links = [], budget = { remaining: 50 * 1024 * 1024 };
  const categories = s.key === "epic" ? searchesFor(s.sandbox) : {};
  const searchTypes = [...Object.keys(rtypes).filter((type) => type !== "ServiceRequest" || s.serviceRequests), ...s.charts];
  if (!s.serviceRequests) coverage.ServiceRequest = searched(0, [{ code: "not-configured" }]);
  const searches = searchTypes.flatMap((type) =>
    (categories[type] || [""]).map((category) => ({ type, category }))
  );
  // A 401 means the sign-in ended. Every read after it would fail the same way, so nothing more is asked. The searches
  // never asked are listed, so the last answer to each stands.
  let ended = false;
  const unasked = [];
  // A source that does not answer is not asked search after search: each read waits up to 25 seconds and is asked three
  // times, so 40 searches would keep the patient waiting most of an hour. Three reads in a row that could not reach it, or
  // that it was too busy to answer after waiting, mean it is down or swamped, not slow at one search, so the rest is not
  // asked. Files spend the run's patience, but do not count toward stopping it: a healthy source with a few bad files still
  // answers every search. One slow search between answers does not stop the run, until the run's patience is spent
  // (see retry): then the next read it does not answer stops it. Nor does a run go on past its total time. What was not
  // asked says why: `down` is that reason's code. `cut` says something was left unasked because of it.
  const run = { left: retry.patience, missed: 0, down: "", cut: false, began: Date.now(), last: "" };
  run.reached = (kind) => {
    run.missed = kind ? run.missed + 1 : 0;
    run.last = kind || run.last;
    if (kind && (run.missed >= unanswered || run.left <= 0)) run.down ||= kind;
  };
  for (const { type: t, category } of searches) {
    const label = category ? t + " · " + category : t;
    if (ended) {
      unasked.push(label);
      continue;
    }
    if (overtime(run)) {
      run.cut = true;
      coverage[label] = searched(0, [{ code: run.down }]);
      continue;
    }
    let url = s.issuer + "/" + t + "?patient=" + encodeURIComponent(pid) +
        (category.startsWith("type=") ? "&" + category : category ? "&category=" + encodeURIComponent(category) : "") +
        (required[s.key]?.[t] ? "&" + required[s.key][t] : ""),
      count = 0, skipped = 0;
    const seen = new Set(), lost = new Map();
    const reasons = () => [...lost.values(), ...skipped ? [{ code: "no-patient", count: skipped }] : []];
    try {
      while (url) {
        if (seen.has(url)) throw pagingLoop();
        if (seen.size >= 100) throw pagingLimit();
        if (!localRef(secure(url), s.issuer)) {
          throw Error("Untrusted paging link");
        }
        seen.add(url);
        const bundle = await request(url, { headers, run });
        run.reached("");
        if (bundle.resourceType !== "Bundle") throw Error("Expected a search bundle");
        for (const entry of bundle.entry || []) {
          const r = entry.resource;
          // A search can succeed and still say it left something out.
          const notice = outcomeText(r, 4000);
          if (notice) notices[label] = [...new Set([...notices[label] || [], notice])];
          if (!r || r.resourceType !== t) continue;
          const n = belongsTo(r, s.issuer, pid) && normalize(r, sourceKey, prefix);
          if (!n) {
            skipped++;
            continue;
          }
          // Epic can return one report or document under several categories. Download its files once.
          if (t === "DocumentReference" || (t === "DiagnosticReport" && (r.presentedForm?.length || r.media?.length))) {
            n.attachments = records.get(n.id)?.attachments || await readAttachments(r, s.issuer, headers, budget, pid, run, lost);
          }
          if (t === "DocumentReference") noteText(n);
          n.searches = [...new Set([...records.get(n.id)?.searches || [], label])];
          records.set(n.id, n);
          count++;
        }
        const href = bundle.link?.find((l) => l.relation === "next")?.url;
        url = href ? new URL(href, url).href : null;
        // The source stopped answering while this page's files were read. The pages after it are not asked.
        if (url && overtime(run)) {
          run.cut = true;
          throw Object.assign(Error("Stopped asking"), { coverage: run.down });
        }
      }
      coverage[label] = searched(count, reasons());
    } catch (e) {
      const reason = reasonFor(e);
      ended = reason.code === "signed-out";
      if (!e.coverage) run.reached(stalled(e));
      lose(lost, reason);
      coverage[label] = searched(count, reasons());
      if (e.reason && !ended) refusals[label] = e.reason;
    }
  }
  const stillMissing = (readRefs) => new Set([...records.values()]
    .flatMap((n) => readRefs(n.raw, s.issuer).map(({ reference }) => reference))
    .filter((reference) => !records.has(prefix + "/" + reference)));
  const lookups = [
    { type: "Encounter", label: "Referenced visits", readRefs: encounterReferences, limit: 50, tried: new Map() },
    { type: "Observation", label: "Referenced results", readRefs: findingReferences, limit: 200, tried: new Map() },
  ];
  if (s.serviceRequests) lookups.push({
    type: "ServiceRequest", label: "Referenced orders and referrals", readRefs: serviceRequestReferences, limit: 50, tried: new Map(),
  });
  async function recover(lookup) {
    const references = [...stillMissing(lookup.readRefs)].filter((reference) => !lookup.tried.has(reference))
      .slice(0, Math.min(10, lookup.limit - lookup.tried.size));
    if (!references.length) return false;
    // Each read counts toward stopping as it is answered, in the order the source answered them.
    const outcomes = await Promise.allSettled(references.map(async (reference) => {
      const r = await request(s.issuer + "/" + reference, { headers, run }).catch((error) => {
        run.reached(stalled(error));
        throw error;
      });
      run.reached("");
      if (r.resourceType !== lookup.type || lookup.type + "/" + r.id !== reference ||
          !belongsTo(r, s.issuer, pid)) {
        throw Error("Referenced resource context mismatch");
      }
      const n = normalize(r, sourceKey, prefix);
      n.searches = [lookup.label];
      records.set(n.id, n);
    }));
    outcomes.forEach((outcome, index) => {
      const reason = outcome.status === "rejected" ? reasonFor(outcome.reason) : null;
      if (reason?.code === "signed-out") ended = true;
      lookup.tried.set(references[index], reason);
      if (outcome.reason?.reason && reason?.code !== "signed-out") refusals[prefix + "/" + references[index]] = outcome.reason.reason;
    });
    return true;
  }
  // An order may point to an encounter, and a follow-up encounter may point back to an order.
  while (!ended && !overtime(run) && (await Promise.all(lookups.map(recover))).some(Boolean)) { /* Ten reads at a time, up to each type's limit. */ }
  for (const lookup of lookups) {
    const missing = stillMissing(lookup.readRefs);
    if (!lookup.tried.size) {
      if (ended && missing.size) unasked.push(lookup.label);
      else if (run.down && missing.size) {
        run.cut = true;
        coverage[lookup.label] = searched(0, [{ code: run.down }], missing.size);
      }
      continue;
    }
    const failed = [...lookup.tried.values()].filter(Boolean);
    const reasons = [...new Map(failed.map((reason) => [JSON.stringify(reason), reason])).values()];
    const remaining = [...missing].filter((reference) => !lookup.tried.has(reference)).length;
    // What stopped the rest from being asked.
    const cut = ended ? "signed-out" : run.down || "limit";
    if (remaining && run.down) run.cut = true;
    if (remaining && !reasons.some((reason) => reason.code === cut)) reasons.push({ code: cut });
    coverage[lookup.label] = searched(lookup.tried.size - failed.length, reasons, lookup.tried.size + remaining);
  }
  for (const n of records.values()) {
    for (const { reference } of encounterReferences(n.raw, s.issuer)) {
      links.push(edge(n.id, prefix + "/" + reference, "recorded at", n.id));
    }
  }
  const key = remember(previews, {
    session,
    source: sourceKey,
    platform: s.key,
    issuer: filedIssuer,
    // Where the files were read from, which names them (see filesOf).
    readFrom: s.issuer,
    practice: filedPractice,
    create: home,
    sandbox: s.sandbox,
    pid,
    display,
    dob: patient.birthDate,
    reach: reachOf(patient),
    coverage,
    refusals,
    notices,
    granted,
    ended,
    // The source stopped answering before everything was asked.
    down: run.cut,
    unasked,
    records: [...records.values()],
    links,
  });
  return key;
}
// The address, phone and email on the patient's chart, for the letters they send. Old and work entries are left out.
export function reachOf({ address = [], telecom = [] }) {
  const current = (list, test) => list.filter((item) => item && test(item) && item.use !== "old" && !item.period?.end).sort((a, b) => (b.use === "home") - (a.use === "home"))[0];
  const home = current(address, (item) => item.use !== "work" && (item.text || item.city));
  const city = home && [home.city, [home.state, home.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const value = (system) => current(telecom, (item) => item.system === system && item.use !== "work" && item.value)?.value || "";
  return { address: home ? (home.line?.length ? [...home.line, city].filter(Boolean).join("\n") : home.text || city) : "", phone: value("phone"), email: value("email") };
}
// Where a chart from the shared server belongs: its practice's entry in the list, or a new health system.
function athenaHome(practice, patient, grant) {
  const refs = [grant.ah_brand, grant.ah_chart_sharing_group, ...(patient.extension || []).map((e) => e.valueReference?.reference)];
  const ids = (kind) => [...new Set(refs.map((ref) => new RegExp("^(?:Organization/)?a-" + practice + "\\." + kind + "-(\\d+)$")
    .exec(typeof ref === "string" ? ref : "")?.[1]).filter((id) => id && id !== "0"))];
  const brands = ids("Brand"), groups = ids("CSG");
  const listed = athenaPractice({ practice, brands, groups });
  if (listed) return listed;
  const name = patient.managingOrganization?.display || "athenahealth practice " + practice;
  const site = brands.length === 1 && groups.length === 1 &&
    "https://api.platform.athenahealth.com/" + practice + "/brand/" + brands[0] + "/csg/" + groups[0] + "/fhir/r4";
  return { name, vendor: "athenahealth", platform: "athena", ...(site ? { issuer: site } : { issuer: athenaShared.production, practice }) };
}
export function preview(key, session) {
  const s = previews.get(key);
  if (!s || s.until < Date.now() || s.session !== session) throw Error("Import preview expired.");
  return { name: s.display, dob: s.dob, source: s.source, count: s.records.length, coverage: s.coverage };
}
export function confirm(key, session, db) {
  const s = consume(previews, key, session);
  if (db.demo) throw Error("Live records require a separate personal workspace.");
  // A practice reached through athenahealth's shared server may already be in the list, or may be new.
  const same = (source) => source.platform === "athena" && source.issuer === s.issuer && source.practice === s.practice;
  const id = s.create ? Object.keys(db.sources).find((k) => same(db.sources[k])) || s.source : s.source;
  const src = db.sources[id] || (s.create && { ...s.create, mode: "Unconnected", lastSync: null });
  if (!src) throw Error("This health system was removed. Add it again to connect.");
  if (src.patientId && (src.patientId !== s.pid || src.issuer !== s.issuer)) {
    throw Error("This source is already bound to another patient or issuer.");
  }
  // Each vendor's test patient is a different made-up person, so test mode skips this. Production always checks.
  if (!s.sandbox && db.birthDate && s.dob && db.birthDate !== s.dob) {
    throw Error(
      "The returned birth date differs from the patient in this workspace. Review the portal account.",
    );
  }
  // A run in which no search came back whole refreshed nothing. What did arrive is kept, but the date stays as it was.
  const answered = Object.values(s.coverage).some((result) => !incomplete(result));
  if (!s.records.length && !answered) throw Error(s.ended ? importFailure.signedOut : importFailure.nothing);
  db.sources[id] = src;
  const nodes = new Map(db.nodes.map((n) => [n.id, n])), added = s.records.filter((n) => !nodes.has(n.id)).length;
  for (const n of s.records) {
    const earlier = nodes.get(n.id);
    // The record is kept as it arrived this time. What the app or the patient added to it since (a scan's words, the health
    // system it was filed under) is not the hospital's to take away, so it stays.
    const arrived = new Set([...Object.keys(n), ...importedFields]);
    for (const [field, value] of Object.entries(earlier || {})) if (!arrived.has(field)) n[field] = value;
    n.source = earlier?.source && Object.hasOwn(db.sources, earlier.source) ? earlier.source : id;
    // Searches the sign-in ended before still found it last time.
    n.searches = [...new Set([...n.searches || [], ...(earlier?.searches || []).filter((label) => s.unasked.includes(label))])];
    // A file that opened last time stays, even when this import could not open it. It is the same file when it came from
    // the same place (its link, or the hash the source gave of it), wherever the hospital lists it now.
    const kept = openedBefore(earlier, s.readFrom), now = filesOf(n.raw, s.readFrom), used = new Set();
    // A file whose link changed is matched the old way, by its title and kind, but only when one earlier file had that
    // title, so it can never be the wrong one.
    const titled = (a) => {
      const same = (earlier?.attachments || []).filter((b) => b.title === a.title);
      return same.length === 1 && same[0].available && same[0].contentType === a.contentType && !used.has(same[0]) ? same[0] : null;
    };
    n.attachments = n.attachments?.map((a, i) => {
      if (a.available) return a;
      const keyed = now.length === n.attachments.length && kept.get(now[i].key)?.shift();
      const found = (keyed && !used.has(keyed) ? keyed : null) || titled(a);
      if (found) used.add(found);
      return found || a;
    });
    if (!n.attachments) delete n.attachments;
    // So do the words read from it.
    if (n.raw?.resourceType === "DocumentReference") noteText(n);
    nodes.set(n.id, n);
  }
  db.nodes = [...nodes.values()];
  const links = new Map(db.edges.map((e) => [e.id, e]));
  s.links.filter((e) => nodes.has(e.from) && nodes.has(e.to)).forEach((e) => links.set(e.id, e));
  db.edges = [...links.values()];
  // A search the sign-in ended before was not asked, so its last answer still stands.
  const stands = (saved = {}) => Object.fromEntries(s.unasked.filter((label) => Object.hasOwn(saved, label)).map((label) => [label, saved[label]]));
  Object.assign(src, {
    name: s.sandbox ? sandboxSourceNames[s.source] : src.name,
    issuer: s.issuer,
    sandbox: s.sandbox,
    mode: "Patient-authorized",
    patientId: s.pid,
    coverage: { ...stands(src.coverage), ...s.coverage },
    refusals: { ...stands(src.refusals), ...s.refusals },
    notices: { ...stands(src.notices), ...s.notices },
    granted: s.granted,
    // "Last refreshed" is the last time every search was asked and at least one came back whole. A run that stopped early,
    // because the sign-in ended or the source stopped answering, did not ask them all. A search that failed shows
    // as incomplete with its reason, under that date.
    lastSync: answered && !s.ended && !s.down ? new Date().toISOString() : src.lastSync ?? null,
  });
  if (db.patient === "My workspace") db.patient = s.display;
  if (s.dob && !db.birthDate) db.birthDate = s.dob;
  // A test patient's address never goes on a real letter.
  if (!s.sandbox && s.reach) db.portalReach = { ...db.portalReach, ...Object.fromEntries(Object.entries(s.reach).filter(([, value]) => value)) };
  // What the import summary shows.
  return { source: id, platform: s.platform, count: s.records.length, added, incomplete: someIncomplete(s.coverage) };
}
// The files of a saved record that opened, by where each came from. A saved file is the one its own record lists at its
// place. A record whose files do not line up with what it lists (one saved by an older import) gives none.
// Two files from one place are matched in the order the record listed them.
function openedBefore(earlier, issuer) {
  const listed = filesOf(earlier?.raw, issuer), saved = earlier?.attachments || [], kept = new Map();
  if (listed.length !== saved.length) return kept;
  listed.forEach(({ key }, i) => {
    if (key && saved[i]?.available) kept.set(key, [...kept.get(key) || [], saved[i]]);
  });
  return kept;
}
// What an import writes on a record besides what normalize() gives it. Any other field on a saved record came from the app.
const importedFields = ["resolved", "resolvedOn", "attachments", "searches"];
