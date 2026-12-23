// The records folder the patient can ask for: what it holds, and how it keeps what they wrote in it.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as vault from "./vault.mjs";

// A small history: two hospitals that both wrote down one problem, a report with its result, a loose result, the vendor's test patient.
function vaultHistory() {
  const raw = (resourceType) => ({ resourceType });
  const nodes = [
    { id: "a/Encounter/1", kind: "visit", source: "a", title: "Office Visit", date: "2024-03-02", specialty: "Orthopaedic Surgery", clinicians: ["Dana Reyes, MD"], reasons: ["Hip pain"], resourceType: "Encounter" },
    { id: "a/DocumentReference/1", kind: "document", source: "a", title: "Progress Note", date: "2024-03-02", author: "Dana Reyes, MD", text: "", resourceType: "DocumentReference", encounterReferences: [{ id: "a/Encounter/1", display: "" }] },
    { id: "a/DiagnosticReport/1", kind: "test", reportType: "report", source: "a", title: "Iron Panel", date: "2024-03-03", text: "", resourceType: "DiagnosticReport", resultReferences: [{ id: "a/Observation/1", display: "Ferritin" }] },
    { id: "a/Observation/1", kind: "test", source: "a", title: "Ferritin", date: "2024-03-03", text: "9 ng/mL", resourceType: "Observation", facts: [["Result", ["9 ng/mL"]], ["Usual range", ["15 to 150 ng/mL"]], ["Lab’s flag", ["Low"]]] },
    { id: "a/Observation/2", kind: "test", source: "a", title: "Pulse", date: "2024-05-01", text: "61/min", resourceType: "Observation" },
    { id: "a/Condition/1", kind: "condition", source: "a", title: "Hip pain", date: "2024-03-02", text: "", resourceType: "Condition" },
    { id: "b/Condition/1", kind: "condition", source: "b", title: "Hip Pain", date: "2021-01-05", text: "", resourceType: "Condition" },
    { id: "t/Condition/1", kind: "condition", source: "t", title: "Made up illness", date: "2021-01-05", text: "", resourceType: "Condition" },
  ];
  const sources = { a: { name: "North Clinic" }, b: { name: "South Hospital" }, t: { name: "Vendor", sandbox: true } };
  const page = "<html><head><style>p{}</style></head><body><p>Seen for <b>hip</b> pain.</p><ul><li>Rest</li></ul><table><tr><th>Test</th><th>Side</th></tr><tr><td>FADIR</td><td>Left</td></tr></table><img src=x onerror=alert(1)> ![x](http://tracker.example/p.png)</body></html>";
  const db = { patient: "Sam Vale", sources, edges: [], nodes: nodes.map((n) => ({ ...n, raw: raw(n.resourceType), ...(n.kind === "document" ? { attachments: [{ contentType: "text/html", available: true, data: Buffer.from(page).toString("base64") }] } : {}) })) };
  return { view: { patient: "Sam Vale", sources, nodes, edges: [], visitStories: {} }, db };
}
const vaultPlan = ({ view, db }) => vault.plan(view, db, { files: { has: () => false } });

test("the records folder holds every real record, gives each the same header, and leaves out the vendor's test patient", () => {
  const history = vaultHistory(), { files, home } = vaultPlan(history), all = [...files.values()], at = (file) => all.find((f) => f.path === file)?.body;
  for (const n of history.view.nodes) assert.equal(home.has(n.id), n.source !== "t", n.id);
  for (const file of home.values()) assert.ok(at(file), file);
  assert.ok(!JSON.stringify(all).includes("Made up illness"));
  const visit = at("records/orthopedics/2024.03.02 dana reyes @ north clinic/2024.03.02 dana reyes @ north clinic.md");
  assert.deepEqual(visit.split("---")[1].match(/^[a-z ]+(?=:)/gm), ["date", "type", "health system", "clinician", "specialty", "linked records", "source", "aliases"]);
  assert.match(visit, /conditions\/hip pain/);
  // One problem that two hospitals wrote down is one file, with both of them in it.
  const problem = at("conditions/hip pain.md");
  assert.match(problem, /North Clinic/);
  assert.match(problem, /South Hospital/);
  assert.match(at(home.get("a/Observation/1")), /\| Mar 3, 2024 \| Ferritin \| 9 ng\/mL \| 15 to 150 ng\/mL \| Low \|/);
  assert.equal(home.get("a/Observation/2"), "lists/measurements.md");
});

