// Tests the list of health systems: how it updates itself from the vendors, how it groups and finds places,
// and how an athenahealth chart is matched to its practice.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { existsSync } from "node:fs";
import * as directory from "./directory.mjs";
import { vendors } from "../../records/model.mjs";

test("the health system list updates itself from the vendors and keeps the old one when that fails", async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), "aster-directory-")), never = 2 ** 31 - 1;
  t.after(async () => {
    // Back to the shipped list for the other tests.
    directory.keepFresh(path.join(folder, "none"), { wait: never, every: never });
    await rm(folder, { recursive: true, force: true });
  });
  const lists = (count) => ({
    epic: { entry: Array.from({ length: count }, (_, i) => [
      { fullUrl: "urn:o" + i, resource: { resourceType: "Organization", name: "Lakeview Epic " + i, address: [{ state: "WI" }], endpoint: [{ reference: "urn:e" + i }] } },
      { fullUrl: "urn:e" + i, resource: { resourceType: "Endpoint", status: "active", address: "https://epic" + i + ".example/R4" } },
    ]).flat() },
    athena: { entry: Array.from({ length: count }, (_, i) => [
      { resource: { resourceType: "Endpoint", id: "a" + i, status: "active", address: "https://api.example/" + i + "/brand/1/fhir/r4" } },
      { resource: { resourceType: "Organization", name: "Hillside Athena " + i, address: [{ city: "Memphis", state: "TN" }], endpoint: [{ reference: "Endpoint/a" + i }] } },
    ]).flat() },
  });
  const vendor = (count, status = 200) => async (url) => ({ ok: status === 200, status, json: async () => lists(count)[url.includes("epic") ? "epic" : "athena"] });
  const to = path.join(folder, "health-systems.json.gz");
  await assert.rejects(directory.build(to, { get: vendor(3) }), /incomplete/);
  assert.equal(existsSync(to), false, "a list cut short is never saved");
  await assert.rejects(directory.build(to, { get: vendor(600, 503) }), /answered 503/);

  let calls = 0, works = true;
  const check = directory.keepFresh(folder, { days: 0, wait: never, every: never, update: (file) => { calls++; return works ? directory.build(file, { get: vendor(600) }) : Promise.reject(Error("offline")); } });
  assert.equal(await check(), true);
  assert.equal(directory.search("hillside athena 42")[0].name, "Hillside Athena 42");
  assert.equal(directory.search("campbell clinic").length, 0, "the new list replaces the old one");
  works = false;
  assert.equal(await check(), false);
  assert.equal(directory.search("lakeview epic 7")[0].name, "Lakeview Epic 7", "a failed update keeps the list already here");

  const weekly = directory.keepFresh(folder, { wait: never, every: never, update: () => { calls++; return Promise.reject(Error("not due")); } });
  assert.equal(await weekly(), false);
  assert.equal(calls, 2, "a list from today is not downloaded again");
});

test("an athenahealth chart from the shared sign-in is matched to its practice by brand and chart-sharing group", () => {
  const site = (p, b, c) => `https://api.platform.athenahealth.com/${p}/brand/${b}/csg/${c}/fhir/r4`;
  const rows = [["athena", site(7, 1, 21), "River Clinic", "TN", []], ["athena", site(8, 1, 1), "Hill Clinic", "TN", []],
    ["athena", site(8, 2, 5), "Lake Clinic", "TN", []], ["epic", "https://epic.example/R4", "Seven", "WI", []]];
  assert.equal(directory.athenaPractice({ practice: "7" }, rows).issuer, site(7, 1, 21));
  assert.equal(directory.athenaPractice({ practice: "8", brands: ["2"], groups: ["5"] }, rows).name, "Lake Clinic");
  assert.equal(directory.athenaPractice({ practice: "8", groups: ["1"] }, rows).name, "Hill Clinic");
  // Brand 0 says nothing. Two places are left, so neither is guessed.
  assert.equal(directory.athenaPractice({ practice: "8", brands: ["0"] }, rows), null);
  assert.equal(directory.athenaPractice({ practice: "9" }, rows), null);
  // The Epic search lists only places on Epic.
  const listed = directory.index(rows);
  assert.deepEqual(directory.search("seven", listed, 20, "epic").map(({ name }) => name), ["Seven"]);
  assert.deepEqual(directory.search("river clinic", listed, 20, "epic"), []);
  assert.equal(directory.search("river clinic", listed).length, 1);
  // The shipped list holds Campbell Clinic under practice 1366.
  assert.deepEqual(directory.athenaPractice({ practice: "1366", brands: ["1"], groups: ["21"] }),
    { name: "Campbell Clinic", vendor: "athenahealth", platform: "athena", issuer: vendors.athena.issuer });
});

