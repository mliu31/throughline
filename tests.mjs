import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { once } from "node:events";
import { edge, generateBrief, ids, includeBodyAreas, loadWorkspace, related, reportType, seed } from "./model.mjs";
import { filteredMap, focusBranch, inCareWindow, problemBranches, renderMap } from "./public/map.js";
import { recordGroups, recordSourceOrder, resolvedAt, snapshot, sourceVisits } from "./public/history.js";
import * as smart from "./smart.mjs";

test("visit history follows source links and keeps same-day visits separate", () => {
  const record = (id, kind, source = "epic") => ({ id, kind, source, date: "2026-05-14" });
  const a = record("first", "visit"), b = record("second", "visit"),
    bp = record("blood-pressure", "test"), note = record("note", "document"),
    unlinked = record("same-day-result", "test"), foreign = record("other-source", "test", "athena");
  const report = { ...record("report", "report"), encounterReferences: [{ id: "missing", display: "Hospital Encounter" }] };
  const otherReport = { ...record("other-report", "report"), encounterReferences: [{ id: "different", display: "Hospital Encounter" }] };
  const db = {
    nodes: [a, b, bp, note, unlinked, foreign, report, otherReport],
    edges: [edge(bp.id, b.id, "recorded at", bp.id), edge(note.id, a.id, "recorded at", note.id),
      edge(note.id, b.id, "recorded at", note.id), edge(note.id, b.id, "measured at", note.id),
      edge(unlinked.id, a.id, "my related record", unlinked.id), edge(foreign.id, a.id, "recorded at", foreign.id)],
  };
  assert.deepEqual(sourceVisits(db, "epic"), {
    visits: [{ visit: a, records: [note] }, { visit: b, records: [bp, note] }],
    referenced: [{ id: "missing", display: "Hospital Encounter", records: [report] },
      { id: "different", display: "Hospital Encounter", records: [otherReport] }],
    unlinked: [unlinked],
  });
});

test("both source histories carry linked orders and later results into the visit that referenced the order", () => {
  for (const source of ["epic", "athena"]) {
    const record = (id, kind, date, extra = {}) => ({ id, title: id, source, kind, date, ...extra });
    const first = record("ordering", "visit", "2026-05-14", { encounterStart: "2026-05-14T08:00:00Z" });
    const second = record("discussion", "visit", "2026-05-14", { encounterStart: "2026-05-14T09:00:00Z" });
    const later = record("follow-up", "visit", "2026-06-14", { requestReferences: ["order"] });
    const order = record("order", "request", "2026-05-14", { resourceType: "ServiceRequest" });
    const note = record("note", "document", "2026-05-14", {
      encounterReferences: [{ id: second.id }], requestReferences: [order.id],
    });
    const result = record("result", "test", "2026-06-14", {
      encounterReferences: [{ id: later.id }], requestReferences: [order.id],
    });
    const unrelated = record("other", "test", "2026-06-14");
    const db = {
      nodes: [first, second, later, order, note, result, unrelated],
      edges: [edge(order.id, first.id, "recorded at", order.id)],
    };
    const { visits, unlinked } = sourceVisits(db, source);
    assert.deepEqual(visits.map(({ visit }) => visit.id), [later.id, second.id, first.id]);
    assert.deepEqual(visits[0].records, [result]);
    assert.deepEqual(visits[1].records, [{ ...later, viaRequest: order.title },
      { ...result, viaRequest: order.title }, note, { ...order, viaNote: note.title }]);
    assert.deepEqual(visits[2].records, [{ ...later, viaRequest: order.title }, { ...result, viaRequest: order.title }, order]);
    assert.deepEqual(unlinked, [unrelated]);
    db.edges = [];
    assert.deepEqual(sourceVisits(db, source).unlinked, [unrelated]);
  }
});

test("only diagnostic reports with imaging evidence are shown as imaging reports", () => {
  const report = (code) => ({ resourceType: "DiagnosticReport", category: [{ coding: [{ code }] }] });
  assert.equal(reportType(report("RAD")), "imaging");
  assert.equal(reportType(report("Echo")), "imaging");
  assert.equal(reportType(report("LAB")), "report");
  assert.equal(reportType({ ...report("RAD"), resourceType: "Observation" }), undefined);
});

