import { drawing, esc, kinds } from "./icons.js";
import { neighborhood, resolvedAt, visitBranch } from "./history.js";
export function filteredMap(db, s) {
  const chosen = new Set(s.problemIds);
  const roots = s.allNodes ? [] : s.singleRecord ? [s.singleRecord] : chosen;
  const ids = new Set(s.allNodes ? db.nodes.map(n => n.id) : []);
  for (const id of roots) {
    ids.add(id);
    for (const k of neighborhood(db, id)) ids.add(k);
    for (const e of db.edges) {
      if (e.from !== id && e.to !== id) continue;
      for (const k of [e.from, e.to]) {
        ids.add(k);
      }
    }
  }
  const byId = new Map(db.nodes.map(n => [n.id, n]));
  let allowed = ids;
  if (s.view === "systems" && s.system) {
    allowed = new Set();
    for (const e of db.edges) {
      if ((e.from !== s.system && e.to !== s.system) || !ids.has(e.from) || !ids.has(e.to)) continue;
      for (const k of [e.from, e.to, e.evidence]) if (ids.has(k)) allowed.add(k);
      const other = e.from === s.system ? e.to : e.from;
      if (byId.get(other)?.kind !== "visit") continue;
      for (const k of visitBranch(db, other)) if (ids.has(k)) allowed.add(k);
      for (const link of db.edges) {
        if (link.to === other && chosen.has(link.from)) allowed.add(link.from);
        if (link.from === other && chosen.has(link.to)) allowed.add(link.to);
      }
    }
  }
  const nodes = [...allowed].map((id) => byId.get(id)).filter((n) =>
    n && (s.view === "systems" || n.kind !== "system") &&
    (s.allNodes || n.kind !== "problem" || chosen.has(n.id) || s.singleRecord === n.id)
  );
  const shown = new Set(nodes.map((n) => n.id));
  const edges = db.edges.filter((e) => shown.has(e.from) && shown.has(e.to) && ids.has(e.evidence));
  return { nodes, edges, evidence: allowed };
}
// Keep older problems as landmarks, and older connecting records only when
// they lead to evidence in the chosen period.
export function inCareWindow(graph, roots, years, end, selectedRoots = []) {
  if (!years) return graph;
  const start = String(Number(end.slice(0, 4)) - years) + end.slice(4);
  const rootIds = new Set(roots);
  const parents = new Map(), queue = [];
  const adjacent = new Map(graph.nodes.map(n => [n.id, []]));
  for (const e of graph.edges) {
    adjacent.get(e.from).push(e.to);
    adjacent.get(e.to).push(e.from);
  }
  for (const root of rootIds) if (adjacent.has(root)) {
    parents.set(root, null);
    queue.push(root);
  }
  for (const id of queue) for (const next of adjacent.get(id)) {
    if (parents.has(next)) continue;
    parents.set(next, id);
    queue.push(next);
  }
  const keep = new Set(), evidence = new Set();
  for (const n of graph.nodes) {
    if (![n.date, n.resolvedOn].some(date => date && date > start && date <= end)) continue;
    evidence.add(n.id);
    for (let id = n.id; id && !keep.has(id); id = parents.get(id)) keep.add(id);
  }
  for (const id of selectedRoots) if (rootIds.has(id)) keep.add(id);
  return { nodes: graph.nodes.filter(n => keep.has(n.id)),
    edges: graph.edges.filter(e => keep.has(e.from) && keep.has(e.to)), evidence };
}

