import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { edge, normalize, rtypes, sandboxSourceNames, vendors } from "./model.mjs";
const states = new Map(), previews = new Map();
const nonce = () => randomBytes(32).toString("base64url");
export function configuration(key) {
  if (!Object.hasOwn(vendors, key)) throw Error("Unknown EHR source.");
  const prefix = key.toUpperCase();
  const sandbox = process.env.SMART_ENV === "sandbox";
  const bases = {
    athena: "https://api.preview.platform.athenahealth.com/fhir/r4",
    epic: "https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4",
  };
  return {
    issuer: sandbox ? bases[key] : vendors[key].issuer,
    client: process.env[prefix + "_CLIENT_ID"],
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
async function request(url, options = {}) {
  const res = await fetch(secure(url), { ...options, redirect: "error", signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw Object.assign(Error("EHR returned HTTP " + res.status), { status: res.status });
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
export async function begin(key, session, redirect) {
  const { client, issuer, sandbox } = configuration(key);
  if (!client) {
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
  const defaultReads = ["Patient", "Binary", ...Object.keys(rtypes).filter((type) => type !== "ServiceRequest")];
  const scopes = (process.env[key.toUpperCase() + "_SCOPES"] ||
    ["launch/patient", ...defaultReads.map((type) => `patient/${type}.read`)].join(" ")).trim().split(/\s+/);
  const supportedReads = new Set([...defaultReads, "ServiceRequest"]);
  const patientRead = (scope) => /^patient\/([A-Za-z]+)\.(read|r|rs)$/.exec(scope)?.[1];
  if (key === "athena" && !scopes.includes("openid")) scopes.push("openid");
  if (scopes.some((scope) => scope !== "launch/patient" && !(key === "athena" && scope === "openid") &&
    !supportedReads.has(patientRead(scope)))) throw Error("Only patient read scopes are supported.");
  const serviceRequests = scopes.some((scope) => patientRead(scope) === "ServiceRequest");
  const state = remember(states, {
    key, session, redirect, client, issuer, token, verifier, oidNonce, sandbox, serviceRequests,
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
  const bases = issuer === vendors.athena.issuer
    ? [issuer, "https://api.platform.athenahealth.com/fhir/r4"]
    : [issuer];
  const base = bases.find((b) => url.href.startsWith(b + "/"));
  return base ? url.href.slice(base.length + 1) : "";
}
export function resourceReference(reference, issuer, type) {
  const ref = localRef(reference, issuer).replace(/\/_history\/[A-Za-z0-9.-]{1,64}$/, "");
  const [resourceType, id, extra] = ref.split("/");
  return resourceType === type && extra === undefined && /^[A-Za-z0-9.-]{1,64}$/.test(id || "") ? ref : "";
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
  return typedReferences([...refs, resource?.encounter], issuer, "Encounter");
}
export function serviceRequestReferences(resource, issuer) {
  const type = resource?.resourceType;
  const refs = type === "DocumentReference" ? resource.context?.related || [] :
    ["DiagnosticReport", "Observation", "Encounter"].includes(type) ? resource.basedOn || [] : [];
  return typedReferences(refs, issuer, "ServiceRequest");
}
async function readAttachments(r, issuer, headers, budget) {
  const attachments = [];
  const report = r.resourceType === "DiagnosticReport";
  for (const a of report ? r.presentedForm || [] : (r.content || []).map((c) => c.attachment)) {
    if (!a) continue;
    const item = {
      title: a.title || (report ? "Report" : "Clinical document"),
      contentType: a.contentType || "application/octet-stream",
    };
    try {
      let bytes;
      if (a.data) bytes = Buffer.from(a.data, "base64");
      else {
        const u = new URL(a.url, issuer + "/");
        if (!localRef(u, issuer).startsWith("Binary/")) {
          throw Error("External attachment was not retrieved");
        }
        const res = await fetch(secure(u), {
          headers: { ...headers, Accept: item.contentType },
          redirect: "error",
          signal: AbortSignal.timeout(20000),
        });
        if (!res.ok) throw Error("Attachment returned HTTP " + res.status);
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
  if (!/^[A-Za-z0-9.-]{1,64}$/.test(pid || "") || !grant.access_token) {
    throw Error("No patient context was granted.");
  }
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
    if (!s.sandbox && !/^a-1366\.E-[a-zA-Z0-9.-]+$/.test(pid)) {
      throw Error("Select the Campbell Clinic patient chart in athenahealth.");
    }
  }
  const headers = { Authorization: "Bearer " + grant.access_token, Accept: "application/fhir+json" };
  const patient = await request(s.issuer + "/Patient/" + pid, { headers });
  if (patient.id !== pid || patient.resourceType !== "Patient") throw Error("Patient context mismatch.");
  const name = patient.name?.[0],
    display = name?.text || [...(name?.given || []), name?.family].filter(Boolean).join(" ") || pid;
  const prefix = s.key + "-" + createHash("sha256").update(s.issuer).digest("hex").slice(0, 14);
  const records = new Map(), coverage = {}, links = [], budget = { remaining: 50 * 1024 * 1024 };
  const categories = s.key === "epic"
    ? {
      Observation: ["vital-signs", "laboratory"],
      Condition: ["problem-list-item", "encounter-diagnosis", "medical-history", "reason-for-visit"],
      DocumentReference: ["clinical-note"],
      DiagnosticReport: ["LAB", "RAD"],
    }
    : {};
  const searchTypes = Object.keys(rtypes).filter((type) => type !== "ServiceRequest" || s.serviceRequests);
  if (!s.serviceRequests) coverage.ServiceRequest = "0 retrieved · incomplete (order and referral access not configured)";
  const searches = searchTypes.flatMap((type) =>
    (categories[type] || [""]).map((category) => ({ type, category }))
  );
  for (const { type: t, category } of searches) {
    const label = category ? t + " · " + category : t;
    let url = s.issuer + "/" + t + "?patient=" + encodeURIComponent(pid) +
        (category ? "&category=" + encodeURIComponent(category) : ""),
      count = 0;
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
          if (!r || r.resourceType !== t) continue;
          if (resourceReference(r.subject?.reference, s.issuer, "Patient") !== "Patient/" + pid) continue;
          const n = normalize(r, s.key, prefix);
          if (!n) continue;
          // Epic can return one report under several categories. Download its files once.
          if (t === "DiagnosticReport" && r.presentedForm?.length) {
            n.attachments = records.get(n.id)?.attachments || await readAttachments(r, s.issuer, headers, budget);
          }
          if (t === "DocumentReference") {
            n.attachments = await readAttachments(r, s.issuer, headers, budget);
            const plain = n.attachments.find((a) => a.available && a.contentType.startsWith("text/plain"));
            if (plain) n.text = Buffer.from(plain.data, "base64").toString("utf8");
          }
          records.set(n.id, n);
          count++;
        }
        const href = bundle.link?.find((l) => l.relation === "next")?.url;
        url = href ? new URL(href, url).href : null;
      }
      coverage[label] = count + " retrieved";
    } catch (e) {
      coverage[label] = count + " retrieved · incomplete (" + (e.status || "read error") + ")";
    }
  }
  const stillMissing = (readRefs) => new Set([...records.values()]
    .flatMap((n) => readRefs(n.raw, s.issuer).map(({ reference }) => reference))
    .filter((reference) => !records.has(prefix + "/" + reference)));
  const lookups = [
    { type: "Encounter", label: "Referenced visits", readRefs: encounterReferences, tried: new Map() },
  ];
  if (s.serviceRequests) lookups.push({
    type: "ServiceRequest", label: "Referenced orders and referrals", readRefs: serviceRequestReferences, tried: new Map(),
  });
  async function recover(lookup) {
    const references = [...stillMissing(lookup.readRefs)].filter((reference) => !lookup.tried.has(reference))
      .slice(0, 10 - lookup.tried.size);
    if (!references.length) return false;
    const outcomes = await Promise.allSettled(references.map(async (reference) => {
      const r = await request(s.issuer + "/" + reference, { headers });
      if (r.resourceType !== lookup.type || lookup.type + "/" + r.id !== reference ||
          resourceReference(r.subject?.reference, s.issuer, "Patient") !== "Patient/" + pid) {
        throw Error("Referenced resource context mismatch");
      }
      const n = normalize(r, s.key, prefix);
      records.set(n.id, n);
    }));
    outcomes.forEach((outcome, index) => lookup.tried.set(references[index],
      outcome.status === "rejected" ? outcome.reason.status || "read error" : null));
    return true;
  }
  // An order may point to an encounter, and a follow-up encounter may point back to an order.
  while ((await Promise.all(lookups.map(recover))).some(Boolean)) { /* Each type is capped at 10 reads. */ }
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
    source: s.key,
    issuer: s.issuer,
    sandbox: s.sandbox,
    pid,
    display,
    dob: patient.birthDate,
    coverage,
    records: [...records.values()],
    links,
  });
  return key;
}
export function preview(key, session) {
  const s = previews.get(key);
  if (!s || s.until < Date.now() || s.session !== session) throw Error("Import preview expired.");
  return { name: s.display, dob: s.dob, source: s.source, count: s.records.length, coverage: s.coverage };
}
export function confirm(key, session, db) {
  const s = consume(previews, key, session), src = db.sources[s.source];
  if (db.demo) throw Error("Live records require a separate personal workspace.");
  if (src.patientId && (src.patientId !== s.pid || src.issuer !== s.issuer)) {
    throw Error("This source is already bound to another patient or issuer.");
  }
  if (db.birthDate && s.dob && db.birthDate !== s.dob) {
    throw Error(
      "The returned birth date differs from the patient in this workspace. Review the portal account.",
    );
  }
  if (!s.records.length && Object.values(s.coverage).every((x) => x.includes("incomplete"))) {
    throw Error("No resource searches completed.");
  }
  const nodes = new Map(db.nodes.map((n) => [n.id, n]));
  s.records.forEach((n) => nodes.set(n.id, n));
  db.nodes = [...nodes.values()];
  const links = new Map(db.edges.map((e) => [e.id, e]));
  s.links.filter((e) => nodes.has(e.from) && nodes.has(e.to)).forEach((e) => links.set(e.id, e));
  db.edges = [...links.values()];
  Object.assign(src, {
    name: s.sandbox ? sandboxSourceNames[s.source] : vendors[s.source].name,
    issuer: s.issuer,
    sandbox: s.sandbox,
    mode: "Patient-authorized",
    patientId: s.pid,
    coverage: s.coverage,
    lastSync: new Date().toISOString(),
  });
  if (db.patient === "My workspace") db.patient = s.display;
  if (s.dob && !db.birthDate) db.birthDate = s.dob;
}
