import { related } from "./public/history.js";
export { related };
export const vendors = {
  epic: {
    name: "UW Health",
    vendor: "Epic",
    issuer: "https://epicproxy.hosp.wisc.edu/FhirProxy/api/FHIR/R4",
  },
  athena: {
    name: "Campbell Clinic Orthopaedics",
    vendor: "athenahealth",
    issuer: "https://api.platform.athenahealth.com/1366/brand/1/csg/21/fhir/r4",
  },
};
export const sandboxSourceNames = { epic: "Epic Hospital System", athena: "Test health system" };
const concept = (value) => ({ text: value });
const encounter = (id, name, date) => ({
  resourceType: "Encounter",
  id,
  type: [concept(name)],
  ...(id === "cardio" ? {serviceType: concept("Cardiology")} : {}),
  participant: [{individual:{reference:"Practitioner/" + id, display:id === "cardio" ? "Dr. Ellis Chen" : "Dr. Lena Patel"}}],
  status: "finished",
  period: { start: date },
  subject: { reference: "Patient/avery" },
});
export const fixtures = {
  epic: [
    encounter("cardio", "Cardiology visit", "2026-05-14"),
    {
      resourceType: "Observation",
      id: "bp",
      status: "final",
      code: concept("Standing blood pressure"),
      effectiveDateTime: "2026-05-14",
      valueString: "Seated 118/76 mmHg, standing 108/72 mmHg at 3 minutes.",
      encounter: { reference: "Encounter/cardio" },
      subject: { reference: "Patient/avery" },
    },
  ],
  athena: [
    encounter("review", "Medication review", "2026-05-20"),
    {
      resourceType: "MedicationRequest",
      id: "rx",
      status: "active",
      intent: "order",
      medicationCodeableConcept: concept("Lisinopril"),
      authoredOn: "2026-05-02",
      dosageInstruction: [{ text: "10 mg prescribed once daily for hypertension." }],
      subject: { reference: "Patient/avery" },
    },
  ],
};
export const rtypes = {
  Encounter: "visit",
  Observation: "test",
  MedicationRequest: "treatment",
  Condition: "condition",
  DiagnosticReport: "test",
  DocumentReference: "document",
  ServiceRequest: "request",
};
const coded = (c) => c?.text || c?.coding?.[0]?.display || c?.coding?.[0]?.code;
export function reportType(raw) {
  if (raw?.resourceType !== "DiagnosticReport") return;
  const categories = (raw.category || []).flatMap(group => [group.text,
    ...(group.coding || []).flatMap(c => [c.code, c.display]),
  ]);
  return raw.imagingStudy?.length || categories.some(value => /^(rad|radiology|imaging|echo|echocardiography)$/i.test(value))
    ? "imaging" : "report";
}
function resolution(r) {
  if (r?.resourceType !== "Condition" ||
      !r.clinicalStatus?.coding?.some(c => c.code === "resolved" &&
        (!c.system || c.system === "http://terminology.hl7.org/CodeSystem/condition-clinical"))) return {};
  const end = r.abatementDateTime || r.abatementPeriod?.end;
  return { resolved: true, ...(end ? { resolvedOn: end.slice(0, 10) } : {}) };
}
export function normalize(r, source, prefix = source) {
  if (!rtypes[r.resourceType] || !r.id) return null;
  const title = r.description || coded(r.code) || coded(r.medicationCodeableConcept) ||
    r.medicationReference?.display || coded(r.type?.[0]) || coded(r.type) || r.resourceType;
  const quantity = r.valueQuantity;
  const detail = [
    r.valueString,
    quantity && [quantity.value, quantity.unit].join(" "),
    coded(r.valueCodeableConcept),
    r.conclusion,
    ...(r.component || []).map((c) =>
      [coded(c.code), c.valueQuantity?.value, c.valueQuantity?.unit].filter((x) => x != null && x !== "")
        .join(" ")
    ),
    ...(r.dosageInstruction || []).map((v) =>
      v.text ||
      (v.doseAndRate || []).filter((d) => d.doseQuantity).map((d) =>
        [d.doseQuantity.value, d.doseQuantity.unit].join(" ")
      ).join(", ")
    ),
    ...(r.note || []).map((v) => v.text),
  ].filter(Boolean).join(" · ");
  return {
    id: prefix + "/" + r.resourceType + "/" + r.id,
    kind: rtypes[r.resourceType],
    ...resolution(r),
    title,
    date: (r.date || r.effectiveDateTime || r.effectivePeriod?.start || r.period?.start || r.authoredOn ||
      r.recordedDate || r.onsetDateTime || r.onsetPeriod?.start || r.issued || "").slice(0, 10),
    text: detail || title,
    source,
    author: r.author?.[0]?.display || r.requester?.display || r.performer?.[0]?.display ||
      r.participant?.[0]?.individual?.display || r.author?.[0]?.reference || "Clinical record",
    raw: r,
  };
}
export const ids = {
  problem: "dizzy",
  heart: "heart",
  cardio: "epic/Encounter/cardio",
  bp: "epic/Observation/bp",
  review: "athena/Encounter/review",
  rx: "athena/MedicationRequest/rx",
  dose: "dose",
};
export function edge(from, to, label, evidence) {
  return { id: [from, label, to].join("|"), from, to, label, evidence };
}
// Navigation vocabulary, adapted from MedlinePlus Health Topics and the ABIM blueprint.
// These are places to organize evidence, never inferred diagnoses.
const bodyAreas = [
  ["heart", "Heart & circulation", "Cardiology"],
  ["musculoskeletal", "Bones, joints & muscles", "Orthopedics, sports medicine, and rheumatology"],
  ["nervous", "Brain & nerves", "Neurology"],
  ["lungs", "Lungs & breathing", "Pulmonology"],
  ["digestive", "Digestion & liver", "Gastroenterology and hepatology"],
  ["renal", "Kidneys & urinary tract", "Nephrology and urology"],
  ["endocrine", "Hormones & metabolism", "Endocrinology"],
  ["immune", "Allergies & immunity", "Allergy and immunology"],
  ["blood", "Blood & clotting", "Hematology"],
  ["skin", "Skin, hair & nails", "Dermatology"],
  ["eyes", "Eyes & vision", "Ophthalmology"],
  ["ent", "Ears, nose & throat", "Otolaryngology and audiology"],
  ["oral", "Mouth & teeth", "Dentistry and oral medicine"],
  ["reproductive", "Reproductive & sexual health", "Obstetrics, gynecology, and urology"],
  ["mental", "Mental health", "Psychiatry and psychology", "Care areas"],
  ["sleep", "Sleep", "Sleep medicine", "Care areas"],
  ["infection", "Infections", "Infectious disease", "Care areas"],
  ["cancer", "Cancer care", "Oncology", "Care areas"],
];
export function includeBodyAreas(db) {
  const existing = new Map(db.nodes.map((n) => [n.id, n]));
  for (const [id, title, text, group = "Body systems"] of bodyAreas) {
    const n = existing.get(id);
    if (n?.kind === "system") Object.assign(n, { title, text, group });
    else if (!n) db.nodes.push({ id, kind: "system", title, text, group });
  }
  return db;
}
// Only replace relationships shipped with older sample workspaces.
export function loadWorkspace(db) {
  includeBodyAreas(db);
  for (const [key, vendor] of Object.entries(vendors)) {
    const source = db.sources?.[key];
    if (source?.name === `${vendor.vendor} sandbox`) {
      source.name = sandboxSourceNames[key];
      source.sandbox = true;
    }
  }
  for (const n of db.nodes) if (n.kind === "condition" && n.raw) {
    Object.assign(n, resolution(n.raw));
    if (!n.date) n.date = (n.raw.recordedDate || n.raw.onsetDateTime || n.raw.onsetPeriod?.start || "").slice(0, 10);
  }
  if (!db.demo) return db;
  includePastProblem(db);
  const { problem, heart, cardio, bp, review, rx, dose } = ids;
  const old = [
    edge(problem, heart, "investigated", "epic/DocumentReference/assessment"),
    edge(problem, bp, "tested for", bp),
    edge(problem, dose, "described in", dose),
    edge(problem, rx, "effect considered", "athena/DocumentReference/assessment"),
    edge(heart, bp, "investigated with", cardio),
    edge(review, rx, "reviewed", "athena/DocumentReference/assessment"),
  ];
  if (!db.edges.some(e => old.some(o => e.id === o.id && e.evidence === o.evidence && !e.enteredBy))) return db;
  db.edges = db.edges.filter(e => e.enteredBy || !old.some(o => e.id === o.id && e.evidence === o.evidence));
  for (const e of visitAssessments()) if (!db.edges.some(existing => existing.id === e.id)) db.edges.push(e);
  return db;
}
function visitAssessments() {
  return [
    edge(ids.cardio, ids.heart, "investigated", "epic/DocumentReference/assessment"),
    edge(ids.review, ids.rx, "effect considered", "athena/DocumentReference/assessment"),
  ];
}
function includePastProblem(db) {
  if (db.nodes.some(n => n.id === "sample-ankle")) return db;
  db.nodes.push(
    { id: "sample-ankle", kind: "problem", source: "journal", author: db.patient,
      title: "Ankle pain after a fall", text: "My ankle hurts when I walk.", date: "2023-12-12", resolvedOn: "2025-01-08" },
    { id: "sample-ankle-visit", kind: "visit", source: "paper", author: "Dr. Sam Lee",
      title: "Ankle follow-up", text: "Reviewed walking comfort and recovery.", date: "2024-01-10" },
    { id: "sample-ankle-recovery", kind: "note", source: "journal", author: db.patient,
      title: "Walking comfortably again", text: "My ankle feels back to normal.", date: "2025-01-08" },
  );
  db.edges.push(edge("sample-ankle", "sample-ankle-visit", "discussed at", "sample-ankle-visit"),
    edge("sample-ankle", "sample-ankle-recovery", "described in", "sample-ankle-recovery"));
  return db;
}
export function seed(blank = false) {
  const nodes = [];
  const sources = Object.fromEntries(
    Object.entries(vendors).map((
      [key, v],
    ) => [key, {
      ...v,
      mode: blank ? "Unconnected" : "Fixture",
      lastSync: blank ? null : "2026-05-21T09:15:00Z",
    }]),
  );
  const db = {
    patient: blank ? "My workspace" : "Avery Morgan",
    demo: !blank,
    nodes,
    edges: [],
    sources,
    briefs: {},
    shares: [],
    drafts: [],
  };
  includeBodyAreas(db);
  if (blank) return db;
  for (const [source, resources] of Object.entries(fixtures)) {
    for (const r of resources) nodes.push(normalize(r, source));
  }
  const { problem, heart, cardio, bp, review, rx, dose } = ids;
  nodes.push(
    {
      id: problem,
      kind: "problem",
      title: "Dizziness on standing",
      text: "I get dizzy when I stand up.",
      source: "journal",
      author: "Avery Morgan",
      date: "2026-05-08",
    },
    {
      id: dose,
      kind: "note",
      title: "My dose note",
      text: "I took 5 mg because I felt dizzy.",
      source: "journal",
      author: "Avery Morgan",
      date: "2026-05-18",
    },
    {
      id: "htn",
      kind: "condition",
      title: "Hypertension",
      source: "athena",
      author: "Dr. Lena Patel",
      date: "2026-05-02",
      text: "Hypertension is the recorded indication for lisinopril.",
    },
    {
      id: "pressure-question",
      kind: "problem",
      title: "Blood pressure changes",
      text: "I want to understand my blood pressure readings.",
      source: "journal",
      author: "Avery Morgan",
      date: "2026-05-13",
    },
    {
      id: "knee-pain",
      kind: "problem",
      title: "Knee pain on stairs",
      text: "My knee hurts when I walk downstairs.",
      source: "journal",
      author: "Avery Morgan",
      date: "2026-05-06",
    },
  );
  const update = (id, obj) => Object.assign(nodes.find((n) => n.id === id), obj);
  update(cardio, {
    author: "Dr. Ellis Chen",
    text:
      "Investigated a cardiovascular explanation for dizziness on standing. Standing blood pressure obtained. Cause remains open.",
  });
  update(bp, { author: "Dr. Ellis Chen" });
  update(review, {
    author: "Dr. Lena Patel",
    text:
      "Considered a possible medication effect. The chart lists 10 mg of lisinopril. A medication effect has not been established.",
  });
  update(rx, { author: "Dr. Lena Patel" });
  const assessment = (source, visit) => {
    const v = nodes.find((n) => n.id === visit);
    const a = {
      contentType: "text/plain",
      title: v.title + " assessment",
      data: Buffer.from(v.text).toString("base64"),
    };
    const doc = normalize({
      resourceType: "DocumentReference",
      id: "assessment",
      status: "current",
      docStatus: "final",
      description: a.title,
      date: v.date,
      author: [{ display: v.author }],
      subject: { reference: "Patient/avery" },
      context: { encounter: [{ reference: visit.slice(source.length + 1) }] },
      content: [{ attachment: a }],
    }, source);
    Object.assign(doc, { text: v.text, attachments: [{ ...a, available: true }] });
    nodes.push(doc);
    return doc.id;
  };
  const cardioNote = assessment("epic", cardio), medNote = assessment("athena", review);
  db.edges = [
    edge(problem, cardio, "discussed at", cardioNote),
    edge(problem, review, "discussed at", medNote),
    ...visitAssessments(),
    edge(bp, cardio, "measured at", bp),
    edge(dose, rx, "I noticed this after", dose),
    edge(rx, "htn", "prescribed for", rx),
    edge(cardioNote, cardio, "recorded at", cardioNote),
    edge(medNote, review, "recorded at", medNote),
    edge("pressure-question", bp, "tracked with", "pressure-question"),
    edge("pressure-question", heart, "I filed this under", "pressure-question"),
    edge("knee-pain", "musculoskeletal", "I filed this under", "knee-pain"),
  ];
  return includePastProblem(db);
}
export const sectionTitles = ["Why I’m here", "What we tried", "What happened", "What I still need answered"];
export function generateBrief(db, id) {
  const n = db.nodes.find((n) => n.id === id && n.kind === "problem");
  if (!n) throw Error("Choose a problem to prepare a brief.");
  const records = related(db, id);
  const section = (text, refs) => ({ text, refs: refs.filter((i) => records.some((n) => n.id === i)) });
  if (id === ids.problem && db.demo) {
    return [
      section("I get dizzy when I stand up. I first recorded this on May 8.", [id]),
      section(
        "Dr. Chen investigated a cardiovascular explanation and checked standing blood pressure. Dr. Patel considered a medication effect. Lisinopril was prescribed at 10 mg for hypertension.",
        ["epic/DocumentReference/assessment", ids.bp, "athena/DocumentReference/assessment", ids.rx],
      ),
      section(
        "My note says, “I took 5 mg because I felt dizzy.” The prescription records 10 mg. Seated blood pressure was 118/76 and standing blood pressure was 108/72 mmHg.",
        [ids.dose, ids.rx, ids.bp],
      ),
      section(
        "The cause remains open. Could my symptoms be related to blood pressure, medication, or something else? What should we track next?",
        [ids.cardio, ids.review],
      ),
    ];
  }
  const clinical = records.filter((x) =>
    ["test", "visit", "treatment", "condition", "document", "scan"].includes(x.kind)
  );
  const notes = records.filter((x) => x.kind === "note");
  return [
    section(n.text, [id]),
    section(
      clinical.map((x) => x.text).join("\n") || "No clinical records linked yet.",
      clinical.map((x) => x.id),
    ),
    section(
      notes.map((x) => x.text + (x.outcome ? " Outcome: " + x.outcome : "")).join("\n") ||
        "No outcome recorded yet.",
      notes.map((x) => x.id),
    ),
    section("What might explain this problem, and what should we do next?", [id]),
  ];
}
