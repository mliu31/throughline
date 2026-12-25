import assert from "node:assert/strict";
import test from "node:test";
import { specialties, specialtyByLetters, specialtyNamed } from "./specialty.js";

test("one kind of care has one name, however a hospital or a sign spells it", () => {
  assert.equal(specialtyNamed("Orthopaedic Surgery"), "Orthopedics");
  assert.equal(specialtyNamed("ORTHOPEDICS"), "Orthopedics");
  assert.equal(specialtyNamed("Sports Medicine"), "Orthopedics");
  assert.equal(specialtyNamed("Oral Surgery"), "Dental");
  assert.equal(specialtyNamed("Pediatric Dentistry"), "Dental");
  assert.equal(specialtyNamed("North Family Dental"), "Dental");
  assert.equal(specialtyNamed("Riverside Eye Care"), "Eye Care");
  assert.equal(specialtyNamed("Vision Therapy Center"), "Eye Care");
  assert.equal(specialtyNamed("OPTOMETRY"), "Eye Care");
  assert.equal(specialtyNamed("PT"), "Physical Therapy");
  assert.equal(specialtyNamed("Northside Physical Therapy"), "Physical Therapy");
  assert.equal(specialtyNamed("The Imaging Center"), "Radiology");
  assert.equal(specialtyNamed("General Surgery"), "Surgery");
  // The first hint that names one wins, and an empty one is passed over.
  assert.equal(specialtyNamed("", undefined, "Office Visit", "Dermatology Associates"), "Dermatology");
  // Every name the form for a visit offers is one of these.
  for (const offered of ["Primary care", "Urgent care", "Emergency", "Orthopedics", "Physical therapy", "Cardiology", "Dermatology", "Neurology", "Gastroenterology", "Women's health", "Pediatrics", "Mental health", "Eye care", "Dental", "Radiology", "Lab"])
    assert.equal(specialtyNamed(offered).toLowerCase(), offered.toLowerCase());
  assert.equal(new Set(specialties.map(([name]) => name)).size, specialties.length);
});

test("words that only look like a kind of care name none", () => {
  for (const words of ["Car Accident", "Student Health", "Resident Physician", "Office Visit", "Follow Up", "General Hospital", "Independent Clinic", "Different Opinion", "Presentation", "Opt Out", "Labrador Clinic", "Entrance B"])
    assert.equal(specialtyNamed(words), "", words);
});

test("the letters after a clinician's name say what they do", () => {
  assert.equal(specialtyByLetters("Sam Lee, DDS"), "Dental");
  assert.equal(specialtyByLetters("Sam Lee, D.M.D."), "Dental");
  assert.equal(specialtyByLetters("Ana Ruiz, OD"), "Eye Care");
  assert.equal(specialtyByLetters("Kim Park, PT, DPT"), "Physical Therapy");
  assert.equal(specialtyByLetters("Kim Park, OTR/L"), "Occupational Therapy");
  assert.equal(specialtyByLetters("Lou Gray, DC"), "Chiropractic");
  // A doctor, a PA or a nurse can be in any kind of care, and letters inside a name are not letters after it.
  for (const name of ["Dr. Megan Jones", "Megan Jones, MD", "Megan Jones, PA", "Megan Jones, NP", "Megan Jones, PhD", "Od Nilsson", "Pt Barnum", ""]) assert.equal(specialtyByLetters(name), "", name);
});