// Use the same evidence boundary for focusing as for the problem picker.
// Shared records may belong to several problems; prefer the last active one.
export function problemBranches(db, graph, rootIds) {
  const roots = new Set(rootIds);
  const fields = new Map();
  for (const n of graph.nodes) {
    if (!roots.has(n.id) || !["problem", "condition"].includes(n.kind)) continue;
    const ids = neighborhood(db, n.id);
    fields.set(n.id, ids);
  }
  return fields;
}
export function focusBranch(graph, branches, targets, preferred, hiddenBranches) {
  if (!targets.length) return null;
  const includesTargets = ids => ids && targets.every(id => ids.has(id));
  for (const id of [...targets, preferred, ...branches.keys()]) {
    const ids = branches.get(id);
    if (includesTargets(ids)) return { label: id, owner: id, ids };
  }
  // Filtering a resolved problem can leave its visit and notes visible.
  // Use their documented membership without drawing the hidden node or new edges.
  for (const ids of hiddenBranches().values()) {
    if (includesTargets(ids)) return { label: targets[0], ids };
  }
  const neighbors = new Map(graph.nodes.map(n => [n.id, []]));
  for (const {from, to} of graph.edges) {
    neighbors.get(from).push(to);
    neighbors.get(to).push(from);
  }
  const ids = new Set(targets);
  for (const id of ids) for (const next of neighbors.get(id) || []) ids.add(next);
  return { label: targets[0], ids };
}
// Use the shortest paths to place each record once. Additional source links
// remain visible even when several paths reach the same record.
function layout(graph, s) {
  const neighbors = new Map(graph.nodes.map(n => [n.id, []]));
  for (const e of graph.edges) {
    neighbors.get(e.from).push(e.to);
    neighbors.get(e.to).push(e.from);
  }
  const children = new Map(), depths = new Map(), roots = [];
  let deepest = 0;
  for (const root of [s.focus, ...neighbors.keys()]) {
    if (depths.has(root)) continue;
    roots.push(root);
    depths.set(root, 0);
    const queue = [root];
    for (const id of queue) {
      const next = [];
      for (const child of neighbors.get(id)) {
        if (depths.has(child)) continue;
        const depth = depths.get(id) + 1;
        deepest = Math.max(deepest, depth);
        depths.set(child, depth);
        next.push(child);
        queue.push(child);
      }
      children.set(id, next);
    }
  }
  const width = s.narrow ? 410 : Math.max(720, 200 * (deepest + 1));
  const positions = Object.create(null);
  let row = 0;
  function place(id) {
    const depth = depths.get(id), group = children.get(id);
    group.forEach(place);
    const y = group.length ? (positions[group[0]][1] + positions[group.at(-1)][1]) / 2 : 40 + 92 * row++;
    const margin = s.narrow ? 54 : 94;
    positions[id] = [deepest ? margin + depth * (width - 2 * margin) / deepest : width / 2, y];
  }
  const isolated = roots.filter(id => !neighbors.get(id).length && id !== s.focus);
  roots.filter(id => !isolated.includes(id)).forEach(place);
  isolated.forEach((id, i) => {
    const columns = Math.min(s.narrow ? 3 : 4, isolated.length);
    positions[id] = [(i % columns + .5) * width / columns, 53 + (row + Math.floor(i / columns)) * 92];
  });
  if (s.anchor && positions[s.anchor.id]) {
    const { id, x, y } = s.anchor;
    const nearest = Object.keys(positions).find(k => k !== id && Math.hypot(positions[k][0] - x, positions[k][1] - y) < 70);
    if (nearest) positions[nearest] = positions[id];
    positions[id] = [x, y];
  }
  return { positions, width };
}
function titleLines(title, limit) {
  const lines = [""];
  for (const word of title.split(/\s+/)) {
    const last = lines.length - 1;
    if (lines[last] && lines[last].length + word.length + 1 > limit) lines.push(word);
    else lines[last] += (lines[last] ? " " : "") + word;
  }
  return lines.slice(0, 2).map((line, i) =>
    line.length > limit || (i === 1 && lines.length > 2) ? line.slice(0, limit - 1) + "…" : line
  );
}
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const isExploratory = e => ["investigated", "effect considered", "investigated with"].includes(e.label);
function edgeShape(e, positions, index) {
  const [x, y] = positions[e.from], [u, v] = positions[e.to];
  const length = Math.hypot(u - x, v - y) || 1;
  const bend = Math.ceil(index / 2) * 42 * (index % 2 ? 1 : -1) * (e.from < e.to ? 1 : -1);
  const mx = (x + u) / 2, my = (y + v) / 2;
  const cx = mx - (v - y) * bend / length, cy = my + (u - x) * bend / length;
  const path = `M${x} ${y} Q${cx} ${cy} ${u} ${v}`;
  return { path, labelX: (mx + cx) / 2, labelY: (my + cy) / 2 - 6 };
}
export function renderMap(graph, s) {
  const { positions, width } = layout(graph, s);
  const key = JSON.stringify([s.view, s.year, s.narrow, s.focus, graph.nodes.map(n => n.id)]);
  if (key !== s.layoutKey) s.manual = null;
  s.layoutKey = key;
  if (s.manual) Object.assign(positions, s.manual);
  s.positions = positions;
  const height = Math.max(315, ...Object.values(positions).map((p) => p[1] + 78));
  const names = new Map(graph.nodes.map((n) => [n.id, n.title]));
  const pairCounts = new Map();
  let visibleLabels = 0;
  const links = graph.edges.map((e) => {
    const pair = JSON.stringify([e.from, e.to].sort());
    const index = pairCounts.get(pair) || 0;
    pairCounts.set(pair, index + 1);
    const {path, labelX, labelY} = edgeShape(e, positions, index);
    const selected = s.edge === e.id;
    const uncertain = isExploratory(e);
    const caption = !s.narrow && graph.nodes.length <= 10 && uncertain &&
      (e.from === s.focus || e.to === s.focus) && visibleLabels < 2;
    if (caption) visibleLabels++;
    return '<g class="edge' + (caption ? " captioned" : "") + (selected ? " chosen" : "") +
      (uncertain ? " tentative" : "") +
      '" data-edge="' + esc(e.id) +
      '" data-index="' + index + '" data-from="' + esc(e.from) + '" data-to="' + esc(e.to) +
      '" tabindex="0" role="button" aria-pressed="' + selected +
      '" aria-label="' + esc(names.get(e.from) + " · " + e.label + " · " + names.get(e.to)) + '">' +
      '<path class="edge-hit" d="' + path + '"/><path class="line" d="' + path + '"/>' +
      '<text class="edge-label" text-anchor="middle" x="' + labelX + '" y="' +
      labelY + '">' + esc(e.label) + "</text></g>";
  }).join("");
  const dots = graph.nodes.map((n) => {
    const [x, y] = positions[n.id], central = n.id === s.focus, selected = n.id === s.selected;
    const r = central ? 25 : 17, iconSize = central ? 25 : 18;
    const lines = titleLines(n.title, s.narrow ? 13 : 21);
    const symbol = n.kind === "system" && n.id !== "heart" ? "systems" : n.kind;
    const date = n.date && /^\d{4}-\d{2}-\d{2}/.test(n.date)
      ? new Date(n.date.slice(0, 10) + "T12:00:00Z")
      : null;
    const detail = (resolvedAt(n, s.year) ? "Resolved · " : "") + kinds[n.kind] + (date && Number.isFinite(+date) ? " · " + shortDate.format(date) : "");
    const caption = s.narrow ? detail.replace(/(?:Clinical|Patient) note/, "Note").replace("Order or referral", "Order") : detail;
    return '<g class="map-node ' + esc(n.kind) + (central ? " central" : "") + (selected ? " chosen" : "") +
      '" role="button" tabindex="0" aria-label="' + esc(n.title) + '" aria-pressed="' + selected +
      '" data-node="' + esc(n.id) + '" transform="translate(' + x + " " + y + ')">' +
      "<title>" + esc(n.title + " · " + detail) + '</title><circle r="' + (r + 6) + '" fill="transparent"/>' +
      '<circle class="node-ring" r="' + (r + 5) + '"/><circle class="dot" r="' + r + '"/>' +
      '<svg class="node-icon" aria-hidden="true" x="' + (-iconSize / 2) + '" y="' + (-iconSize / 2) +
      '" width="' + iconSize + '" height="' + iconSize +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
      drawing(symbol) + "</svg>" +
      '<text class="node-title" text-anchor="middle">' + lines.map((line, i) =>
        '<tspan x="0" y="' + (r + 19 + i * 16) + '">' + esc(line) + "</tspan>"
      ).join("") +
      '</text><text class="node-caption" text-anchor="middle" y="' + (r + 19 + lines.length * 16) + '">' +
      esc(caption) + "</text></g>";
  }).join("");
  return '<svg id="canvas" aria-label="Interactive health map" viewBox="0 0 ' + width + " " + height +
    '"><g id="world" transform="translate(' +
    s.panX + " " + s.panY + ") scale(" + s.zoom + ')">' + links +
    dots + "</g></svg>";
}

