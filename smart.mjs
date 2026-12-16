import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { athenaPractice, connectionId } from "./directory.mjs";
import { chartTypes, edge, normalize, rtypes, sandboxSourceNames, vendors } from "./model.mjs";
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
// A busy server says so with 429, a 5xx, or a 400 it calls transient. Wait and ask again, twice at most.
async function patiently(read) {
  for (const wait of [1000, 3000, 0]) {
    const res = await read();
    if (res.ok || !wait) return res;
    const busy = [429, 500, 502, 503, 504].includes(res.status) || (res.status === 400 && /transient/i.test(await statedReason(res.clone())));
    if (!busy) return res;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}
async function request(url, options = {}) {
  const send = () => fetch(secure(url), { ...options, redirect: "error", signal: AbortSignal.timeout(25000) });
  const res = options.method === "POST" ? await send() : await patiently(send);
  if (!res.ok) throw Object.assign(Error("EHR returned HTTP " + res.status), { status: res.status, reason: await statedReason(res) });
  return res.json();
}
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
function typedReferences(refs, issuer, type) {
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
async function readAttachments(r, issuer, headers, budget, pid) {
  const attachments = [];
  const report = r.resourceType === "DiagnosticReport";
  const images = report ? typedReferences((r.media || []).map((entry) => entry.link), issuer, "Media") : [];
  for (let a of [...(report ? r.presentedForm || [] : (r.content || []).map((c) => c.attachment)), ...images]) {
    if (!a) continue;
    const item = {
      title: a.title || a.display || (a.reference ? "Study image" : report ? "Report" : "Clinical document"),
      contentType: a.contentType || "application/octet-stream",
    };
    try {
      let bytes;
      if (a.reference) {
        const media = await request(issuer + "/" + a.reference, { headers });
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
        const u = new URL(a.url, issuer + "/");
        if (!localRef(u, issuer).startsWith("Binary/")) {
          throw Error("External attachment was not retrieved");
        }
        const read = (accept) => fetch(secure(u), {
          headers: { ...headers, Accept: accept }, redirect: "error", signal: AbortSignal.timeout(20000),
        });
        let res = await patiently(() => read(item.contentType));
        // Some files are served only inside a FHIR Binary, not as raw bytes.
        if ([400, 406, 415].includes(res.status)) res = await read("application/fhir+json");
        if (!res.ok) throw Error(["Attachment returned HTTP " + res.status, await statedReason(res)].filter(Boolean).join(": "));
        const chunks = [];
        let size = 0;
        for await (const chunk of res.body) {
          size += chunk.length;
          if (size > 10 * 1024 * 1024 || size > budget.remaining) {
            throw Error("Attachment size limit reached");
          }
          chunks.push(chunk);
        }
        bytes = Buffer.concat(chunks);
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
      item.available = false;
      item.reason = e.message;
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
  const patient = await request(s.issuer + "/Patient/" + pid, { headers });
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
  if (!s.serviceRequests) coverage.ServiceRequest = "0 retrieved · incomplete (order and referral access not configured)";
  const searches = searchTypes.flatMap((type) =>
    (categories[type] || [""]).map((category) => ({ type, category }))
  );
  for (const { type: t, category } of searches) {
    const label = category ? t + " · " + category : t;
    let url = s.issuer + "/" + t + "?patient=" + encodeURIComponent(pid) +
        (category.startsWith("type=") ? "&" + category : category ? "&category=" + encodeURIComponent(category) : "") +
        (required[s.key]?.[t] ? "&" + required[s.key][t] : ""),
      count = 0, skipped = 0;
    const seen = new Set();
    try {
      while (url) {
        if (seen.has(url) || seen.size >= 100) throw Error("Pagination limit reached");
        if (!localRef(secure(url), s.issuer)) {
          throw Error("Untrusted paging link");
        }
        seen.add(url);
        const bundle = await request(url, { headers });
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
          if (t === "DiagnosticReport" && (r.presentedForm?.length || r.media?.length)) {
            n.attachments = records.get(n.id)?.attachments || await readAttachments(r, s.issuer, headers, budget, pid);
          }
          if (t === "DocumentReference") {
            n.attachments = records.get(n.id)?.attachments || await readAttachments(r, s.issuer, headers, budget, pid);
            const plain = n.attachments.find((a) => a.available && a.contentType.startsWith("text/plain"));
            if (plain) n.text = Buffer.from(plain.data, "base64").toString("utf8");
          }
          n.searches = [...new Set([...records.get(n.id)?.searches || [], label])];
          records.set(n.id, n);
          count++;
        }
        const href = bundle.link?.find((l) => l.relation === "next")?.url;
        url = href ? new URL(href, url).href : null;
      }
      coverage[label] = count + " retrieved" + (skipped ? " · incomplete (" + skipped + " not read: no clear patient)" : "");
    } catch (e) {
      coverage[label] = count + " retrieved · incomplete (" + (e.status || "read error") + ")";
      if (e.reason) refusals[label] = e.reason;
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
    const outcomes = await Promise.allSettled(references.map(async (reference) => {
      const r = await request(s.issuer + "/" + reference, { headers });
      if (r.resourceType !== lookup.type || lookup.type + "/" + r.id !== reference ||
          !belongsTo(r, s.issuer, pid)) {
        throw Error("Referenced resource context mismatch");
      }
      const n = normalize(r, sourceKey, prefix);
      n.searches = [lookup.label];
      records.set(n.id, n);
    }));
    outcomes.forEach((outcome, index) => {
      lookup.tried.set(references[index], outcome.status === "rejected" ? outcome.reason.status || "read error" : null);
      if (outcome.reason?.reason) refusals[prefix + "/" + references[index]] = outcome.reason.reason;
    });
    return true;
  }
  // An order may point to an encounter, and a follow-up encounter may point back to an order.
  while ((await Promise.all(lookups.map(recover))).some(Boolean)) { /* Ten reads at a time, up to each type's limit. */ }
  for (const lookup of lookups) {
    if (!lookup.tried.size) continue;
    const missing = stillMissing(lookup.readRefs);
    const failed = [...lookup.tried.values()].filter(Boolean);
    const statuses = [...new Set(failed)];
    const remaining = [...missing].filter((reference) => !lookup.tried.has(reference)).length;
    if (remaining) statuses.push("lookup limit reached");
    const recovered = lookup.tried.size - failed.length;
    coverage[lookup.label] = recovered + " of " + (lookup.tried.size + remaining) + " retrieved" +
      (statuses.length ? " · incomplete (" + statuses.join(", ") + ")" : "");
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
    practice: filedPractice,
    create: home,
    sandbox: s.sandbox,
    pid,
    display,
    dob: patient.birthDate,
    coverage,
    refusals,
    notices,
    granted,
    records: [...records.values()],
    links,
  });
  return key;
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
  if (!s.records.length && Object.values(s.coverage).every((x) => x.includes("incomplete"))) {
    throw Error("No resource searches completed.");
  }
  db.sources[id] = src;
  const nodes = new Map(db.nodes.map((n) => [n.id, n])), added = s.records.filter((n) => !nodes.has(n.id)).length;
  for (const n of s.records) {
    n.source = id;
    // A file that opened last time stays, even when this import could not open it.
    const earlier = nodes.get(n.id)?.attachments || [];
    n.attachments = n.attachments?.map((a, i) => !a.available && earlier[i]?.available && earlier[i].title === a.title ? earlier[i] : a);
    if (!n.attachments) delete n.attachments;
    nodes.set(n.id, n);
  }
  db.nodes = [...nodes.values()];
  const links = new Map(db.edges.map((e) => [e.id, e]));
  s.links.filter((e) => nodes.has(e.from) && nodes.has(e.to)).forEach((e) => links.set(e.id, e));
  db.edges = [...links.values()];
  Object.assign(src, {
    name: s.sandbox ? sandboxSourceNames[s.source] : src.name,
    issuer: s.issuer,
    sandbox: s.sandbox,
    mode: "Patient-authorized",
    patientId: s.pid,
    coverage: s.coverage,
    refusals: s.refusals,
    notices: s.notices,
    granted: s.granted,
    lastSync: new Date().toISOString(),
  });
  if (db.patient === "My workspace") db.patient = s.display;
  if (s.dob && !db.birthDate) db.birthDate = s.dob;
  // What the import summary shows.
  return { source: id, platform: s.platform, count: s.records.length, added, incomplete: Object.values(s.coverage).some((x) => x.includes("incomplete")) };
}