test("the health system list groups a vendor's locations by sign-in and finds them by name or city", () => {
  const epic = directory.epicRows({ entry: [
    { fullUrl: "urn:a", resource: { resourceType: "Organization", name: "North Health", address: [{ state: "WI" }], endpoint: [{ reference: "urn:e" }] } },
    { fullUrl: "urn:b", resource: { resourceType: "Organization", name: "Insurer", type: [{ coding: [{ code: "pay" }] }], endpoint: [{ reference: "urn:e" }] } },
    { fullUrl: "urn:c", resource: { resourceType: "Organization", name: "EAST CLINIC", partOf: { reference: "urn:a" }, address: [{ city: "MADISON", state: "WI" }] } },
    { fullUrl: "urn:e", resource: { resourceType: "Endpoint", status: "active", address: "https://north.example/R4/" } },
  ] });
  assert.deepEqual(epic, [["epic", "https://north.example/R4", "North Health", "WI", [["East Clinic", "Madison, WI"]]]]);
  const practice = "https://api.platform.athenahealth.com/77/brand/1/csg/21/fhir/r4";
  const location = (name, city) => ({ resource: { resourceType: "Organization", name, address: [{ city, state: "TN" }], endpoint: [{ reference: "Endpoint/shared" }, { reference: "Endpoint/own" }] } });
  const athena = directory.athenaRows({ entry: [
    { resource: { resourceType: "Endpoint", id: "shared", status: "active", address: "https://api.platform.athenahealth.com/fhir/r4" } },
    { resource: { resourceType: "Endpoint", id: "own", status: "active", address: practice } },
    location("T1 RIVER CLINIC OXFORD", "OXFORD"), location("RIVER CLINIC ARLINGTON", "ARLINGTON"), location("RIVER CLINIC", "MEMPHIS"),
  ] });
  assert.equal(athena.length, 1);
  assert.deepEqual(athena[0].slice(0, 4), ["athena", practice, "River Clinic", "TN"]);
  // A shared piece of longer names is a name only when it is whole.
  assert.deepEqual([["New Ways of Ohio", "Delta of Ohio"], ["Pine Care at Elm", "Pine Care at Oak"], ["Bones at North Clinic East", "Skin at North Clinic West"]].map(directory.sharedName), ["New Ways of Ohio", "Pine Care", "North Clinic"]);
  const rows = directory.index([...epic, ...athena]);
  const names = (query) => directory.search(query, rows).map(({ name, match }) => [name, match]);
  assert.deepEqual(names("north madison"), [["North Health", undefined]]);
  assert.deepEqual(names("river oxford"), [["River Clinic", "T1 River Clinic Oxford · Oxford, TN"]]);
  assert.deepEqual(names("madison"), [["North Health", undefined]]);
  assert.deepEqual(names("orth"), [], "a word matches from its start");
  assert.deepEqual(names("n"), []);
  const spread = [["epic", "https://spread.example", "Spread", "TN, MS", [["Spread East", "MEMPHIS, TN"], ["Spread West", "Oxford, MS"]]],
    ["epic", "https://one.example", "One", "TN", [["A", "Memphis, TN"], ["B", "Memphis, TN"], ["C", "Oxford, MS"]]]];
  assert.equal(directory.whereabouts({ issuer: "https://spread.example" }, [], spread), "TN, MS");
  assert.equal(directory.whereabouts({ issuer: "https://spread.example" }, ["Spread East", "SPREAD EAST", "Spread West"], spread), "Memphis, TN");
  assert.equal(directory.whereabouts({ issuer: "https://one.example" }, [], spread), "Memphis, TN");
  assert.equal(directory.whereabouts({ issuer: "https://unknown.example" }, [], spread), "");
  const shared = [...spread, ["epic", "https://one.example", "Two", "WI", [["D", "Madison, WI"]]]];
  assert.equal(directory.whereabouts({ issuer: "https://one.example", name: "Two" }, [], shared), "Madison, WI");
  assert.equal(directory.whereabouts({ issuer: "https://one.example", name: "Other" }, [], shared), "");
  assert.equal(directory.whereabouts({ name: "two" }, [], shared), "Madison, WI", "a place typed in by hand");
  assert.equal(directory.whereabouts({ name: "Tw" }, [], shared), "");
  const [found] = directory.search("river clinic", rows);
  assert.equal(directory.choose(found.id, found.name, rows).issuer, practice);
  assert.throws(() => directory.choose(found.id, "North Health", rows), /from the list/);
});

test("the shipped list holds both vendors and only secure addresses", () => {
  for (const [query, vendor, issuer] of [["UW Health", "Epic", vendors.epic.issuer], ["Campbell Clinic Oxford", "athenahealth", vendors.athena.issuer]]) {
    const [found] = directory.search(query), chosen = directory.choose(found.id, found.name);
    assert.deepEqual([chosen.vendor, chosen.issuer], [vendor, issuer]);
  }
});
