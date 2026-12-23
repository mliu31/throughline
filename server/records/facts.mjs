// Every record in the same shape, so a patient can check what arrived. FHIR gives each type a fixed set of fields, and calls
// the ones types share the Five Ws. Each type below says which field answers which question.
// A question the type can answer but the hospital left blank comes back empty. One it cannot answer is left out.
const label = (value) => value?.text || (value?.coding || []).find((c) => c.display)?.display;
const coded = (value) => label(value) || value?.coding?.[0]?.code;
const every = (items, read) => [items].flat().filter(Boolean).map(read);
const person = (entry, role) => {
  const name = entry?.display;
  return name && name + (role ? " (" + role.toLowerCase() + ")" : "");
};
const quantity = (q) => q && q.value !== undefined ? [(q.comparator || "") + q.value, q.unit].filter(Boolean).join(" ") : undefined;
const range = (r) => [r.text || (r.low && r.high ? r.low.value + " to " + quantity(r.high) : r.low ? quantity(r.low) + " or more" : r.high && quantity(r.high) + " or less"),
  r.appliesTo?.length && "(" + r.appliesTo.map(label).join(", ") + ")"].filter(Boolean).join(" ");
const measured = (r) => [quantity(r.valueQuantity), r.valueString, label(r.valueCodeableConcept)];
const span = (period) => [period?.start, period?.end];
const performers = (raw) => every(raw.performer, (p) => person(p.actor || p, label(p.function)));
const ranges = ["Usual range", (raw) => every(raw.referenceRange, range)], flag = ["Lab’s flag", (raw) => every(raw.interpretation, coded)];
const directions = ["Directions", (raw) => every(raw.dosageInstruction, (d) => d.text)];
const bodySite = ["Body part", (raw) => every(raw.bodySite, label)];
const reasons = (raw, reference) => [...every(raw.reasonCode, label), ...every(raw.reasonReference, reference)];

const types = {
  Encounter: {
    what: [["Type", (raw) => every(raw.type, label)], ["Diagnosis", (raw, reference) => every(raw.diagnosis, (d) => reference(d.condition))]],
    when: (raw) => span(raw.period), who: (raw) => every(raw.participant, (p) => person(p.individual, label(p.type?.[0]))),
    where: (raw) => [...every(raw.location, (l) => l.location?.display), raw.serviceProvider?.display], why: reasons,
  },
  Observation: {
    what: [["Result", measured], ranges, flag], parts: (raw) => every(raw.component, (c) => [label(c.code), measured(c)]),
    when: (raw) => raw.effectivePeriod ? span(raw.effectivePeriod) : [raw.effectiveDateTime], who: performers,
  },
  DiagnosticReport: {
    what: [["Conclusion", (raw) => every(raw.conclusionCode, label)]],
    when: (raw) => raw.effectivePeriod ? span(raw.effectivePeriod) : [raw.effectiveDateTime],
    who: (raw) => [...performers(raw), ...every(raw.resultsInterpreter, (p) => person(p))],
  },
  DocumentReference: { when: (raw) => [raw.date], who: (raw) => every(raw.author, (p) => person(p)), where: (raw) => [label(raw.context?.facilityType), raw.custodian?.display] },
  Procedure: {
    what: [bodySite, ["Outcome", (raw) => [label(raw.outcome)]],
      ["Complications", (raw, reference) => [...every(raw.complication, label), ...every(raw.complicationDetail, reference)]]],
    when: (raw) => raw.performedPeriod ? span(raw.performedPeriod) : [raw.performedDateTime], who: performers, where: (raw) => [raw.location?.display], why: reasons,
  },
  MedicationRequest: {
    what: [directions, ["Refills", (raw) => [raw.dispenseRequest?.numberOfRepeatsAllowed]], ["Why it stopped", (raw) => [label(raw.statusReason)]]],
    when: (raw) => [raw.authoredOn], who: (raw) => [person(raw.requester)], why: reasons,
  },
  MedicationDispense: {
    what: [directions, ["Amount", (raw) => [quantity(raw.quantity)]]],
    when: (raw) => [raw.whenHandedOver || raw.whenPrepared], who: performers, where: (raw) => [raw.location?.display],
  },
  ServiceRequest: {
    what: [bodySite], when: (raw) => raw.occurrencePeriod ? span(raw.occurrencePeriod) : [raw.occurrenceDateTime || raw.authoredOn],
    who: (raw) => [person(raw.requester)], why: reasons,
  },
  Immunization: {
    what: [["Dose", (raw) => [quantity(raw.doseQuantity)]], ["Given in", (raw) => [label(raw.site)]], ["Maker", (raw) => [raw.manufacturer?.display]], ["Lot number", (raw) => [raw.lotNumber]]],
    when: (raw) => [raw.occurrenceDateTime], who: performers, where: (raw) => [raw.location?.display],
  },
  Condition: {
    what: [["Severity", (raw) => [label(raw.severity)]], bodySite],
    when: (raw) => raw.onsetPeriod ? span(raw.onsetPeriod) : [raw.onsetDateTime || raw.recordedDate, raw.abatementDateTime],
    who: (raw) => [person(raw.recorder || raw.asserter)],
  },
  AllergyIntolerance: {
    what: [["Reaction", (raw) => every(raw.reaction, (r) => every(r.manifestation, label)).flat()], ["Risk", (raw) => [raw.criticality]]],
    when: (raw) => [raw.onsetDateTime || raw.recordedDate], who: (raw) => [person(raw.recorder || raw.asserter)],
  },
  Appointment: {
    when: (raw) => span(raw), who: (raw) => every(raw.participant, (p) => /^(Location|Patient)\//.test(p.actor?.reference || "") ? "" : person(p.actor)),
    where: (raw) => every(raw.participant, (p) => /^Location\//.test(p.actor?.reference || "") ? p.actor.display : ""), why: reasons,
  },
  CarePlan: { when: (raw) => span(raw.period), who: (raw) => [person(raw.author), ...every(raw.contributor, (p) => person(p))] },
  Goal: { when: (raw) => [raw.startDate], who: (raw) => [person(raw.expressedBy)], why: (raw, reference) => every(raw.addresses, reference) },
  QuestionnaireResponse: { when: (raw) => [raw.authored], who: (raw) => [person(raw.author)] },
  FamilyMemberHistory: { when: (raw) => [raw.date] },
  CareTeam: {}, Device: {},
};
const statusOf = (raw) => [coded(raw.clinicalStatus), coded(raw.verificationStatus), raw.docStatus || raw.status || raw.lifecycleStatus];
const kept = (values) => [...new Set(values.filter((value) => value !== undefined && value !== null && value !== "" && value !== false).map(String))];

export function facts(raw, reference = (ref) => ref?.display) {
  const type = types[raw?.resourceType];
  if (!type) return;
  const own = [...(type.what || []).map(([name, read]) => [name, kept(read(raw, reference))]), ...(type.parts?.(raw) || []).map(([name, values]) => [name || "Result", kept(values)])];
  const shared = [["When", type.when], ["Who", type.who], ["Where", type.where], ["Why", type.why], ["Status", statusOf]];
  return [...own.filter(([, values]) => values.length), ...shared.filter(([, read]) => read).map(([name, read]) => [name, kept(read(raw, reference))])];
}