// The initial map stays still. Start the force simulation only after an
// intentional drag, using the original branch positions as gentle anchors.
export function enableDragging(svg, s) {
  const d3 = globalThis.d3, world = svg.querySelector("#world");
  const elements = [...svg.querySelectorAll("[data-node]")];
  const points = elements.map(el => {
    const id = el.dataset.node, [x, y] = s.positions[id];
    return { id, x, y, homeX: x, homeY: y, el };
  });
  const byId = new Map(points.map(n => [n.id, n]));
  const links = [...svg.querySelectorAll("[data-edge]")].map(el => {
    const {from, to, index} = el.dataset;
    const a = byId.get(from), b = byId.get(to);
    return { el, from, to, index: Number(index), source: a, target: b, distance: Math.hypot(a.x-b.x, a.y-b.y) };
  });
  const sim = d3.forceSimulation(points).stop()
    .force("links", d3.forceLink(links).distance(l => l.distance).strength(.32))
    .force("spacing", d3.forceCollide(s.narrow ? 27 : 40))
    .force("x", d3.forceX(n => n.homeX).strength(.05))
    .force("y", d3.forceY(n => n.homeY).strength(.05))
    .velocityDecay(.45).on("tick", paint);
  function paint() {
    const bounds = svg.viewBox.baseVal;
    for (const n of points) {
      n.x = Math.max(26, Math.min(bounds.width - 26, n.x));
      n.y = Math.max(27, Math.min(bounds.height - 35, n.y));
      s.positions[n.id] = [n.x, n.y];
      n.el.setAttribute("transform", `translate(${n.x} ${n.y})`);
    }
    s.manual = s.positions;
    for (const link of links) {
      const { path, labelX, labelY } = edgeShape(link, s.positions, link.index);
      for (const line of link.el.querySelectorAll("path")) line.setAttribute("d", path);
      const label = link.el.querySelector("text");
      label.setAttribute("x", labelX);
      label.setAttribute("y", labelY);
    }
  }
  let held, origin, moved, suppressClick = false;
  function point(e) {
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(world.getScreenCTM().inverse());
  }
  svg.addEventListener("pointerdown", e => {
    const el = e.target.closest("[data-node]");
    if (!el || e.button !== 0 || !e.isPrimary) return;
    suppressClick = false;
    held = byId.get(el.dataset.node);
    const p = point(e);
    origin = { x: e.clientX, y: e.clientY, dx: held.x - p.x, dy: held.y - p.y, pointer: e.pointerId };
    moved = false;
  });
  function move(e) {
    if (!held || e.pointerId !== origin.pointer) return;
    if (!moved && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < 5) return;
    if (!moved) {
      moved = true;
      held.el.setPointerCapture(e.pointerId);
      svg.classList.add("dragging");
      sim.alpha(.55).alphaTarget(.18).restart();
    }
    const p = point(e), bounds = svg.viewBox.baseVal;
    held.fx = Math.max(26, Math.min(bounds.width - 26, p.x + origin.dx));
    held.fy = Math.max(27, Math.min(bounds.height - 35, p.y + origin.dy));
    held.x = held.fx;
    held.y = held.fy;
    paint();
  }
  function release(e) {
    if (!held || e.pointerId !== origin.pointer) return;
    if (moved) {
      held.homeX = held.x;
      held.homeY = held.y;
      held.fx = held.fy = null;
      sim.force("x").x(n => n.homeX);
      sim.force("y").y(n => n.homeY);
      sim.alphaTarget(0);
      svg.classList.remove("dragging");
      suppressClick = true;
    }
    held = null;
  }
  svg.addEventListener("click", e => {
    if (suppressClick && e.detail !== 0) {
      suppressClick = false;
      e.stopPropagation();
    }
  }, true);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", release);
  return () => {
    sim.stop();
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", release);
    window.removeEventListener("pointercancel", release);
  };
}
