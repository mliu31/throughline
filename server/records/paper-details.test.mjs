// Tests the fixed rules that find a visit's details in the words of a paper record.

import test from "node:test";
import assert from "node:assert/strict";
import { findDetails } from "./paper-details.mjs";

test("a visit note fills in why the patient went, what was found and what was done", () => {
  let y = 1000;
  const line = (text, gap = 14) => ({ page: 1, y: (y -= gap), size: 10, cells: [{ x: 1, text }] });
  const note = findDetails([line("Lakeside Orthopedics"), line("Date of Service: 03/04/2025"), line("Department: Sports Medicine"), line("Video visit via secure link"),
    line("Chief Complaint: Right knee pain after a fall", 30), line("History: twisted it skiing", 30), line("Assessment", 30), line("Medial meniscus tear, suspected"),
    line("Plan: MRI of the right knee.", 30), line("Physical therapy twice a week.", 13), line("Electronically signed by Ann Lee, MD", 30)], "2026-12-13");
  const values = (choices) => choices.map(({ value }) => value);
  assert.deepEqual([note.complaint, note.diagnosis, note.treatment, note.specialty, note.mode].map(values),
    [["Right knee pain after a fall"], ["Medial meniscus tear, suspected"], ["MRI of the right knee. Physical therapy twice a week."], ["Sports Medicine"], ["Virtual"]]);
  assert.deepEqual(note.where, [{ value: "Lakeside Orthopedics", page: 1, line: "Lakeside Orthopedics", guess: true, unsure: true }], "a name across the top is only a guess");
  assert.deepEqual(note.who, [{ value: "Ann Lee, MD", page: 1, line: "Electronically signed by: Ann Lee, MD" }]);
  // A word in a section that was hard to read marks the whole section, so the form asks.
  const scanned = findDetails([{ page: 1, y: 10, size: 10, scanned: true, cells: [{ x: 1, text: "Diagnosis: Ankle sprian" }], words: [{ text: "Diagnosis:", sure: 95 }, { text: "Ankle", sure: 90 }, { text: "sprian", sure: 52 }] }], "2026-12-13");
  assert.equal(scanned.diagnosis[0].unsure, true);
  assert.deepEqual(findDetails([line("The plan was discussed. Treatment went well."), line("Plan: none")], "2026-12-13").treatment, [], "words in a sentence are not a heading");
});

test("a visit printed from MyChart fills in from its own header and plan", () => {
  let y = 1000, page = 1;
  const line = (text, gap = 14) => ({ page, y: (y -= gap), size: 10, cells: [{ x: 1, text }] });
  const turn = () => { page++; y = 1000; };
  const lines = [line("MyChart - Past Visit Details    https://mychart.example.org/visits?csn=1"), line("Patient: Sample Patient | DOB: 01/02/1990 | Printed from MyChart on 10/17/2026", 30),
    line("Office Visit - May 13, 2026", 30), line("with Physician Ann Le e, MD at North Health 1 Main St Medical Center Orthopedics"), line("Progress Note by Physician Ann Leffe, MD at 05/13/26 0810"),
    line("Encounter Diagnoses"), line("1. Sprain of left"), line("wrist (primary)"), line("2. Wrist pain"),
    line("History of Present Illness", 30), line("Sample is a 30 year old who presents for evaluation of left wrist pain after a fall. It started last week."),
    line("Assessment & Plan", 30), line("Left wrist sprain"), line("Stable joint with tenderness."), line("- Wrist brace for two weeks while"), line("playing sports."),
    line("1 of 2    10/17/2026, 3:27 PM", 30)];
  turn();
  lines.push(line("MyChart - Past Visit Details    https://mychart.example.org/visits?csn=1"), line("- Start hand therapy.", 30), line("Old thumb injury"), line("Healed well."), line("- No more imaging needed."),
    line("Attestation", 30), line("2 of 2    10/17/2026, 3:27 PM", 30));
  const note = findDetails(lines, "2026-12-13"), values = (choices) => choices.map(({ value }) => value);
  assert.deepEqual([note.date, note.who, note.where, note.specialty, note.mode, note.diagnosis].map(values),
    [["2026-05-13"], ["Ann Leffe, MD"], ["North Health 1 Main St Medical Center Orthopedics"], ["Orthopedics"], ["In person"], ["Sprain of left wrist; Wrist pain"]], "the note's author wins over a header that lost letters");
  assert.equal(note.treatment[0].value, "• Wrist brace for two weeks while playing sports.\n• Start hand therapy.\n• No more imaging needed.", "steps run over the page, without a problem's own title or the page footer");
  assert.deepEqual([note.complaint[0].value, note.complaint[0].guess, note.complaint[0].unsure], ["Evaluation of left wrist pain after a fall", true, true], "why the patient went is only a guess here");
});

