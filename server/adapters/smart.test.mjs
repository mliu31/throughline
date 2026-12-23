// Signing in to a health system and reading what it sends, against stand-in servers for Epic and athenahealth.

import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { seed, vendors } from "../records/model.mjs";
import { sourceVisits } from "../../shared/history.js";
import * as directory from "./hospitals/directory.mjs";
import * as smart from "./smart.mjs";

// Epic sends IDs longer than the 64 characters FHIR allows.
const longId = "impression".padEnd(88, "x");
for (const provider of ["epic", "athena"]) {
  test(provider + " mocked SMART grant, patient boundary, attachments, idempotent reimport", async (t) => {
    const envKey = provider.toUpperCase() + "_CLIENT_ID", old = process.env[envKey];
    process.env[envKey] = "unit-test";
    const scopeKey = provider.toUpperCase() + "_SCOPES", oldScopes = process.env[scopeKey];
    process.env[scopeKey] = "launch/patient patient/Patient.read patient/ServiceRequest.read";
    // The Epic sandbox registration is the wide one. The test below covers what a real hospital is asked for.
    const oldMode = process.env.SMART_ENV;
    if (provider === "epic") process.env.SMART_ENV = "sandbox";
    const orig = globalThis.fetch;
    t.after(() => {
      globalThis.fetch = orig;
      if (oldMode === undefined) delete process.env.SMART_ENV;
      else process.env.SMART_ENV = oldMode;
      if (old === undefined) {
        delete process.env[envKey];
      } else process.env[envKey] = old;
      if (oldScopes === undefined) delete process.env[scopeKey];
      else process.env[scopeKey] = oldScopes;
    });
    const issuer = smart.configuration(provider).issuer,
      identity = "https://auth.example",
      pid = provider === "athena" ? "a-1366.E-42" : "123";
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    let launch, foreign = false, hits = 0;
    const reads = [];
    globalThis.fetch = async (input, options = {}) => {
      const u = new URL(input), json = (v) => Response.json(v);
      if (u.pathname.endsWith("smart-configuration")) {
        return json({
          authorization_endpoint: identity + "/authorize",
          token_endpoint: identity + "/token",
          issuer: identity,
          jwks_uri: identity + "/keys",
        });
      }
      if (u.pathname === "/keys") {
        return json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "unit", use: "sig" }] });
      }
      if (u.pathname === "/token") {
        assert.equal(
          createHash("sha256").update(options.body.get("code_verifier")).digest("base64url"),
          launch.searchParams.get("code_challenge"),
        );
        const enc = (x) => Buffer.from(JSON.stringify(x)).toString("base64url"),
          jwt = enc({ alg: "RS256", kid: "unit" }) + "." +
            enc({
              iss: identity,
              aud: "unit-test",
              nonce: launch.searchParams.get("nonce"),
              exp: Date.now() / 1000 + 100,
            });
        return json({
          patient: foreign ? "a-999.E-12" : pid,
          access_token: "fixture-bearer",
          scope: "launch/patient patient/Encounter.read patient/Observation.rs",
          id_token: jwt + "." + sign("RSA-SHA256", Buffer.from(jwt), privateKey).toString("base64url"),
        });
      }
      assert.equal(options.method || "GET", "GET");
      assert.equal(options.headers.Authorization, "Bearer fixture-bearer");
      reads.push(u.href);
      if (u.pathname.endsWith("/Patient/" + pid)) {
        return json({ resourceType: "Patient", id: pid, birthDate: "1952-01-28", name: [{ text: "Sample patient" }] });
      }
      if (u.pathname.endsWith("/Binary/doc")) {
        return new Response("Clinical assessment excerpt.", { headers: { "content-type": "text/plain" } });
      }
      if (u.pathname.endsWith("/Binary/narrative")) {
        assert.equal(options.headers.Accept, "text/html");
        return new Response("<p>No acute findings.</p>", { headers: { "content-type": "text/html" } });
      }
      // Served only inside a FHIR Binary.
      if (u.pathname.endsWith("/Binary/wrapped")) {
        return options.headers.Accept === "application/pdf" ? new Response(null, { status: 400 }) : new Response(JSON.stringify({
          resourceType: "Binary", contentType: "application/pdf", data: Buffer.from("%PDF").toString("base64") }), { headers: { "content-type": "application/fhir+json" } });
      }
      if (u.pathname.endsWith("/Binary/denied")) return new Response(null, { status: 403 });
      if (u.pathname.endsWith("/Binary/image")) return new Response("png", { headers: { "content-type": "image/png" } });
      if (u.pathname.endsWith("/Media/key")) {
        return json({ resourceType: "Media", id: "key", content: { contentType: "image/png", url: "Binary/image", title: "Study Image" } });
      }
      if (u.pathname.endsWith("/Media/foreign")) {
        return json({ resourceType: "Media", id: "foreign", subject: { reference: "Patient/other" }, content: { url: "Binary/image" } });
      }
      if (u.pathname.endsWith("/Observation/" + longId)) {
        return json({ resourceType: "Observation", id: longId, subject: { reference: "Patient/" + pid },
          code: { text: "Impression" }, valueString: "Normal study.", hasMember: [{ reference: "Observation/finding", display: "TESTS - WALL MOTION - NORMAL" }] });
      }
      if (u.pathname.endsWith("/Observation/finding")) {
        return json({ resourceType: "Observation", id: "finding", subject: { reference: "Patient/" + pid }, code: { text: "Wall motion" } });
      }
      if (u.pathname.endsWith("/Observation/foreign")) {
        return json({ resourceType: "Observation", id: "foreign", subject: { reference: "Patient/other" }, valueString: "Not mine" });
      }
      if (provider === "epic" && u.pathname.endsWith("/Encounter/referenced")) {
        return json({ resourceType: "Encounter", id: "referenced", subject: { reference: "Patient/" + pid } });
      }
      if (provider === "epic" && u.pathname.endsWith("/Encounter/foreign")) {
        return json({ resourceType: "Encounter", id: "foreign", subject: { reference: "Patient/other" } });
      }
      if (u.pathname.endsWith("/ServiceRequest/referral")) {
        return json({ resourceType: "ServiceRequest", id: "referral", subject: { reference: "Patient/" + pid },
          encounter: { reference: "Encounter/order-visit" }, code: { text: "Physical therapy referral" } });
      }
      if (u.pathname.endsWith("/Encounter/order-visit")) {
        return json({ resourceType: "Encounter", id: "order-visit", subject: { reference: "Patient/" + pid } });
      }
      assert.equal(u.searchParams.get("patient"), pid);
      const t = u.pathname.split("/").pop(), subject = { reference: "Patient/" + pid };
      if (u.searchParams.get("category") === "reason-for-visit") {
        return json({ resourceType: "Bundle", entry: [{ resource: { resourceType: "Condition", id: "reason", subject,
          category: [{ coding: [{ code: "reason-for-visit" }] }], code: { text: "Rash" },
          encounter: { reference: "Encounter/visit" } } }] });
      }
      if (t === "Condition") {
        return new Response(JSON.stringify({ resourceType: "OperationOutcome", issue: [{ diagnostics: "Not shared with patients." }] }), { status: 403 });
      }
      // athenahealth refuses a medication search that does not say which kinds of record.
      if (provider === "athena" && t === "MedicationRequest" && !u.searchParams.get("intent")?.split(",").includes("order")) {
        return new Response(JSON.stringify({ resourceType: "OperationOutcome", issue: [{ diagnostics: "One of the required parameter combinations [[patient,intent],[_id]] was not provided." }] }), { status: 400 });
      }
      const doc = {
        id: "note",
        resourceType: t,
        subject,
        content: [{ attachment: { url: "Binary/doc", contentType: "text/plain" } }],
        context: { encounter: [{ reference: "Encounter/visit" }] },
      };
      if (t === "Observation" && !u.searchParams.has("page")) {
        return json({
          resourceType: "Bundle",
          entry: [],
          link: [{ relation: "next", url: u.href + "&page=2" }],
        });
      }
      if (t === "Observation") hits++;
      const other = { reference: "Patient/other" }, mine = { reference: "Patient/" + pid };
      if (t === "AllergyIntolerance") {
        return json({ resourceType: "Bundle", entry: [mine, other].map((patient, i) => ({ resource: { resourceType: t, id: ["mine", "wrong"][i],
          patient, code: { text: "Penicillin" }, reaction: [{ manifestation: [{ text: "Hives" }] }] } })) });
      }
      if (t === "Appointment") {
        return json({ resourceType: "Bundle", entry: [mine, other].map((actor, i) => ({ resource: { resourceType: t, id: ["mine", "wrong"][i],
          status: "booked", start: "2026-12-20T15:00:00Z", participant: [{ actor }, { actor: { reference: "Practitioner/1", display: "Dr. Lee" } }] } })) });
      }
      const r = t === "DocumentReference"
        ? doc
        : { id: t === "Encounter" ? "visit" : "item", resourceType: t, subject };
      if (t === "MedicationRequest") r.encounter = { reference: "Encounter/visit" };
      if (provider === "epic" && ["DiagnosticReport", "Observation"].includes(t)) r.encounter = { reference: "Encounter/referenced" };
      if (t === "ServiceRequest") {
        r.encounter = { reference: "Encounter/visit" };
        r.code = { text: "Imaging request" };
      }
      if (t === "DocumentReference") {
        if (provider === "epic") r.context.encounter.push({ reference: "Encounter/foreign" });
        r.context.related = [{ reference: `${issuer}/ServiceRequest/referral/_history/3` },
          { reference: "https://other.example/ServiceRequest/referral" }];
      }
      if (t === "DiagnosticReport") {
        r.basedOn = [{ reference: "ServiceRequest/item" }];
        if (provider === "epic") {
          r.result = [{ reference: "Observation/" + longId, display: "Impression" }, { reference: "Observation/foreign" }];
          r.media = [{ link: { reference: "Media/key" } }, { link: { reference: "Media/foreign" } }];
        }
        r.presentedForm = [{ url: "Binary/narrative", contentType: "text/html", title: "Narrative" },
          { url: "Binary/denied", contentType: "application/pdf" }, { url: "Binary/wrapped", contentType: "application/pdf", title: "Copy" },
          { url: "https://other.example/Binary/narrative", contentType: "text/html", title: "Outside" },
          { contentType: "application/octet-stream", title: "Absent", _data: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] } }];
      }
      return json({
        resourceType: "Bundle",
        entry: [{ resource: r }, {
          resource: { ...r, id: "wrong", subject: { reference: "Patient/other" } },
        }],
      });
    };
    const session = "one-local-session", db = seed(true);
    db.sources[provider] = { ...vendors[provider], mode: "Unconnected", lastSync: null };
    // Each vendor's test patient is someone else, so test mode saves a chart with another birth date.
    if (provider === "epic") db.birthDate = "1987-09-12";
    const start = async () => {
      launch = new URL(await smart.begin(provider, session, "http://localhost:5173/oauth/callback"));
      return new URLSearchParams({ code: "fake-code", state: launch.searchParams.get("state") });
    };
    for (let i = 0; i < 2; i++) {
      const q = await start();
      assert.equal(launch.searchParams.get("code_challenge_method"), "S256");
      assert.doesNotMatch(launch.searchParams.get("scope"), /write/);
      await assert.rejects(smart.receive(q, "other-session"), /expired/);
      const key = await smart.receive(q, session), preview = smart.preview(key, session);
      assert.equal(preview.name, "Sample patient");
      await assert.rejects(smart.receive(q, session), /expired/);
      smart.confirm(key, session, db);
      if (i) continue;
      // Refreshing from the portal must keep what the patient added to a visit.
      const visit = db.nodes.find((n) => n.kind === "visit") || db.nodes.find((n) => n.source === provider);
      db.nodes.push({ id: "my-problem", kind: "problem", title: "Back pain", source: "journal" });
      db.edges.push({ id: "my-tag", from: "my-problem", to: visit.id, label: "discussed at", enteredBy: db.patient });
      db.visitStories = { [visit.id]: { diagnosis: "Not sure yet" } };
    }
    const [taggedVisit] = Object.keys(db.visitStories);
    assert.ok(db.nodes.some((n) => n.id === taggedVisit));
    assert.deepEqual(db.visitStories[taggedVisit], { diagnosis: "Not sure yet" });
    assert.equal(db.edges.filter((e) => e.from === "my-problem" && e.to === taggedVisit).length, 1);
    const observationSearches = new Set(reads.filter((url) => url.includes("/Observation?")).map((url) => new URL(url).searchParams.get("category")));
    assert.equal(hits, 2 * observationSearches.size);
    assert.equal(observationSearches.has("imaging"), provider === "epic");
    assert.equal(Object.entries(db.sources[provider].coverage).find(([k]) => k.startsWith("Condition"))[1].complete, false);
    assert.equal(Object.entries(db.sources[provider].refusals).find(([name]) => name.startsWith("Condition"))[1], "Not shared with patients.");
    assert.deepEqual(db.sources[provider].granted, ["Encounter", "Observation"]);
    assert.equal(Buffer.from(db.nodes.find((n) => n.id.endsWith("/DiagnosticReport/item")).attachments.find((a) => a.title === "Copy").data, "base64").toString(), "%PDF");
    assert.ok(db.nodes.filter((n) => n.source === provider).every((n) => n.searches.every((name) => name in db.sources[provider].coverage)));
    assert.equal(db.nodes.filter((n) => n.kind === "document").length, 1);
    assert.equal(db.nodes.find((n) => n.kind === "document").text, "Clinical assessment excerpt.");
    const files = db.nodes.find((n) => n.id.endsWith("/DiagnosticReport/item")).attachments;
    assert.equal(Buffer.from(files[0].data, "base64").toString(), "<p>No acute findings.</p>");
    assert.deepEqual(files.map(({ title, available, reason }) => [title, available, reason]), [
      ["Narrative", true, undefined], ["Report", false, "Attachment returned HTTP 403"], ["Copy", true, undefined],
      ["Outside", false, "External attachment was not retrieved"], ["Absent", false, "The source sent no file. Its stated reason: unknown"],
      ...(provider === "epic" ? [["Study Image", true, undefined], ["Study image", false, "Study image unavailable"]] : []),
    ]);
    assert.equal(reads.filter((url) => url.endsWith("/Binary/narrative")).length, 2);
    assert.ok(db.edges.some((e) => e.label === "recorded at"));
    assert.ok(sourceVisits(db, provider).visits.find(({ visit }) => visit.id.endsWith("/visit")).records.some((n) => n.kind === "treatment"));
    assert.ok(!db.nodes.some((n) => n.id.endsWith("/wrong")));
    assert.equal(reads.some((url) => url.includes("/AllergyIntolerance?")), provider === "epic");
    assert.deepEqual(db.sources[provider].coverage["Referenced orders and referrals"], { got: 1, of: 1, complete: true, reasons: [] });
    assert.equal(reads.filter(url => url.endsWith("/ServiceRequest/referral")).length, 2);
    assert.equal(reads.filter(url => url.includes("/ServiceRequest?patient=")).length, 2);
    assert.ok(db.edges.some(e => e.from.endsWith("/ServiceRequest/referral") && e.to.endsWith("/Encounter/order-visit")));
    assert.ok(db.nodes.some(n => n.kind === "request" && n.id.endsWith("/ServiceRequest/item")));
    assert.deepEqual(db.sources[provider].coverage.MedicationRequest, { got: 1, complete: false, reasons: [{ code: "no-patient", count: 1 }] });
    if (provider === "epic") {
      assert.deepEqual(db.sources.epic.coverage["Condition · reason-for-visit"], { got: 1, complete: true, reasons: [] });
      assert.ok(sourceVisits(db, provider).visits.find(({ visit }) => visit.id.endsWith("/visit")).records.some((n) => n.title === "Rash"));
      assert.equal(reads.filter(url => url.endsWith("/Encounter/referenced")).length, 2);
      assert.deepEqual((({ got, of, complete }) => [got, of, complete])(db.sources.epic.coverage["Referenced visits"]), [2, 3, false]);
      const recovered = sourceVisits(db, provider).visits.find(({ visit }) => visit.id.endsWith("/referenced"));
      assert.equal(recovered.records.filter(n => n.raw?.encounter?.reference === "Encounter/referenced").length, 2);
      assert.ok(!db.nodes.some((n) => n.id.endsWith("/foreign")));
      assert.equal(db.nodes.find((n) => n.id.endsWith("/Observation/" + longId)).text, "Normal study. · WALL MOTION: NORMAL");
      assert.ok(db.nodes.some((n) => n.id.endsWith("/Observation/finding")));
      assert.deepEqual((({ got, of, complete }) => [got, of, complete])(db.sources.epic.coverage["Referenced results"]), [2, 3, false]);
      assert.equal(reads.filter((url) => new URL(url).searchParams.get("type") === "11502-2").length, 2);
      assert.equal(reads.filter((url) => url.endsWith("/Binary/doc")).length, 2, "a document found by two searches is downloaded once per import");
      const allergy = db.nodes.find((n) => n.id.endsWith("/AllergyIntolerance/mine"));
      assert.deepEqual([allergy.kind, allergy.title, allergy.text], ["background", "Allergy · Penicillin", "Hives"]);
      const appointment = db.nodes.find((n) => n.id.endsWith("/Appointment/mine"));
      assert.deepEqual([appointment.date, appointment.author], ["2026-12-20", "Dr. Lee"]);
    }
    if (provider === "athena" && !smart.configuration(provider).sandbox) {
      foreign = true;
      const n = reads.length;
      await assert.rejects(smart.receive(await start(), session), /Campbell Clinic/);
      assert.equal(reads.length, n);
    }
  });
}