test("record sorting keeps encounter dates, practice settings, departments and clinician roles distinct", () => {
  const entries = [
    { visit: { id: "undated", clinicians: ["Physician"] }, source: { name: "Epic" }, records: [] },
    { visit: { id: "first", date: "2026-04-12", encounterStart: "2026-04-12T10:00:00Z",
      department: "Imaging suite", clinicians: ["NP"] }, source: { name: "Epic" }, records: [] },
    { visit: { id: "second", date: "2026-04-12", encounterStart: "2026-04-12T14:00:00Z",
      department: "West Clinic", organization: "Hospital", clinicians: ["Dr. Ellis"] },
      source: { name: "athenahealth" }, records: [{ practiceSetting: "Cardiology" }] },
  ];
  const group = sort => recordGroups(entries, sort).map(([label, visits]) => [label, visits.map(({ visit }) => visit.id)]);
  assert.deepEqual(group("date"), [["", ["second", "first", "undated"]]]);
  assert.equal(recordGroups(entries, "date")[0][1][0].system, "Hospital");
  assert.deepEqual(group("specialty"), [["Cardiology", ["second"]], ["Imaging suite", ["first"]], ["", ["undated"]]]);
  assert.deepEqual(group("clinician"), [["Dr. Ellis", ["second"]], ["", ["first", "undated"]]]);
  assert.equal(recordGroups(entries, "date")[0][1][1].specialty, "");
});

test("source sections follow the latest visit instead of an import or future appointment date", () => {
  const wrap = (name, dates, lastSync) => ({ source: { name, lastSync }, visits: dates.map(([date, encounterStatus]) => ({ visit: { date, encounterStatus } })) });
  const oldSource = wrap("Previous city", [["2027-04-03", "planned"], ["2024-04-03", "finished"]], "2026-12-12");
  const recentSource = wrap("Current city", [["2026-06-02", "finished"]], "2026-06-03");
  const emptySource = wrap("No visits", [], "2026-12-12");
  assert.deepEqual(recordSourceOrder([emptySource, oldSource, recentSource]), [recentSource, oldSource, emptySource]);
});

test("older Epic sandbox profiles display the test hospital without changing source identity", () => {
  const db = seed(true);
  const issuer = "https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4";
  Object.assign(db.sources.epic, { name: "Epic sandbox", issuer, patientId: "test-chart" });
  loadWorkspace(db);
  assert.equal(db.sources.epic.name, "Epic Hospital System");
  assert.equal(db.sources.epic.sandbox, true);
  assert.equal(db.sources.epic.vendor, "Epic");
  assert.equal(db.sources.epic.issuer, issuer);
  assert.equal(db.sources.epic.patientId, "test-chart");
  assert.equal(db.sources.athena.name, "Campbell Clinic Orthopaedics");
});

test("both graph perspectives point to the same original evidence", () => {
  const db = seed(),
    p = filteredMap(db, { problemIds: ["dizzy"], view: "problems" }),
    body = filteredMap(db, { problemIds: ["dizzy"], view: "systems", system: "heart" });
  assert.deepEqual(new Set(p.nodes.map(n => n.id)), new Set(["dizzy", ids.cardio, ids.review,
    ids.bp, ids.rx, ids.dose, "htn", "epic/DocumentReference/assessment", "athena/DocumentReference/assessment"]));
  assert.deepEqual(p.edges.filter(e => e.from === "dizzy").map(e => e.to), [ids.cardio, ids.review]);
  const expand = selected => filteredMap(db, { problemIds: ["dizzy"], view: "problems", selected });
  const result = expand(ids.cardio).nodes.find((n) => n.id === ids.bp);
  const med = expand(ids.review);
  assert.ok(med.edges.some(e => e.from === ids.review && e.to === ids.rx && e.label === "effect considered"));
  assert.ok(med.edges.some(e => e.from === ids.dose && e.to === ids.rx));
  assert.ok(related(db, ids.review).some(n => n.id === ids.dose));
  assert.deepEqual(med.nodes, p.nodes);
  assert.equal(expand(ids.cardio).edges.filter(e => [e.from, e.to].includes("dizzy")).length, 2);
  assert.ok(result);
  assert.equal(result, body.nodes.find((n) => n.id === ids.bp));
  assert.equal(new Set(db.nodes.map((n) => n.id)).size, db.nodes.length);
  const investigation = db.edges.find((e) => e.label === "investigated");
  assert.ok(body.edges.includes(investigation));
  assert.ok(!p.edges.includes(investigation));
  const ev = db.nodes.find((n) => n.id === investigation.evidence);
  assert.equal(ev.raw.resourceType, "DocumentReference");
  assert.match(Buffer.from(ev.attachments[0].data, "base64").toString(), /Cause remains open/);
  const s = { focus: "dizzy", selected: "dizzy", view: "problems", zoom: 1, panX: 0, panY: 0, labels: true };
  renderMap(p, s);
  const [x, y] = s.positions.dizzy;
  Object.assign(s, { view: "systems", focus: "heart", anchor: { id: "dizzy", x, y } });
  renderMap(body, s);
  assert.deepEqual(s.positions.dizzy, [x, y]);
  assert.equal(generateBrief(db, "dizzy").length, 4);
  assert.equal(related(db, "dizzy").filter((n) => n.id === ids.bp).length, 1);
  const old = structuredClone(db);
  old.edges.push(edge("dizzy", ids.rx, "effect considered", "athena/DocumentReference/assessment"));
  const personal = structuredClone(old);
  personal.demo = false;
  assert.deepEqual(loadWorkspace(personal).edges, old.edges);
  assert.deepEqual(loadWorkspace(loadWorkspace(old)).edges, db.edges);
});