test("a role of two words before a name is not part of the name", () => {
  const line = (text, y) => ({ page: 1, y, size: 10, cells: [{ x: 1, text }] });
  const note = findDetails([line("Office Visit - May 13, 2026", 100), line("with Physician Assistant Sam Lee, PA at North Clinic", 86), line("Progress Note by Physician Assistant Sam Lee, PA at 05/13/26 0810", 72)], "2026-12-13");
  assert.deepEqual(note.who.map(({ value }) => value), ["Sam Lee, PA"]);
});

test("a prescription is dated by its exam or fitting, never by the day it runs out", () => {
  const line = (text, y) => ({ page: 1, y, size: 10, cells: [{ x: 1, text }] }), days = (...texts) => findDetails(texts.map((text, at) => line(text, 100 - at * 14)), "2026-12-13").date.map(({ value }) => value);
  assert.deepEqual(days("Date of EG Exam: 03/04/2025", "Prescription Expiration Date: 03/04/2026"), ["2025-03-04"]);
  assert.deepEqual(days("Date of CL Fitting: 03/04/2025    CL Prescription Expiration Date: 03/04/2026"), ["2025-03-04"]);
  assert.deepEqual(days("Created Date: 03/04/2025", "Expiry Date: 03/04/2026", "Expires: 03/04/2026"), ["2025-03-04"]);
});

test("a plan whose first step has no space after its dash is still one plan", () => {
  let y = 1000;
  const line = (text, gap = 14) => ({ page: 1, y: (y -= gap), size: 10, cells: [{ x: 1, text }] });
  const lines = [line("PLAN:"), line("-The exam suggests a stress fracture. I suggest an MRI"), line("for further evaluation."), line("- Come back to the clinic after MRI ."),
    line("- Contact us with any other questions."), line("Electronically signed by Sam Lee, PA at 3/4/2025", 30)];
  const plans = findDetails(lines, "2026-12-13").treatment.map(({ value }) => value);
  assert.deepEqual(plans, ["• The exam suggests a stress fracture. I suggest an MRI for further evaluation.\n• Come back to the clinic after MRI.\n• Contact us with any other questions."]);
});

test("an empty label does not take the next label as its value", () => {
  const cells = (...texts) => ({ page: 1, y: 100, size: 10, cells: texts.map((text, at) => ({ x: 1 + at * 200, text })) });
  assert.deepEqual(findDetails([cells("Specialty", "Name LEE, ANN", "Date: 03/04/2025")], "2026-12-13").specialty, [], "a name line beside an empty label is its own label");
  let y = 1000;
  const line = (text, gap = 14) => ({ page: 1, y: (y -= gap), size: 10, cells: [{ x: 1, text }] });
  assert.deepEqual(findDetails([line("Diagnosis:"), line("Comment:"), line("EXAMINATION: wrist, two views")], "2026-12-13").diagnosis, [], "a label the app does not read still ends the one before it");
  assert.deepEqual(findDetails([line("Diagnosis:"), line("Sprain of the left wrist")], "2026-12-13").diagnosis.map(({ value }) => value), ["Sprain of the left wrist"]);
});
