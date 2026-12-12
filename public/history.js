export function resolvedAt(n, year) {
  return n.resolvedOn ? (!year || Number(n.resolvedOn.slice(0, 4)) <= year) : Boolean(n.resolved && !year);
}

export function snapshot(db, year, includeResolved) {
  const throughYear = date => date && Number(date.slice(0, 4)) <= year;
  const nodes = db.nodes.filter(n =>
    (!year || n.kind === "system" || throughYear(n.date)) && (includeResolved || !resolvedAt(n, year))
  );
  const ids = new Set(nodes.map(n => n.id));
  const edges = db.edges.filter(e => ids.has(e.from) && ids.has(e.to) && ids.has(e.evidence) &&
    (!year || !e.enteredAt || throughYear(e.enteredAt)));
  return { nodes, edges };
}

// Walk out from a visit through its evidence. Stop at shared systems and conditions.
export function visitBranch(db, visit) {
  const ids = new Set([visit]);
  const medications = new Set();
  for (const e of db.edges) {
    if (e.from !== visit && e.to !== visit) continue;
    const other = db.nodes.find(n => n.id === (e.from === visit ? e.to : e.from));
    if (!other || other.kind === "problem" || other.kind === "visit") continue;
    ids.add(other.id);
    ids.add(e.evidence);
    if (other.kind === "treatment") medications.add(other.id);
  }
  for (const e of db.edges) {
    if (medications.has(e.from) && e.label === "prescribed for") {
      ids.add(e.to);
      ids.add(e.evidence);
    }
    if (medications.has(e.to) && e.label === "I noticed this after") {
      ids.add(e.from);
      ids.add(e.evidence);
    }
  }
  return ids;
}
export function neighborhood(db, id) {
  const selected = db.nodes.find(n => n.id === id);
  const ids = new Set([id]);
  function include(e) {
    [e.from, e.to, e.evidence].forEach(k => ids.add(k));
  }
  for (const e of db.edges) if (e.from === id || e.to === id) include(e);
  if (selected?.kind === "visit") for (const k of visitBranch(db, id)) ids.add(k);
  if (selected?.kind === "problem") {
    for (const note of db.nodes.filter(n => ids.has(n.id) && n.kind === "note")) {
      for (const e of db.edges) {
        if (e.from !== note.id && e.to !== note.id) continue;
        const other = db.nodes.find(n => n.id === (e.from === note.id ? e.to : e.from));
        if (other && ["visit", "test", "scan", "document", "treatment"].includes(other.kind)) include(e);
      }
    }
    const visits = db.nodes.filter(n => ids.has(n.id) && n.kind === "visit");
    for (const v of visits) for (const k of visitBranch(db, v.id)) ids.add(k);
    // A patient can link further records to any of these entries. Follow
    // those explicit paths, but stop at other problems and shared body areas.
    const byId = new Map(db.nodes.map(n => [n.id, n]));
    for (const k of ids) {
      if (k !== id && ["problem", "system"].includes(byId.get(k)?.kind)) continue;
      for (const e of db.edges) {
        if (e.from === k && e.enteredBy && byId.get(e.to)?.kind !== "problem") include(e);
      }
    }
  }
  return ids;
}
export function related(db, id) {
  const ids = neighborhood(db, id);
  return db.nodes.filter(n => ids.has(n.id) && n.source).sort((a, b) =>
    (b.date || "").localeCompare(a.date || "")
  );
}

function visitTime(visit) {
  const time = Date.parse(visit.encounterStart || visit.date);
  return Number.isFinite(time) ? time : -Infinity;
}

export function recordSourceOrder(histories) {
  const upcoming = new Set(["planned", "cancelled", "entered-in-error"]);
  const latest = history => history.visits.reduce((time, { visit }) => upcoming.has(visit.encounterStatus)
    ? time : Math.max(time, visitTime(visit)), -Infinity);
  return histories.map(history => ({ history, latest: latest(history) }))
    .sort((a, b) => b.latest - a.latest || a.history.source.name.localeCompare(b.history.source.name))
    .map(({ history }) => history);
}

