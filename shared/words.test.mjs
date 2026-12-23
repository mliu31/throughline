// Tests how a record reads in people's words: titles, names, visit and medicine names, missing reasons,
// and paper records laid out as their document.
import test from "node:test";
import assert from "node:assert/strict";

test("cut words never end on a short form", async () => {
  const { shorten } = await import("./words.js");
  assert.equal(shorten("Avoid the things that hurt it e.g. running", 35), "Avoid the things that hurt it…");
});

test("a medicine or vaccine goes by the name a person would use", async () => {
  const { medicineName } = await import("./words.js");
  assert.deepEqual(["Influenza, Injectable, Quadrivalent", "COVID-19, mRNA, LNP-S, 50 mcg/0.5 mL dose", "Tdap", "Hepatitis B vaccine, adult", "Pneumococcal polysaccharide PPV23"].map((title) => medicineName(title, true)),
    ["Influenza Vaccine", "COVID-19 Vaccine", "Tdap Vaccine", "Hepatitis B Vaccine", "Pneumococcal Vaccine"]);
  assert.equal(medicineName("Boostrix Tdap 2.5 Lf unit-8 mcg-5 Lf/0.5 mL intramuscular syringe"), "Boostrix Tdap Vaccine");
  assert.equal(medicineName("Adacel (Tdap Adolesn/Adult)(PF)2 Lf-(2.5-5-3-5)-5 Lf/0.5 mL IM syringe"), "Adacel Vaccine");
  assert.deepEqual(["SERTRALINE 100 MG", "Sertraline 100 Mg", "aspirin 81 mg tablet,delayed release"].map((title) => medicineName(title)), ["Sertraline 100 mg", "Sertraline 100 mg", "Aspirin 81 mg Tablet, Delayed Release"]);
  assert.equal(medicineName("hydrocodone 5 mg-acetaminophen 325 mg tablet"), "Hydrocodone 5 mg-Acetaminophen 325 mg Tablet", "two strengths can be two drugs, and neither is dropped");
});

test("a visit is called what it was for, never its slot on a schedule", async () => {
  const { onlyVisitKind, placeName, visitTitle } = await import("./words.js");
  assert.equal(visitTitle({ title: "FOLLOW UP 15", reasons: ["knee pain", "asthma"] }), "Knee Pain and Asthma");
  assert.equal(visitTitle({ title: "OFFICE/ OUTPATIENTVISIT EST MOD-HIGH", found: ["Asthma"] }), "Asthma");
  assert.equal(visitTitle({ title: "ESTABLISHED PATIENT 30", found: ["Asthma", "Acne", "Gout"] }), "Office Visit", "one of three would pass for all of them");
  assert.equal(visitTitle({ title: "Outpatient", types: ["Hospital Encounter", "X-Ray Exam"] }), "X-Ray Exam");
  assert.deepEqual(["FOLLOW UP 15", "Indirect encounter", "PROCEDURE 15", "Hospital Encounter"].map((title) => visitTitle({ title })), ["Follow-Up Visit", "Phone or Online Visit", "Procedure", "Hospital Visit"]);
  assert.deepEqual(["Surgery", "Annual Physical"].map((title) => visitTitle({ title, reasons: ["Cough"] })), ["Surgery", "Annual Physical"], "a name of its own is kept");
  assert.deepEqual(["Surgery", "Patient", "12", ""].map(onlyVisitKind), [false, true, false, false]);
  assert.deepEqual(["Upmc", "UCSF", "FitLab", "Arch"].map(placeName), ["UPMC", "UCSF", "FitLab", "Arch"]);
});

test("UP sent in capitals is a word, not an abbreviation", async () => {
  const { recordTitle } = await import("./words.js");
  assert.deepEqual(["FOLLOW UP 15", "WELL CHILD CHECK UP"].map(recordTitle), ["Follow Up 15", "Well Child Check Up"]);
});