test("a hospital's note becomes plain words that cannot run or load anything", () => {
  const { files, home } = vaultPlan(vaultHistory()), note = [...files.values()].find((f) => f.path === home.get("a/DocumentReference/1")).body;
  assert.match(note, /Seen for hip pain\./);
  assert.match(note, /^- Rest$/m);
  assert.match(note, /\| Test \| Side \|\n\| --- \| --- \|\n\| FADIR \| Left \|/);
  assert.doesNotMatch(note, /<img|onerror|(?<!\\)\[x\]/);
});

test("the records folder keeps what the patient wrote, follows moved files and never touches files it did not make", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "vault-"));
  try {
    const history = vaultHistory(), file = (relative) => path.join(folder, relative), text = (relative) => readFile(file(relative), "utf8");
    await (await import("node:fs/promises")).mkdir(file("conditions"), { recursive: true });
    await writeFile(file("conditions/hip pain.md"), "mine");
    assert.equal(vault.sync(folder, vaultPlan(history)).yours, 0);
    assert.equal(await text("conditions/hip pain.md"), "mine");
    assert.match(await text("conditions/hip pain (2).md"), /South Hospital/);
    assert.equal(vault.sync(folder, vaultPlan(history)).written, 0);

    // Words under My Notes stay when the record itself changes. A file changed above them is left as it is.
    const report = "records/test results/2024.03.03 iron panel @ north clinic.md", clinician = "clinicians/dana reyes.md";
    await writeFile(file(report), (await text(report)) + "Ask about iron tablets.\n");
    await writeFile(file(clinician), (await text(clinician)).replace("## Records", "Great listener\n\n## Records"));
    history.view.nodes[3].text = "11 ng/mL";
    history.view.nodes[3].facts[0][1] = ["11 ng/mL"];
    vault.sync(folder, vaultPlan(history));
    assert.match(await text(report), /11 ng\/mL[\s\S]*## My Notes\s+Ask about iron tablets\./);
    assert.match(await text(clinician), /Great listener/);

    // A moved file is followed, and links go to where it is now. A deleted one stays deleted.
    const fs = await import("node:fs/promises");
    await fs.mkdir(file("sorted"));
    await fs.rename(file(report), file("sorted/2024.03.03 iron panel @ north clinic.md"));
    await rm(file("lists/measurements.md"));
    vault.sync(folder, vaultPlan(history));
    assert.ok(!existsSync(file(report)) && !existsSync(file("lists/measurements.md")));
    assert.match(await text("health systems/north clinic.md"), /\[\[sorted\/2024\.03\.03 iron panel/);
    assert.match(await text("sorted/2024.03.03 iron panel @ north clinic.md"), /Ask about iron tablets/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("two records with one name can trade places without losing the patient's notes", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "vault-"));
  try {
    const note = (id, words) => ({ id, kind: "document", source: "a", title: "Progress Note", date: "2024-01-01", author: "", text: words, resourceType: "DocumentReference" });
    const planOf = (nodes) => vaultPlan({ view: { patient: "", sources: { a: { name: "North Clinic" } }, nodes, edges: [] }, db: { nodes, edges: [] } });
    const first = "records/notes/2024.01.01 progress note @ north clinic", read = (name) => readFile(path.join(folder, name), "utf8");
    vault.sync(folder, planOf([note("one", "First words"), note("two", "Second words")]));
    await writeFile(path.join(folder, first + " (2).md"), (await read(first + " (2).md")) + "About the second.\n");
    vault.sync(folder, planOf([note("new", "New words"), note("one", "First words"), note("two", "Second words")]));
    assert.match(await read(first + ".md"), /New words/);
    assert.match(await read(first + " (2).md"), /First words/);
    assert.match(await read(first + " (3).md"), /Second words[\s\S]*About the second\./);
    assert.doesNotMatch(await read(first + " (2).md"), /About the second/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