test("problem selection combines evidence once without inheriting other problems through shared records", () => {
  const db = seed();
  const graph = (problemIds, system = "") => filteredMap(db, { problemIds, view: "systems", system });
  const dizzy = graph(["dizzy"]),
    pressure = graph(["pressure-question"]),
    both = graph(["dizzy", "pressure-question"]);
  assert.deepEqual(
    new Set(both.nodes.map((n) => n.id)),
    new Set([...dizzy.nodes, ...pressure.nodes].map((n) => n.id)),
  );
  assert.equal(both.nodes.filter((n) => n.id === ids.bp).length, 1);
  assert.equal(both.nodes.some((n) => n.id === "knee-pain"), false);
  assert.equal(pressure.nodes.some((n) => n.id === ids.dose), false);
  assert.ok(
    both.edges.every((e) => both.nodes.some((n) => n.id === e.from) && both.nodes.some((n) => n.id === e.to)),
  );
  assert.deepEqual(graph([]).nodes, []);
  assert.deepEqual(graph(["knee-pain"], "heart").nodes, []);
  db.nodes.push({ id: "unsorted", kind: "problem", title: "Still figuring this out", source: "journal" });
  assert.deepEqual(graph(["unsorted"]).nodes.map((n) => n.id), ["unsorted"]);
  const old = { nodes: [{ id: "heart", kind: "system", title: "Cardiovascular" }], edges: [] };
  includeBodyAreas(old);
  includeBodyAreas(old);
  assert.equal(old.nodes.length, 18);
  assert.equal(old.nodes.find((n) => n.id === "heart").text, "Cardiology");
  assert.equal(old.edges.length, 0);
  assert.ok(seed(true).nodes.every((n) => n.kind === "system"));
});

test("map years use dated evidence and resolution dates", () => {
  const db = seed(), root = "sample-ankle";
  const branch = (year, resolved) => filteredMap(snapshot(db, year, resolved), { problemIds: [root], view: "problems" });
  assert.deepEqual(branch(2023, false).nodes.map(n => n.id), [root]);
  assert.equal(branch(2024, false).nodes.length, 2);
  assert.equal(branch(2025, false).nodes.length, 0);
  assert.equal(branch(null, true).nodes.length, 3);
  db.edges.find(e => e.to === "sample-ankle-visit").enteredAt = "2026-02-01";
  assert.equal(branch(2024, true).nodes.length, 1);
  assert.equal(resolvedAt({ resolved: true }, 2024), false);
  assert.ok(!snapshot(db, 2023, true).nodes.some(n => n.id === "dizzy"));
  const records = filteredMap(db, { view: "problems", allNodes: true });
  assert.deepEqual(new Set(records.nodes), new Set(db.nodes.filter(n => n.kind !== "system")));
  const all = filteredMap(db, { view: "systems", allNodes: true });
  assert.equal(all.nodes.length, db.nodes.length);
  assert.equal(all.edges.length, db.edges.length);
});