test("why something is missing is said in plain words, never as a status code", async () => {
  const { refusal } = await import("./words.js");
  const plain = { "0 retrieved · incomplete (500)": "The portal had a problem sending this. Refresh to try again.", "1 of 2 retrieved · incomplete (403)": "The portal didn’t allow it.",
    "1 of 9 retrieved · incomplete (503, 404, 502)": "The portal had a problem sending this. The portal couldn’t find it. Refresh to try again.", "3 retrieved · incomplete (read error)": "The portal’s answer couldn’t be read. Refresh to try again.",
    "3 retrieved · incomplete (2 not read: no clear patient)": "2 records didn’t say whose they are, so they were left out.", "Attachment returned HTTP 400: Transient processing issues. (code 59168)": "The portal had a problem sending this. Refresh to try again.",
    "Attachment returned HTTP 400": "The portal turned down the request.", "Not received": "Not received." };
  for (const [from, to] of Object.entries(plain)) assert.equal(refusal(from), to, from);
});

test("records reach the patient in people's words, whatever system sent them", async () => {
  const { present, plainText, recordTitle, titleCase, personName } = await import("./words.js");
  // Titles: capitals, lower case and stray colons even out; abbreviations, units and codes stay as written.
  assert.equal(recordTitle("TRANSTHORACIC ECHO (TTE) COMPLETE"), "Transthoracic Echo (TTE) Complete");
  assert.equal(recordTitle("CT ABDOMEN W CONTRAST"), "CT Abdomen W Contrast");
  assert.equal(recordTitle("END-DIASTOLIC VOLUME"), "End-Diastolic Volume");
  assert.equal(recordTitle("ibuprofen 800 mg tablet"), "Ibuprofen 800 mg Tablet");
  assert.equal(recordTitle("Genotype:"), "Genotype");
  assert.equal(titleCase("Visits and notes"), "Visits and Notes");
  assert.equal(titleCase("UW Health"), "UW Health");
  assert.equal(titleCase("mhmc"), "MHMC");
  assert.equal(recordTitle("Mhmc"), "MHMC");
  assert.equal(recordTitle("Dr. Smith's Rhythm Notes"), "Dr. Smith's Rhythm Notes");
  // Only a person is a who.
  for (const role of ["Physician", "Physician (participation)", "Clinical record", "Practitioner/a-80000.Provider-42", "Organization/a-1.Org-ATHENA"]) assert.equal(personName(role), "");
  assert.equal(personName("Robert Z (author)"), "Robert Z");
  // A medicine: directions kept, the pharmacy in one line, how it was keyed in left out, an error status said plainly.
  const medicine = present({ resourceType: "MedicationRequest", title: "metformin 1,000 mg tablet", author: "Clinical record",
    text: "Take 1 tablet twice a day. · (Pharmacy Name) CVS/Pharmacy #8436 · (Pharmacy Address) 27310 Baseline St · (Pharmacy City) Highland · (Pharmacy Fax) 9098624497 · (Ordering Mode) PRESCRIBE · (Order Type) PRESCRIPTION",
    facts: [["Directions", ["Take 1 tablet twice a day."]], ["When", ["2021-05-18"]], ["Who", []], ["Status", ["entered-in-error"]]] });
  assert.equal(medicine.title, "Metformin 1,000 mg Tablet");
  assert.equal(medicine.text, "Entered in error · Take 1 tablet twice a day.");
  assert.equal(medicine.author, "");
  assert.deepEqual(medicine.facts, [["Directions", ["Take 1 tablet twice a day."]], ["Status", ["Entered in error"]], ["Pharmacy", ["CVS/Pharmacy #8436, 27310 Baseline St, Highland"]]]);
  // A record is dated by when it was true. That one date is its header, not a row.
  assert.equal(medicine.date, "2021-05-18");
  assert.equal(present({ title: "Smoking History", date: "2026-12-11", facts: [["When", ["2026-12-12"]]] }).date, "2026-12-12");
  // Scanner set names and places sent in capitals read as words; a title that names the kind of scan says it once.
  const { names, onlyVisitKind } = await import("./words.js");
  assert.deepEqual(["Outpatient", "Office Visit", "Hospital Encounter", "Orthopedic Clinic Visit", "Surgery", ""].map(onlyVisitKind), [true, true, true, false, false, false]);
  assert.deepEqual(["HIP Frog LEG", "Axial T2 FAT SAT", "Coronal T1 TSE"].map((await import("./words.js")).scanSet), ["Hip Frog Leg", "Axial T2 Fat-suppressed", "Coronal T1"]);
  assert.equal((await import("./words.js")).placeName("UW HEALTH - LAKE STREET CLINIC"), "UW Health – Lake Street Clinic");
  assert.ok(names("X-Ray Right Knee", "X-ray"));
  // A card's words are cut at a sentence, a clause or a space, never inside a word.
  const { shorten } = await import("./words.js");
  assert.equal(shorten("Please bring any insurance information and a copayment if required by your insurance plan.", 64), "Please bring any insurance information and a copayment if…");
  assert.equal(shorten("Take 1 tablet each day, starting May 28, 2019, until May 27, 2020", 50), "Take 1 tablet each day, starting May 28, 2019…");
  assert.equal(shorten("Short", 64), "Short");
  assert.equal(shorten("Take 1 tablet by mouth 1 (one) time each day, starting May 28, 2019, until May 27, 2020", 64), "Take 1 tablet by mouth 1 (one) time each day…");
  // A role code in brackets, a role or a department alone is no one's name.
  for (const role of ["Physician (losauthorizingphysician)", "Np (referrer)", "Imaging", "Nutrition"]) assert.equal(personName(role), "");
  // A note sent as a web page and as rich text is one note, and its words are on the record: nothing more to open.
  // A PDF is the original as printed, so it stays.
  const { documents } = await import("./words.js");
  assert.deepEqual(documents([{ title: "Clinical document", contentType: "text/html", available: true }, { title: "Clinical document", contentType: "text/rtf", available: true }]), []);
  assert.deepEqual(documents([{ title: "Clinical document", contentType: "application/pdf", available: true }]), [{ i: 0, label: "Open the Document" }]);
  // A scanner's names for its image sets, and a place, in words.
  const { scanSet, placeName } = await import("./words.js");
  assert.deepEqual(["T2 AXIAL OBL", "L-SPINE AP STANDING", "3pl Loc"].map(scanSet), ["T2 Axial Oblique", "L-Spine Front to back Standing", "Three-plane Localizer"]);
  assert.equal(placeName("UW health - lake street clinic"), "UW Health – Lake Street Clinic");
  // A visit's type that only repeats its title goes; a billing prefix goes. A beginning on the record's own date goes.
  assert.deepEqual(present({ title: "Office Visit", facts: [["Type", ["Office Visit", "PR office outpatient visit 5 minutes"]]] }).facts, [["Type", ["Office outpatient visit 5 minutes"]]]);
  assert.deepEqual(present({ resourceType: "Condition", title: "Diabetes", date: "2021-06-02", facts: [["When", ["2021-06-02"]]] }).facts, []);
  // A person is "Dr." unless the letters after their name say otherwise, and those letters are not said twice.
  const { personTitle } = await import("./words.js");
  assert.deepEqual(["Irene Medina, MD", "Sam Lee RN", "Pat Kim, FNP-C", "Jo Ann Smith, PA-C", "Alex Doe, MD, PhD", "Robert Z", "Mary Lou Do"].map(personTitle), [
    { title: "Dr.", name: "Irene Medina" }, { title: "Nurse", name: "Sam Lee" }, { title: "Nurse Practitioner", name: "Pat Kim" },
    { title: "Physician Assistant", name: "Jo Ann Smith" }, { title: "Dr.", name: "Alex Doe" }, { title: "Dr.", name: "Robert Z" }, { title: "Dr.", name: "Mary Lou Do" }]);
  assert.deepEqual(["Dr. Ana Ruiz", "Nurse Sam Lee"].map(personTitle), [{ title: "Dr.", name: "Ana Ruiz" }, { title: "Nurse", name: "Sam Lee" }]);
  // Shown as one name, the way a patient says it.
  const { personShown } = await import("./words.js");
  assert.deepEqual(["Megan Jones", "Irene Medina, MD", "Dr. Ana Ruiz", "Sam Lee, RN"].map(personShown), ["Dr. Megan Jones", "Dr. Irene Medina", "Dr. Ana Ruiz", "Sam Lee, RN"]);
  assert.equal(personShown("STANFORD NEURO OPTHALMOLOGY DEPT"), "Stanford Neuro Opthalmology Dept");
  assert.equal(personShown("THE IMAGING CENTER AT CEDAR HOLLOW"), "The Imaging Center at Cedar Hollow");
  // What the patient reported is theirs: it says "You", never "Dr.".
  assert.equal(personShown("Lopez, Camila Maria", "Camila Maria Lopez"), "You");
  // An allergy's date is when it began.
  assert.deepEqual(present({ resourceType: "AllergyIntolerance", title: "Allergy · Peanut", facts: [["When", ["2013-06-04"]]] }).facts, [["Since", ["2013-06-04"]]]);
  // Epic's directions: dates in words, the order class dropped.
  assert.equal(plainText("Take 1 tablet each day., Starting Tue 5/28/2019, Until Wed 5/27/2020, Normal"), "Take 1 tablet each day, starting May 28, 2019, until May 27, 2020");
  // Other systems' fields say the same things the same way. Directions in capitals read as a sentence; clinic codes go.
  assert.equal(plainText("(Sig) INJECT 0.5 MILLILITER ONCE · (Perform Date) 2022-02-28 · (Vfc Status) V00 · (Start Date) 2021-03-17"), "Inject 0.5 milliliter once · Started Mar 17, 2021");
  // Names sent in capitals read as names, with their letters after them.
  assert.equal(plainText("IRENE MEDINA , MD · Other"), "Irene Medina, MD");
  assert.equal(plainText("JULES STEIN EYE INSTITUTE"), "Jules Stein Eye Institute");
  assert.equal(recordTitle("drospirenone-ethinyl estradiol 3-0.02 MG per tablet"), "Drospirenone-ethinyl estradiol 3-0.02 mg per tablet");
  // A line wrapped in the middle of a sentence joins the next.
  assert.equal(present({ title: "Narrative", text: "Patient presents with history of chest pain. No rib fractures or lesions\nFound in the left lung." }).text,
    "Patient presents with history of chest pain. No rib fractures or lesions found in the left lung.");
  // A blood pressure is one reading, in its usual units.
  const pressure = present({ resourceType: "Observation", title: "Blood Pressure", text: "Systolic blood pressure 118 mm[Hg] · Diastolic blood pressure 76 mm[Hg]",
    facts: [["Systolic blood pressure", ["118 mm[Hg]"]], ["Diastolic blood pressure", ["76 mm[Hg]"]], ["Status", ["final"]]] });
  assert.equal(pressure.text, "118/76 mmHg");
  assert.deepEqual(pressure.facts, [["Result", ["118/76 mmHg"]]]);
  // An allergy's title is the thing itself; "not on file" means none are known. Codes and routine statuses go.
  assert.equal(present({ resourceType: "AllergyIntolerance", title: "Allergy · lisinopril", text: "49727002 · Active" }).title, "Lisinopril");
  assert.equal(present({ resourceType: "AllergyIntolerance", title: "Allergy · lisinopril", text: "49727002 · Active" }).text, "");
  assert.equal(present({ resourceType: "AllergyIntolerance", title: "Allergy · Not on File", text: "Active" }).title, "No Known Allergies");
  assert.equal(present({ resourceType: "CarePlan", title: "Care Plan created on 09-13-2021", text: "Care Plan created on 09-13-2021" }).title, "Care Plan");
  // A genetic result names its parts in words and keeps its codes exactly.
  const gene = present({ resourceType: "Observation", title: "Variant Assessment", text: "Detected · gene-studied A1CF · dna-chg c.1249C>T · variation-code NM_000249(A1CF):c.1249C>T",
    facts: [["gene-studied", ["A1CF"]], ["sample-allelic-frequency", ["0.02"]], ["variant-inheritance", ["Maternal"]]] });
  assert.equal(gene.text, "Detected · Gene: A1CF · DNA change: c.1249C>T · Variant: NM_000249(A1CF):c.1249C>T");
  assert.deepEqual(gene.facts.map(([name]) => name), ["Gene", "Allele frequency", "Inheritance"]);
  // Findings sent in capitals read as sentences, and a heading the next finding spells out is dropped.
  assert.equal(present({ title: "Myocardial Finding", text: "LEFT VENTRICLE FINDINGS: END-DIASTOLIC VOLUME · END-DIASTOLIC VOLUME: MILD INCREASE" }).text, "End-diastolic volume: Mild increase");
  // A care team is what each person does, beside who does it, and is titled by the team's name.
  const team = present({ resourceType: "CareTeam", title: "Care Team", text: "Family Medicine\nIRENE MEDINA , MD · Primary Care Provider\nMercy Eye Care · Ophthalmologist\nMelissa Mayberry MD · Ophthalmologist", facts: [] });
  assert.equal(team.title, "Family Medicine");
  assert.deepEqual(team.facts, [["Primary Care Provider", ["Dr. Irene Medina"]], ["Ophthalmologist", ["Mercy Eye Care", "Dr. Melissa Mayberry"]]]);
  // How to take a medicine is a Directions row, whichever system sent it.
  assert.deepEqual(present({ resourceType: "MedicationRequest", title: "Boostrix", text: "(Sig) INJECT 0.5 MILLILITER ONCE", facts: [] }).facts, [["Directions", ["Inject 0.5 milliliter once"]]]);
  assert.deepEqual(present({ resourceType: "Immunization", title: "Tdap", text: "not-done · (Sig) INJECT 0.5 MILLILITER ONCE", facts: [] }).facts, [["Directions", ["Inject 0.5 milliliter once"]]]);
  // A visit's type is the kind of visit; another value names what it was for.
  assert.deepEqual(present({ resourceType: "Encounter", title: "Outpatient", text: "", facts: [["Type", ["Hospital Encounter", "Transthoracic Echocardiogram Complete"]]] }).facts,
    [["Type", ["Hospital Encounter"]], ["Why", ["Transthoracic Echocardiogram Complete"]]]);
  // A group that only names its members says nothing.
  assert.equal(present({ title: "Genomic Results Group", text: "Variant · Diagnostic Implication", facts: [], siblings: new Set(["variant", "diagnostic implication"]) }).text, "");
  // A record dated only in its title takes that date.
  assert.equal(present({ resourceType: "CarePlan", title: "Care Plan created on 09-13-2021", facts: [] }).date, "2021-09-13");
  // A note keeps its lines.
  assert.equal(present({ title: "Narrative", text: "· Ejection fraction is normal.\r\n· Septal wall has abnormal motion." }).text, "Ejection fraction is normal.\nSeptal wall has abnormal motion.");
  // Appointment statuses: one that happened goes without saying, a missed one is said.
  assert.equal(plainText("arrived · Bring your insurance card."), "Bring your insurance card.");
  assert.equal(plainText("noshow"), "Missed");
  // A result that is only the title is not said twice.
  assert.equal(present({ title: "Hemoglobin A1c", text: "Hemoglobin A1c" }).text, "");
});