export function recordGroups(entries, sort) {
  const newest = entries.map(entry => {
    const { visit, records, source } = entry;
    const settings = [...new Set(records.map(record => record.practiceSetting).filter(Boolean))];
    const specialty = visit.specialty || (settings.length === 1 ? settings[0] : "");
    const clinicians = [...new Set(visit.clinicians || [])].filter(name =>
      !/^(physician|doctor|provider|practitioner|nurse|np|pa|nurse practitioner|physician assistant|unknown)$/i.test(name.trim()));
    return { ...entry, system: visit.organization || source.name, specialty, clinicians };
  }).sort((a, b) => visitTime(b.visit) - visitTime(a.visit));
  if (sort === "date") return [["", newest]];
  const groups = new Map();
  for (const entry of newest) {
    const label = sort === "specialty" ? entry.specialty || entry.visit.department : entry.clinicians[0];
    if (!groups.has(label || "")) groups.set(label || "", []);
    groups.get(label || "").push(entry);
  }
  return [...groups].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b));
}

export function canPlaceRecord(record) {
  return Boolean(record?.source && !["visit", "problem", "system"].includes(record.kind));
}

export function sourceVisits(db, source) {
  const records = db.nodes.filter(n => n.source === source).sort((a, b) =>
    (b.date || "").localeCompare(a.date || "")
  );
  const byId = new Map(records.map(n => [n.id, n]));
  const visits = new Map(records.filter(n => n.kind === "visit").sort((a, b) => visitTime(b) - visitTime(a))
    .map(n => [n.id, new Map()]));
  const referenced = new Map();
  const linked = new Set();
  const encountersByRecord = new Map();
  const placements = new Map(Object.entries(db.visitPlacements || {}));
  function group(record, id, display = "", relationship) {
    if (!relationship) {
      if (!encountersByRecord.has(record.id)) encountersByRecord.set(record.id, new Set());
      encountersByRecord.get(record.id).add(id);
    }
    if (placements.has(record.id) && !relationship?.placedByPatient) return;
    const children = visits.get(id) || referenced.get(id)?.records || new Map();
    if (!visits.has(id)) {
      const encounter = referenced.get(id);
      referenced.set(id, { display: encounter?.display || display, records: children });
    }
    if (!relationship || !children.has(record.id)) children.set(record.id, relationship ? { ...record, ...relationship } : record);
    linked.add(record.id);
  }
  for (const { from, to, label } of db.edges) {
    if (label !== "recorded at" && label !== "measured at") continue;
    const visitId = visits.has(to) ? to : from;
    const children = visits.get(visitId);
    const record = byId.get(visitId === to ? from : to);
    if (!children || !record || record.kind === "visit") continue;
    group(record, visitId);
  }
  for (const record of records) {
    if (record.kind === "visit") continue;
    for (const { id, display } of record.encounterReferences || []) {
      group(record, id, display);
    }
  }
  for (const [id, placement] of placements) {
    if (placement.source !== source) continue;
    const record = byId.get(id) || db.nodes.find(n => n.id === id);
    if (canPlaceRecord(record)) group(record, placement.visitId, placement.display, { placedByPatient: true });
  }
  const mentionedRequests = new Map();
  for (const note of records.filter(record => record.kind === "document")) {
    for (const id of note.requestReferences || []) {
      const request = byId.get(id);
      if (request?.resourceType !== "ServiceRequest") continue;
      if (!mentionedRequests.has(id)) mentionedRequests.set(id, new Set());
      for (const visitId of encountersByRecord.get(note.id) || []) {
        group(request, visitId, "", { viaNote: note.title });
        mentionedRequests.get(id).add(visitId);
      }
    }
  }
  for (const record of records) {
    if (record.kind === "document" || record.kind === "request") continue;
    for (const id of record.requestReferences || []) {
      const request = byId.get(id);
      if (request?.resourceType !== "ServiceRequest") continue;
      for (const visitId of [...(encountersByRecord.get(id) || []), ...(mentionedRequests.get(id) || [])]) {
        if (visitId !== record.id) group(record, visitId, "", { viaRequest: request.title });
      }
    }
  }
  return {
    visits: [...visits].map(([id, children]) => ({
      visit: byId.get(id),
      records: [...children.values()].sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    })),
    referenced: [...referenced].map(([id, { display, records }]) => ({ id, display, records: [...records.values()] })),
    unlinked: records.filter(n => n.kind !== "visit" && !linked.has(n.id) && !placements.has(n.id)),
  };
}