test("focus follows the selected records even when the owning problem is hidden", () => {
  const db = seed(), visible = snapshot(db, null, false);
  const graph = filteredMap(visible, { view: "problems", allNodes: true });
  const roots = db.nodes.filter(n => ["problem", "condition"].includes(n.kind)).map(n => n.id);
  const branches = problemBranches(visible, graph, roots);
  const hidden = () => problemBranches(db, db, ["sample-ankle"]);
  const ankle = focusBranch(graph, branches, ["sample-ankle-visit"], "dizzy", hidden);
  assert.equal(ankle.label, "sample-ankle-visit");
  assert.ok(ankle.ids.has("sample-ankle-recovery"));
  assert.ok(!ankle.ids.has(ids.review));
  assert.equal(focusBranch(graph, branches, [ids.bp], "pressure-question", hidden).owner, "pressure-question");
  assert.equal(focusBranch(graph, branches, [ids.bp, ids.cardio], "pressure-question", hidden).owner, "dizzy");
  const loose = { nodes: ["a","b","c"].map(id => ({id})), edges: [{from:"a", to:"b"}] };
  assert.deepEqual(focusBranch(loose, new Map(), ["a"], null, () => new Map()).ids, new Set(["a","b"]));
  assert.deepEqual(focusBranch(loose, new Map(), ["c"], null, () => new Map()).ids, new Set(["c"]));
});

test("overview focus includes shared evidence and the care window preserves its path", () => {
  const db = seed();
  const graph = filteredMap(db, { view: "problems", allNodes: true });
  const roots = db.nodes.filter(n => n.kind === "problem").map(n => n.id);
  const branches = problemBranches(db, graph, roots);
  assert.ok(branches.get("dizzy").has(ids.dose));
  assert.ok(branches.get("dizzy").has(ids.bp));
  assert.ok(branches.get("pressure-question").has(ids.bp));
  assert.ok(!branches.get("pressure-question").has(ids.dose));
  assert.ok(!branches.get("dizzy").has("knee-pain"));
  const recent = inCareWindow(graph, roots, 2, "2026-11-28");
  assert.ok(recent.nodes.some(n => n.id === "sample-ankle")); // Context for the 2025 note.
  assert.ok(!recent.nodes.some(n => n.id === "sample-ankle-visit")); // Visit was in January 2024.
  assert.ok(recent.evidence.has("sample-ankle-recovery"));
  const older = filteredMap(snapshot(db, 2024, true), { view: "problems", allNodes: true });
  assert.ok(!inCareWindow(older, roots, 2, "2024-12-31").nodes.some(n => n.id === ids.dose));
});