test("a paper record reads as its document, whatever hospital printed it", async () => {
  const { paperDocument } = await import("./words.js");
  const text = [
    "Patient Portal - Visit Summary    https://portal.example.org/visits/123",
    "Name: Robin Sample | DOB: 01/02/1990 | MRN: 12345 | PCP: JANE DOE, MD | Legal Name: Robin",
    "Sample",
    "Office Visit - Jan 2, 2024",
    "Notes from Care Team",
    "",
    "CHIEF COMPLAINT: Right knee pain",
    "HISTORY OF PRESENT ILLNESS: Robin is a 34 y.o. who comes in today for right knee pain that began",
    "after a fall while hiking last month. No swelling. No treatments tried so far at this point.",
    "",
    "PAST MEDICAL HX:",
    "History reviewed. No pertinent past medical history.",
    "",
    "Tobacco Use",
    "• Smoking status:    Never",
    "• Smokeless    Never",
    "tobacco:",
    "Occupational History",
    "• Not on file",
    "Anxious or    Never",
    "Depressed",
    "Physical score    41.3",
    "(range 10-70)",
    "Returned to previous work Yes",
    "1 of 2    3/9/2026, 8:15 PM",
    "Patient Portal - Visit Summary    https://portal.example.org/visits/123",
    "ROS:",
    "GI: denies abdominal pain, nausea, vomiting",
    "1/1/2024",
    "Intake Form, About You",
    "Pain today    3",
    "PHYSICAL EXAM: Robin is a well appearing adult in no distress",
    "Musculoskeletal: RLE",
    "• Inspection: No swelling",
    "• Palpation: Tender at the joint line",
    "PLAN:",
    "-Rest and ice for two weeks, then return to clinic if the pain is still there at that time and",
    "not improving.",
    "• Follow up after MRI .",
    "Jamie Doe, PA-C",
    "Department of Orthopaedics",
    "Phone: (555) 555-0100| Fax: (555) 555-0101|",
    "Portal® licensed from Example Systems© 1999 - 2026",
  ].join("\n");
  const blocks = paperDocument(text), all = JSON.stringify(blocks);
  // The page around the words, and the patient's own name and numbers, are left out.
  for (const gone of ["https://", "Robin Sample", "12345", "1 of 2", "licensed", "Not on file", "Occupational History"]) assert.ok(!all.includes(gone), gone);
  const rows = Object.fromEntries(blocks.filter((block) => block.type === "rows").flatMap((block) => block.rows));
  assert.equal(rows["Chief Complaint"], "Right knee pain");
  assert.equal(rows["Smoking status"], "Never");
  // A label or value that wrapped onto the next line is put back together.
  assert.equal(rows["Smokeless tobacco"], "Never");
  assert.equal(rows["Anxious or Depressed"], "Never");
  assert.equal(rows["Physical score"], "41.3 (range 10-70)");
  assert.equal(rows["Returned to previous work"], "Yes");
  assert.equal(rows.GI, "Denies abdominal pain, nausea, vomiting");
  assert.equal(rows.Phone, "(555) 555-0100");
  // A heading with a sentence after it heads a paragraph, and short-forms are said in words.
  const at = (heading) => blocks[blocks.findIndex((block) => block.type === "heading" && block.text === heading) + 1];
  assert.match(at("History of Present Illness").text, /^Robin is a 34 y\.o\. .* last month\. No swelling\./);
  assert.equal(at("Past Medical History").text, "History reviewed. No pertinent past medical history.");
  assert.ok(blocks.some((block) => block.type === "heading" && block.text === "Review of Systems"));
  assert.deepEqual(at("Plan").items, ["Rest and ice for two weeks, then return to clinic if the pain is still there at that time and not improving.", "Follow up after MRI."]);
  assert.deepEqual(blocks.find((block) => block.type === "lines").lines, ["Jamie Doe, PA-C", "Department of Orthopaedics"]);
  // The page's own opening lines (the visit, the portal's section) repeat the popup's header, so the record starts at its first answer.
  assert.deepEqual(blocks[0].rows?.[0]?.slice(0, 2), ["Chief Complaint", "Right knee pain"]);
  // A date on its own line starts its own part, named by the line under it.
  assert.equal(at("Intake Form, About You").text, "Jan 1, 2024");
  // Bulleted findings under a plain row sit under it.
  const exam = blocks.find((block) => block.rows?.some(([label]) => label === "Inspection")).rows;
  assert.deepEqual(exam.map(([label, , nested]) => label + (nested ? " (under)" : "")), ["Musculoskeletal", "Inspection (under)", "Palpation (under)"]);
  // What the popup already says (its date, who wrote it) is not said again.
  const signed = paperDocument("DATE OF VISIT: 1/2/2024\nCHIEF COMPLAINT: Knee pain\n\nJamie Doe, PA-C\nDepartment of Orthopaedics\nElectronically signed by Jamie Doe, PA at 1/2/2024 9:00 AM",
    { date: "2024-01-02", author: "Jamie Doe, PA" });
  assert.deepEqual(signed, [{ type: "rows", rows: [["Chief Complaint", "Knee pain"]] }, { type: "sub", text: "Department of Orthopaedics" }].slice(0, 1).concat(signed.slice(1)));
  assert.ok(!JSON.stringify(signed).includes("Jamie Doe") && !JSON.stringify(signed).includes("1/2/2024"));
  // Nothing to read is nothing to lay out.
  assert.deepEqual(paperDocument(""), []);
});
