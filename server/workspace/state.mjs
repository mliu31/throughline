// Everything the pages are sent about a workspace: its records in people's words, where each came from, when each health
// system was last refreshed, its requests, and the problems each visit may be about.
import { present } from "../../shared/words.js";
import * as directory from "../adapters/hospitals/directory.mjs";
import * as imaging from "../adapters/imaging.mjs";
import * as smart from "../adapters/smart.mjs";
import { installed as viewerInstalled } from "../adapters/viewer.mjs";
import { facts } from "../records/facts.mjs";
import { links } from "../records/links.mjs";
import { reportType } from "../records/model.mjs";
import { listDrafts } from "../requests/drafts.mjs";
import * as requests from "../requests/service.mjs";

export default (app) => {
  const { files, paper, profiles, practicing, viewerPort, identityOf, suggestionsFor, suggesting, openRequest, contactsFor, lookups, canLookUp } = app;
  // When a hand-added file arrived. Files saved before this was recorded use the date their copy was written.
  const touched = (n) => {
    if (n.importedAt) return n.importedAt;
    return n.kind === "imaging" && n.imaging?.folder ? files.saved(imaging.studyPlace(n) + "scan.json") : n.kind === "scan" ? files.saved(paper(n)) : "";
  };
  const foundPlaces = new Map();
  function placesOf(db) {
    return Object.fromEntries(Object.entries(db.sources).filter(([, source]) => !source.sandbox).map(([id, source]) => {
      const clinics = db.nodes.filter((n) => n.source === id && n.raw?.resourceType === "Encounter")
        .flatMap(({ raw }) => [raw.location?.find((item) => item.location?.display)?.location.display, raw.serviceProvider?.display]).filter(Boolean);
      const key = JSON.stringify([source.issuer, source.name, clinics]);
      if (!foundPlaces.has(key)) foundPlaces.set(key, directory.whereabouts(source, clinics));
      return [id, foundPlaces.get(key)];
    }));
  }
  // The titles of a health system's records, to tell a record that only names others.
  const titleSets = new WeakMap();
  function titlesOf(nodes, source) {
    if (!titleSets.has(nodes)) titleSets.set(nodes, new Map());
    const sets = titleSets.get(nodes);
    if (!sets.has(source)) sets.set(source, new Set(nodes.filter((n) => n.source === source).map((n) => String(n.title).toLowerCase())));
    return sets.get(source);
  }
  function state(db) {
    const nodes = new Map(db.nodes.map(n => [n.id, n])), linked = links(db);
    const conceptLabel = value => value?.text || (value?.coding || []).find(coding => coding.display)?.display;
    const shown = {
      ...db,
      places: placesOf(db),
      onRecord: db.demo ? undefined : identityOf(db),
      nodes: db.nodes.map(({ raw, attachments, ...n }, _, all) => {
        const issuer = db.sources[n.source]?.issuer;
        const prefix = n.id.split("/")[0] + "/";
        const reasonLabel = ref => {
          if (ref?.display) return ref.display;
          const reference = issuer && smart.resourceReference(ref?.reference, issuer, "Condition");
          return reference && conceptLabel(nodes.get(prefix + reference)?.raw?.code);
        };
        return {
          ...n,
          ...linked.get(n.id),
          attachments: attachments?.map(({ data, ...a }) => a),
          hasRaw: !!raw,
          facts: facts(raw, reasonLabel),
          resourceType: raw?.resourceType,
          // What the hospital sent, in people's words: the same title, line and details on every screen.
          ...(raw ? present({ ...n, facts: facts(raw, reasonLabel), resourceType: raw.resourceType, siblings: titlesOf(all, n.source) }) : {}),
          // Imports from before searches were saved: the record's own category names the search that returned it.
          searches: n.searches || [raw?.category].flat().flatMap(category => category?.coding || []).map(({ code }) => raw.resourceType + " · " + code),
          reportType: reportType(raw),
          ...(raw?.resourceType === "DocumentReference" ? {
            documentNumbers: [raw.masterIdentifier, ...raw.identifier || []].filter(number => number?.value).map(({ system, value }) => system + "|" + value),
            practiceSetting: conceptLabel(raw.context?.practiceSetting) || "" } : {}),
          ...(raw?.resourceType === "Condition" ? {
            visitReason: (raw.category || []).some(category => /^reason for visit$/i.test(category.text || "") ||
              category.coding?.some(code => code.code === "reason-for-visit" || /^reason for visit$/i.test(code.display || ""))),
          } : {}),
          ...(raw && issuer ? {
            encounterReferences: smart.encounterReferences(raw, issuer).map(({ reference, display }) => ({
              id: prefix + reference, display,
            })),
            resultReferences: smart.resultReferences(raw, issuer).map(({ reference, display }) => ({ id: prefix + reference, display })),
            requestReferences: smart.serviceRequestReferences(raw, issuer).map(({ reference }) => prefix + reference),
            requestNames: Object.fromEntries(smart.serviceRequestReferences(raw, issuer).map(({ reference, display }) => [prefix + reference, display])),
          } : {}),
          ...(raw?.resourceType === "ServiceRequest" ? {
            requestedFor: raw.occurrenceDateTime || raw.occurrencePeriod?.start || "",
            requestStatus: raw.status || "",
            requestIntent: raw.intent || "",
            // The order a hospital made from another one (the same test, carried out) names the order it came from.
            ...(issuer ? { fromRequest: smart.typedReferences(raw.basedOn || [], issuer, "ServiceRequest").map(({ reference }) => prefix + reference) } : {}),
          } : {}),
          ...(n.kind === "visit" && raw ? {
            completed: raw.status === "finished",
            encounterStatus: raw.status || "",
            encounterStart: raw.period?.start || "",
            specialty: conceptLabel(raw.serviceType) || "",
            department: (raw.location || []).find(item => item.location?.display)?.location.display || "",
            organization: raw.serviceProvider?.display || "",
            visitTypes: (raw.type || []).filter(type => !type.coding?.some(code => code.system === "http://www.ama-assn.org/go/cpt"))
              .map(conceptLabel).filter(Boolean),
            mode: raw.class?.code === "VR" ? "Virtual" : "",
            reasons: [...(raw.reasonCode || []).map(conceptLabel), ...(raw.reasonReference || []).map(reasonLabel)].filter(Boolean),
            diagnoses: (raw.diagnosis || []).map(entry => reasonLabel(entry.condition)).filter(Boolean),
            clinicians: (raw.participant || []).map(p => p.individual).filter(individual =>
              issuer && ["Practitioner", "PractitionerRole"].some(type => smart.resourceReference(individual?.reference, issuer, type))
            ).map(individual => individual.display).filter(Boolean)
          } : {}),
        };
      }),
      shares: db.shares.map(({ id, title, problem, expires, revoked, created }) => ({
        id,
        problem,
        title,
        expires,
        revoked,
        created,
      })),
      viewer: { port: viewerPort, installed: viewerInstalled() },
      // When each health system last changed: its last portal refresh or the newest file added by hand.
      refreshedAt: Object.fromEntries(Object.entries(db.sources).map(([id, source]) => [id, db.nodes
        .filter((n) => n.source === id || n.parent === id).map(touched).concat(source.lastSync || "").sort().at(-1) || null])),
      missingScans: Object.fromEntries(Object.keys(db.sources).map((id) => [id, requests.reportsWithoutScans(db, id).length])),
      recordRequests: (db.recordRequests || []).map((r) => ({ ...r, due: requests.dueDate(r), state: requests.stateOf(r), preview: db.demo ? undefined : requests.preview(r, files), ...(r.fax ? { fax: { ...r.fax, waiting: requests.faxWaiting(r) } } : {}), spareFax: undefined, ...(requests.spareWaiting(r) ? { spareFaxes: requests.spareFaxes(r) } : {}), contacts: contactsFor(db, r.hospital), lookup: lookups.get(r.hospital.toLowerCase()) || { ...db.hospitalContacts?.[r.hospital.toLowerCase()], contacts: undefined },
        practice: !!db.sources[r.source]?.sandbox, testPatient: requests.testPatient(db, r) })),
      canLookUp,
      agentDrafts: db.demo ? [] : listDrafts(files).filter((draft) => !openRequest(db, draft.hospital)),
      mailFrom: requests.mailAccount()?.user || "",
      sandbox: practicing,
      workspace: db.demo ? "demo" : db.test ? "test" : "personal",
      workspaces: Object.keys(profiles),
      configured: Object.fromEntries(Object.entries(db.sources).map(([k, source]) => [k, !source.manual && practicing === !!db.test && !!smart.configuration(k, source).client])),
      athenaLogin: practicing === !!db.test && !!smart.configuration("athena", smart.athenaLogin).client,
    };
    return { ...shown, suggestions: suggestionsFor(db, shown.nodes), suggesting: suggesting(db) };
  }
  return state;
};