test("one athenahealth sign-in at the shared server files each chosen chart under its own practice", async (t) => {
  const saved = Object.fromEntries(["ATHENA_CLIENT_ID", "ATHENA_SCOPES", "SMART_ENV"].map((k) => [k, process.env[k]]));
  process.env.ATHENA_CLIENT_ID = "unit-test";
  process.env.ATHENA_SCOPES = "launch/patient patient/Patient.read patient/Encounter.read";
  const orig = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = orig;
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });
  const identity = "https://auth.example", shared = smart.athenaShared;
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  let launch, chart;
  const reads = [];
  globalThis.fetch = async (input, options = {}) => {
    const u = new URL(input), json = (v) => Response.json(v);
    if (u.pathname.endsWith("smart-configuration")) {
      return json({ authorization_endpoint: identity + "/authorize", token_endpoint: identity + "/token", issuer: identity, jwks_uri: identity + "/keys" });
    }
    if (u.pathname === "/keys") return json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "unit", use: "sig" }] });
    if (u.pathname === "/token") {
      const enc = (x) => Buffer.from(JSON.stringify(x)).toString("base64url"),
        jwt = enc({ alg: "RS256", kid: "unit" }) + "." + enc({ iss: identity, aud: "unit-test", nonce: launch.searchParams.get("nonce"), exp: Date.now() / 1000 + 100 });
      return json({ patient: chart.pid, ah_practice: chart.practice ?? "a-1.Practice-" + /^a-(\d+)/.exec(chart.pid)[1], ah_brand: chart.brand,
        access_token: "fixture-bearer", id_token: jwt + "." + sign("RSA-SHA256", Buffer.from(jwt), privateKey).toString("base64url") });
    }
    reads.push(u.href);
    if (u.pathname.endsWith("/Patient/" + chart.pid)) {
      return json({ resourceType: "Patient", id: chart.pid, birthDate: "1952-01-28", name: [{ text: "Sample patient" }], extension: chart.extension || [],
        ...(chart.organization ? { managingOrganization: { display: chart.organization } } : {}) });
    }
    const type = u.pathname.split("/").pop();
    if (type === "Encounter") return json({ resourceType: "Bundle", entry: [{ resource: { resourceType: "Encounter", id: "visit-" + chart.pid, subject: { reference: "Patient/" + chart.pid } } }] });
    return json({ resourceType: "Bundle", entry: [] });
  };
  const session = "shared-login-session", db = seed(true);
  // Campbell Clinic is already in the list. The chart from it must land there, not in a copy.
  const campbell = directory.connectionId("athena", vendors.athena.issuer);
  db.sources[campbell] = { ...directory.athenaPractice({ practice: "1366" }), mode: "Unconnected", lastSync: null };
  const signIn = async (source = smart.athenaLogin) => {
    launch = new URL(await smart.begin("athena", session, "http://localhost:5173/oauth/callback", source));
    return smart.receive(new URLSearchParams({ code: "fake-code", state: launch.searchParams.get("state") }), session);
  };

  chart = { pid: "a-1366.E-42", brand: "a-1366.Brand-1", extension: [{ url: "ahChartSharingGroup", valueReference: { reference: "Organization/a-1366.CSG-21" } }] };
  const first = await signIn();
  assert.equal(launch.searchParams.get("aud"), shared.production);
  assert.ok(reads.every((url) => url.startsWith(shared.production + "/")), "the shared token reads the shared server");
  assert.equal(smart.preview(first, session).source, campbell);
  assert.deepEqual(smart.confirm(first, session, db), { source: campbell, platform: "athena", count: 1, added: 1, incomplete: true });
  assert.equal(db.sources[campbell].patientId, "a-1366.E-42");
  assert.ok(db.nodes.some((n) => n.source === campbell && n.id === campbell + "/Encounter/visit-a-1366.E-42"));

  // A second practice the list does not know becomes a health system of its own.
  chart = { pid: "a-424242.E-7", brand: "a-424242.Brand-0", organization: "Lakeside Family Medicine" };
  const second = await signIn();
  const filed = smart.confirm(second, session, db), lakeside = db.sources[filed.source];
  assert.notEqual(filed.source, campbell);
  assert.deepEqual([lakeside.name, lakeside.platform, lakeside.issuer, lakeside.practice, lakeside.patientId],
    ["Lakeside Family Medicine", "athena", shared.production, "424242", "a-424242.E-7"]);
  assert.ok(db.nodes.some((n) => n.source === filed.source && n.id.endsWith("/Encounter/visit-a-424242.E-7")));
  assert.equal(db.sources[campbell].patientId, "a-1366.E-42", "the first practice keeps its own chart");

  // Signing in again and choosing the same chart updates that health system.
  const again = await signIn();
  assert.equal(smart.confirm(again, session, db).source, filed.source);
  assert.equal(Object.values(db.sources).filter((source) => source.practice === "424242").length, 1);

  // Its own Connect button signs in at the shared server and accepts only that practice's chart.
  await signIn(lakeside);
  assert.equal(launch.searchParams.get("aud"), shared.production);
  chart = { pid: "a-1366.E-42" };
  await assert.rejects(signIn(lakeside), /Lakeside Family Medicine/);

  // The token's practice must agree with the patient ID.
  chart = { pid: "a-1366.E-42", practice: "a-1.Practice-99" };
  await assert.rejects(signIn(), /which practice/);

  // The per-practice address still refuses a chart from another practice.
  chart = { pid: "a-424242.E-7" };
  await assert.rejects(signIn(db.sources[campbell]), /Campbell Clinic/);

  // Test mode signs in at the vendor's preview server and keeps the test system.
  process.env.SMART_ENV = "sandbox";
  chart = { pid: "a-80000.E-14545", brand: "a-80000.Brand-0" };
  const practice = seed(true, true), test = await signIn();
  assert.equal(launch.searchParams.get("aud"), shared.sandbox);
  assert.deepEqual(smart.confirm(test, session, practice), { source: "athena", platform: "athena", count: 1, added: 1, incomplete: true });
  assert.equal(practice.sources.athena.patientId, "a-80000.E-14545");
});