for (const provider of ["epic", "athena"]) {
  test(provider + " mocked SMART grant, patient boundary, attachments, idempotent reimport", async (t) => {
    const envKey = provider.toUpperCase() + "_CLIENT_ID", old = process.env[envKey];
    process.env[envKey] = "unit-test";
    const scopeKey = provider.toUpperCase() + "_SCOPES", oldScopes = process.env[scopeKey];
    process.env[scopeKey] = "launch/patient patient/Patient.read patient/ServiceRequest.read";
    const orig = globalThis.fetch;
    t.after(() => {
      globalThis.fetch = orig;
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
          id_token: jwt + "." + sign("RSA-SHA256", Buffer.from(jwt), privateKey).toString("base64url"),
        });
      }
      assert.equal(options.method || "GET", "GET");
      assert.equal(options.headers.Authorization, "Bearer fixture-bearer");
      reads.push(u.href);
      if (u.pathname.endsWith("/Patient/" + pid)) {
        return json({ resourceType: "Patient", id: pid, name: [{ text: "Sample patient" }] });
      }
      if (u.pathname.endsWith("/Binary/doc")) {
        return new Response("Clinical assessment excerpt.", { headers: { "content-type": "text/plain" } });
      }
      if (u.pathname.endsWith("/Binary/narrative")) {
        assert.equal(options.headers.Accept, "text/html");
        return new Response("<p>No acute findings.</p>", { headers: { "content-type": "text/html" } });
      }
      if (u.pathname.endsWith("/Binary/denied")) return new Response(null, { status: 403 });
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
        return new Response(null, { status: 403 });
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
        r.presentedForm = [{ url: "Binary/narrative", contentType: "text/html", title: "Narrative" },
          { url: "Binary/denied", contentType: "application/pdf" },
          { url: "https://other.example/Binary/narrative", contentType: "text/html", title: "Outside" }];
      }
      return json({
        resourceType: "Bundle",
        entry: [{ resource: r }, {
          resource: { ...r, id: "wrong", subject: { reference: "Patient/other" } },
        }],
      });
    };
    const session = "one-local-session", db = seed(true);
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
    }
    assert.equal(hits, provider === "epic" ? 4 : 2);
    assert.match(
      Object.entries(db.sources[provider].coverage).find(([k]) => k.startsWith("Condition"))[1],
      /incomplete/,
    );
    assert.equal(db.nodes.filter((n) => n.kind === "document").length, 1);
    assert.equal(db.nodes.find((n) => n.kind === "document").text, "Clinical assessment excerpt.");
    const files = db.nodes.find((n) => n.id.endsWith("/DiagnosticReport/item")).attachments;
    assert.equal(Buffer.from(files[0].data, "base64").toString(), "<p>No acute findings.</p>");
    assert.deepEqual(files.map(({ title, available, reason }) => [title, available, reason]), [
      ["Narrative", true, undefined], ["Report", false, "Attachment returned HTTP 403"],
      ["Outside", false, "External attachment was not retrieved"],
    ]);
    assert.equal(reads.filter((url) => url.endsWith("/Binary/narrative")).length, 2);
    assert.ok(db.edges.some((e) => e.label === "recorded at"));
    assert.ok(sourceVisits(db, provider).visits.find(({ visit }) => visit.id.endsWith("/visit")).records.some((n) => n.kind === "treatment"));
    assert.ok(!db.nodes.some((n) => n.id.endsWith("/wrong")));
    assert.equal(db.sources[provider].coverage["Referenced orders and referrals"], "1 of 1 retrieved");
    assert.equal(reads.filter(url => url.endsWith("/ServiceRequest/referral")).length, 2);
    assert.equal(reads.filter(url => url.includes("/ServiceRequest?patient=")).length, 2);
    assert.ok(db.edges.some(e => e.from.endsWith("/ServiceRequest/referral") && e.to.endsWith("/Encounter/order-visit")));
    assert.ok(db.nodes.some(n => n.kind === "request" && n.id.endsWith("/ServiceRequest/item")));
    if (provider === "epic") {
      assert.equal(db.sources.epic.coverage["Condition · reason-for-visit"], "1 retrieved");
      assert.ok(sourceVisits(db, provider).visits.find(({ visit }) => visit.id.endsWith("/visit")).records.some((n) => n.title === "Rash"));
      assert.equal(reads.filter(url => url.endsWith("/Encounter/referenced")).length, 2);
      assert.match(db.sources.epic.coverage["Referenced visits"], /^2 of 3 retrieved · incomplete/);
      const recovered = sourceVisits(db, provider).visits.find(({ visit }) => visit.id.endsWith("/referenced"));
      assert.equal(recovered.records.filter(n => n.raw?.encounter?.reference === "Encounter/referenced").length, 2);
      assert.ok(!db.nodes.some((n) => n.id.endsWith("/foreign")));
    }
    if (provider === "athena" && !smart.configuration(provider).sandbox) {
      foreign = true;
      const n = reads.length;
      await assert.rejects(smart.receive(await start(), session), /Campbell Clinic/);
      assert.equal(reads.length, n);
    }
  });
}

