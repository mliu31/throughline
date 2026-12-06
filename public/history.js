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