test("two hospitals on one vendor keep separate sign-ins, records and patients", async (t) => {
  const saved = { fetch: globalThis.fetch, client: process.env.EPIC_CLIENT_ID, scopes: process.env.EPIC_SCOPES, mode: process.env.SMART_ENV };
  const put = (name, value) => value === undefined ? delete process.env[name] : process.env[name] = value;
  t.after(() => {
    globalThis.fetch = saved.fetch;
    put("EPIC_CLIENT_ID", saved.client); put("EPIC_SCOPES", saved.scopes); put("SMART_ENV", saved.mode);
  });
  put("EPIC_CLIENT_ID", "unit-test"); put("EPIC_SCOPES", undefined); put("SMART_ENV", "production");
  const db = seed(true), hospitals = ["north", "south"].map((name) => {
    const issuer = "https://" + name + ".example/R4", id = directory.connectionId("epic", issuer);
    db.sources[id] = { name: name + " hospital", vendor: "Epic", platform: "epic", issuer, mode: "Unconnected", lastSync: null };
    return { id, issuer, name };
  });
  let birthDate = "1990-01-02";
  const asked = new Set();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input), base = url.origin;
    if (url.pathname.endsWith("smart-configuration")) return Response.json({ authorization_endpoint: base + "/authorize", token_endpoint: base + "/token" });
    if (url.pathname === "/token") return Response.json({ patient: "same-id", access_token: base });
    assert.equal(options.headers.Authorization, "Bearer " + base, "a token goes only to the hospital that issued it");
    if (url.pathname.endsWith("/Patient/same-id")) return Response.json({ resourceType: "Patient", id: "same-id", birthDate, name: [{ text: "Sample patient" }] });
    const type = url.pathname.split("/").at(-1);
    asked.add([type, url.searchParams.get("category") || url.searchParams.get("type")].filter(Boolean).join(" "));
    return Response.json({ resourceType: "Bundle", entry: type === "Encounter" ? [{ resource: { resourceType: "Encounter", id: "visit", status: "finished",
      type: [{ text: "Visit" }], period: { start: "2026-01-02" }, subject: { reference: "Patient/same-id" } } }] : [] });
  };
  const connect = async ({ id }) => {
    const launch = new URL(await smart.begin(id, "session", "http://localhost:5173/oauth/callback", db.sources[id]));
    return { launch, key: await smart.receive(new URLSearchParams({ code: "c", state: launch.searchParams.get("state") }), "session") };
  };
  for (const hospital of hospitals) {
    const { launch, key } = await connect(hospital);
    assert.equal(launch.searchParams.get("aud"), hospital.issuer);
    assert.doesNotMatch(launch.searchParams.get("scope"), /FamilyMemberHistory|Appointment|QuestionnaireResponse/);
    assert.match(launch.searchParams.get("scope"), /patient\/Media\.read/);
    smart.confirm(key, "session", db);
    assert.equal(db.sources[hospital.id].name, hospital.name + " hospital");
    assert.ok(db.sources[hospital.id].lastSync);
  }
  assert.deepEqual(db.nodes.filter((n) => n.kind === "visit").map((n) => [n.source, n.id]), hospitals.map(({ id }) => [id, id + "/Encounter/visit"]));
  // A real hospital is asked only for APIs that Epic sends out with the app on its own.
  for (const search of ["Appointment", "FamilyMemberHistory", "Condition medical-history", "Condition reason-for-visit", "DocumentReference imaging-result", "Observation genomics"]) {
    assert.ok(!asked.has(search), search);
  }
  for (const search of ["Condition problem-list-item", "DiagnosticReport RAD", "DocumentReference clinical-note", "Observation imaging", "ServiceRequest"]) {
    assert.ok(asked.has(search), search);
  }
  birthDate = "1971-05-06";
  const other = await connect(hospitals[1]);
  assert.throws(() => smart.confirm(other.key, "session", db), /birth date differs/);
  put("SMART_ENV", "sandbox");
  await assert.rejects(smart.begin(hospitals[0].id, "session", "http://localhost", db.sources[hospitals[0].id]), /practice systems/);
});

test("a portal's chart fills in how to reach the patient", () => {
  assert.deepEqual(smart.reachOf({ address: [{ use: "old", line: ["9 Past Rd"], city: "Gone" }, { use: "home", line: ["1 Example St", "Apt 2"], city: "Madison", state: "WI", postalCode: "53703" }],
    telecom: [{ system: "phone", use: "work", value: "555-0000" }, { system: "phone", use: "mobile", value: "555-0100" }, { system: "email", value: "pat@example.com" }] }),
    { address: "1 Example St\nApt 2\nMadison, WI 53703", phone: "555-0100", email: "pat@example.com" });
  assert.deepEqual(smart.reachOf({}), { address: "", phone: "", email: "" });
});