test("stdio MCP performs discovery, history and original document reads", () => {
  const requests = [
    ["initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    }],
    ["tools/list", {}],
    ["tools/call", { name: "get_history", arguments: { id: "dizzy" } }],
    ["tools/call", { name: "read_attachment", arguments: { id: "epic/DocumentReference/assessment" } }],
  ];
  const r = spawnSync(process.execPath, ["mcp.mjs"], {
    input: requests.map(([method, params], id) =>
      JSON.stringify({ jsonrpc: "2.0", id, method, params })
    ).join("\n") + "\n",
    encoding: "utf8",
    env: {
      ...process.env,
      ASTER_PROFILE: "demo",
      ASTER_DATA: path.join(tmpdir(), "aster-test-missing-" + Date.now()),
    },
  });
  assert.equal(r.status, 0, r.stderr);
  const results = r.stdout.trim().split("\n").map((s) => JSON.parse(s).result);
  assert.equal(results[1].tools.length, 5);
  assert.match(results[2].content[0].text, /I took 5 mg/);
  assert.match(results[2].content[0].text, /10 mg prescribed/);
  assert.ok(results[3].content[0].resource.blob);
});

async function freePort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const p = server.address().port;
  await new Promise((r) => server.close(r));
  return p;
}
test("owner workflows, shared snapshot, expiration, revocation, and reader isolation", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "aster-test-")),
    port = await freePort(),
    reader = await freePort();
  const owner = "http://127.0.0.1:" + port;
  const initial = seed();
  initial.shares.push({
    id: "expired",
    hash: createHash("sha256").update("expired-fixture").digest("hex"),
    expires: "2000-01-01T00:00:00Z",
  });
  initial.nodes.push({
    id: "epic/DiagnosticReport/xray", kind: "test", source: "epic", title: "Chest X-ray", text: "Chest X-ray", date: "2026-05-14",
    attachments: [{ title: "Narrative", contentType: "text/html", available: true,
      data: Buffer.from("<p>No acute findings.</p>").toString("base64") }],
  });
  await writeFile(path.join(dir, "demo.json"), JSON.stringify(initial));
  const child = spawn(process.execPath, ["server.mjs"], {
    env: {
      ...process.env,
      ASTER_DATA: dir,
      ASTER_PROFILE: "demo",
      PORT: String(port),
      SHARE_PORT: String(reader),
      SHARE_BASE_URL: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    const done = once(child, "exit");
    child.kill();
    await done;
    await rm(dir, { recursive: true, force: true });
  });
  await once(child.stdout, "data");
  let cookie = (await fetch(owner)).headers.get("set-cookie").split(";")[0];
  assert.equal((await fetch("http://127.0.0.1:" + reader + "/s/expired-fixture")).status, 410);
  const send = async (p, b) => {
    const r = await fetch(owner + "/api/" + p, {
      method: b ? "POST" : "GET",
      headers: { cookie, origin: owner, "Content-Type": "application/json" },
      body: b ? JSON.stringify(b) : undefined,
    });
    assert.equal(r.status, 200, p);
    return r.json();
  };
  const report = await fetch(owner + "/api/attachment?index=0&id=" + encodeURIComponent("epic/DiagnosticReport/xray"), { headers: { cookie } });
  assert.equal(await report.text(), "<p>No acute findings.</p>");
  assert.match(report.headers.get("content-type"), /^text\/html/);
  assert.match(report.headers.get("content-security-policy"), /^sandbox; default-src 'none'/);
  const callback = await fetch(owner + "/oauth/callback?code=a%22b&state=unknown", { headers: { cookie } });
  const page = await callback.text();
  assert.equal(callback.status, 200);
  assert.match(page, /url=\/oauth\/import\?code=a%22b&amp;state=unknown"/);
  const imported = await fetch(owner + "/oauth/import?code=a&state=unknown", { headers: { cookie }, redirect: "manual" });
  assert.equal(imported.status, 303);
  assert.match(imported.headers.get("location"), /syncError=.*expired/);
  const workspace=await send("state")
  assert.equal(recap(workspace,2026)[0][2],"2")
  const original = await send("source?id=" + encodeURIComponent(ids.bp));
  await send("visit-placement", { recordId: ids.bp, visitId: ids.review });
  const placed = await send("state");
  assert.equal(sourceVisits(placed, "epic").visits[0].records.some(record => record.id === ids.bp), false);
  assert.ok(sourceVisits(placed, "athena").visits[0].records.some(record => record.id === ids.bp && record.placedByPatient));
  const saved = JSON.parse(await readFile(path.join(dir, "demo.json"), "utf8"));
  assert.equal(saved.visitPlacements[ids.bp].visitId, ids.review);
  assert.deepEqual(await send("source?id=" + encodeURIComponent(ids.bp)), original);
  const invalidPlacement = await fetch(owner + "/api/visit-placement", {
    method: "POST", headers: { cookie, origin: owner, "Content-Type": "application/json" },
    body: JSON.stringify({ recordId: ids.bp, visitId: "unknown-visit" }),
  });
  assert.equal(invalidPlacement.status, 400);
  await send("visit-placement", { recordId: ids.bp, visitId: "" });
  assert.ok(sourceVisits(await send("state"), "epic").visits[0].records.some(record => record.id === ids.bp && !record.placedByPatient));
  await send("integration",{name:"Jane"})
  await send("integration",{name:" jane "})
  assert.equal((await send("state")).integrationRequests.length,1)
  await send("entries",{kind:"visit",date:"2026-05-14",specialty:"Physical therapy",attended:"yes",title:"Gym PT",text:"Follow-up"})
  assert.equal(recap(await send("state"),2026)[0][2],"3")
  const entry = await send("entries", {
    kind: "problem",
    title: "Unexplained ringing",
    date: "2026-11-01",
    text: "Ringing in one ear.",
  });
  const journal = await send("entries", {
    kind: "note",
    title: "Before the visit",
    text: "Still present",
    date: "2026-11-02",
    problem: entry.id,
    feedback: "PRIVATE-FEEDBACK",
    outcome: "Unchanged",
  });
  await send("resolution", { id: entry.id, date: "2026-11-03" });
  assert.equal((await send("state")).nodes.find(n => n.id === entry.id).resolvedOn, "2026-11-03");
  await send("resolution", { id: entry.id, date: "" });
  assert.equal((await send("state")).nodes.find(n => n.id === entry.id).resolvedOn, undefined);
  await send("link", {
    from: journal.id,
    to: ids.cardio,
    label: "discussed at",
    reason: "My later encounter.",
  });
  const draft = await send("drafts", { consent: true });
  await send("draft-action", {
    id: draft.id,
    action: "approve",
    text: "Edited synthetic note",
    problem: entry.id,
  });
  await send("scan", {
    data: Buffer.from("%PDF-1.4\nsynthetic\n%%EOF").toString("base64"),
    practice: "Paper practice",
    title: "Scan",
    date: "2026-11-01",
    problem: entry.id,
    text: "Paper excerpt",
  });
  const state = await send("state");
  assert.equal(state.drafts.length, 0);
  assert.equal(state.nodes.filter((n) => n.kind === "scan").length, 1);
  const ss = await send("brief?id=dizzy");
  await send("brief", { problem: "dizzy", sections: ss });
  const snap = await send("share", {
    problem: "dizzy",
    sections: ss,
    included: [0, 1, 2, 3],
    records: [...new Set(ss.flatMap((x) => x.refs))],
    days: 1,
  });
  const issued = (await send("state")).shares.find((s) => s.title === "Dizziness on standing");
  assert.equal(Date.parse(snap.expires) - Date.parse(issued.created), 86400000);
  const html = await (await fetch(snap.url)).text();
  assert.match(html, /10 mg/);
  assert.match(html, /5 mg/);
  assert.match(html, /cause remains open/i);
  assert.doesNotMatch(html, /PRIVATE-FEEDBACK/);
  assert.equal((await fetch(new URL("/api/state", snap.url))).status, 404);
  const one = await send("brief?id=" + entry.id);
  const subset = await send("share", {
    problem: entry.id,
    sections: one,
    included: [0],
    records: [entry.id],
    days: 7,
  });
  const subsetHtml = await (await fetch(subset.url)).text();
  assert.doesNotMatch(subsetHtml, /PRIVATE-FEEDBACK|Paper excerpt|What we tried/);
  await send("revoke", {
    id: (await send("state")).shares.find((s) => s.title === "Dizziness on standing").id,
  });
  assert.equal((await fetch(snap.url)).status, 410);
  await send("workspace", { personal: true });
  assert.equal((await send("state")).nodes.filter((n) => n.source).length, 0);
});
import { recap } from "./public/wrapped.js";
import { sampleStories,split } from "./public/art.js";
test("Wrapped keeps the fictional deck out of personal data and reads resolved chapters",()=>{
 assert.equal(sampleStories.length,14)
 assert.equal(split.reduce((a,b)=>a+b[1],0),149)
 assert.equal(recap(seed(true),2026).length,1)
 assert.match(recap(seed(),2025)[0][4],/ankle feels back to normal/)
 const visit={kind:"visit",id:"a",date:"2026-02-04",completed:true,specialty:"PT"}
 const cards=recap({nodes:[visit,visit,{...visit,id:"b"},{...visit,id:"c",completed:false}],edges:[]},2026)
 assert.equal(cards[0][2],"2")
 assert.deepEqual(cards.find(c=>c[0]===2)[9].groups,[["PT",2]])
})
