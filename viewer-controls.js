// Runs inside the OHIF scan viewer. Makes it move like a map: drag to move, pinch to zoom, two fingers to change slice, and buttons to pick a plane.
(() => {
  const planes = [
    ["scan", "As scanned", "The original slices, at their sharpest"],
    ["coronal", "Front", "Slices from front to back (coronal)"],
    ["sagittal", "Side", "Slices from side to side (sagittal)"],
    ["axial", "Top", "Slices from head to foot (axial)"],
    ["all", "All three", "All three planes. Drag a line to move that slice."],
  ];
  let plane = "scan", shown = "", scrolled = 0;
  const grid = () => window.services.viewportGridService, csViewport = (id) => window.services.cornerstoneViewportService.getCornerstoneViewport(id);
  const active = () => { const state = grid().getState(); return state.viewports.get(state.activeViewportId); };
  const viewportAt = (target) => {
    const element = target.closest?.(".cornerstone-viewport-element");
    return element && window.cornerstone?.getEnabledElement(element)?.viewport;
  };

  // A pinch on a trackpad arrives as a wheel event with ctrlKey set. The point under the fingers stays put.
  const zoom = (viewport, event) => {
    const box = viewport.element.getBoundingClientRect(), point = [event.clientX - box.left, event.clientY - box.top];
    const camera = viewport.getCamera(), full = viewport.getZoom();
    if (!camera.parallelScale) return;
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
    const wanted = Math.exp(-Math.max(-40, Math.min(40, pixels)) * 0.01), factor = Math.max(0.5, Math.min(30, full * wanted)) / full;
    const before = viewport.canvasToWorld(point);
    viewport.setCamera({ parallelScale: camera.parallelScale / factor });
    const after = viewport.canvasToWorld(point), shift = (from) => from.map((n, i) => n + before[i] - after[i]), now = viewport.getCamera();
    viewport.setCamera({ focalPoint: shift(now.focalPoint), position: shift(now.position) });
    viewport.render();
  };
  // Trackpads send many small steps, so one slice per event would fly through the scan. A mouse wheel click is still one slice.
  const changeSlice = (viewport, event) => {
    const pixels = event.deltaY * (event.deltaMode === 1 ? 40 : 1);
    if (Math.sign(pixels) !== Math.sign(scrolled)) scrolled = 0;
    scrolled += Math.max(-40, Math.min(40, pixels));
    if (Math.abs(scrolled) < 40) return;
    window.cornerstone.utilities.scroll(viewport, { delta: Math.sign(scrolled), volumeId: viewport.getVolumeId?.() });
    scrolled = 0;
  };
  window.addEventListener("wheel", (event) => {
    const viewport = viewportAt(event.target);
    if (!viewport?.getCamera) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.ctrlKey) zoom(viewport, event);
    else changeSlice(viewport, event);
  }, { capture: true, passive: false });

  // The viewer opens a picture on a double-click only. One click should be enough.
  window.addEventListener("click", (event) => {
    const picture = event.target.closest?.("[data-cy^=study-browser-thumbnail]");
    if (!picture || event.detail > 1 || event.target.closest("button, [role=menuitem]")) return;
    if (!active()?.displaySetInstanceUIDs?.includes(picture.id.replace("thumbnail-", ""))) picture.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  }, true);

  const setTools = () => {
    const run = (toolName, group) => window.commandsManager.runCommand("setToolActiveToolbar", { toolName, toolGroupIds: [group] });
    run("Pan", "default");
    const lines = window.services.toolGroupService.getToolGroup("mpr")?.getToolInstance("Crosshairs");
    if (lines) lines._getReferenceLineColor = (id) => colors[["plane-sagittal", "plane-coronal", "plane-axial"].indexOf(id)] || "#fff";
    run(plane === "all" ? "Crosshairs" : "Pan", "mpr");
  };
  const show = (next, displaySets = active()?.displaySetInstanceUIDs) => {
    if (!displaySets?.length) return;
    plane = next;
    shown = displaySets.join();
    const views = next === "all" ? ["axial", "sagittal", "coronal"] : [next];
    grid().setLayout({
      numRows: 1, numCols: views.length, activeViewportId: "plane-" + views[0], isHangingProtocolLayout: true,
      findOrCreateViewport: (position) => ({
        displaySetInstanceUIDs: displaySets, displaySetOptions: displaySets.map(() => ({})),
        viewportOptions: { viewportId: "plane-" + views[position], toolGroupId: next === "all" ? "mpr" : "default",
          ...(next === "scan" ? { viewportType: "stack" } : { viewportType: "volume", orientation: views[position], initialImageOptions: { preset: "middle" } }) },
      }),
    });
    // The lines between planes can only be drawn once all the pictures are up.
    const ready = (tries) => views.every((v) => csViewport("plane-" + v)?.getCamera?.().parallelScale) ? setTools() : tries && setTimeout(ready, 100, tries - 1);
    setTimeout(ready, 100, 100);
    draw();
  };
  const fit = () => {
    for (const id of grid().getState().viewports.keys()) {
      const viewport = csViewport(id);
      if (!viewport?.getCamera) continue;
      const before = viewport.getCamera().focalPoint;
      viewport.resetCamera({ resetPan: true, resetZoom: true });
      // Resetting also returns to the middle of the scan. Go back to the slice that was showing.
      const { focalPoint, position, viewPlaneNormal } = viewport.getCamera();
      const depth = viewPlaneNormal.reduce((sum, n, i) => sum + n * (before[i] - focalPoint[i]), 0), back = (from) => from.map((n, i) => n + viewPlaneNormal[i] * depth);
      viewport.setCamera({ focalPoint: back(focalPoint), position: back(position) });
      viewport.render();
    }
  };

  // Where am I? Scan files give every picture a position in the body, in millimetres: x runs to the patient's left, y to the back, z to the head.
  const colors = ["#ff5a5a", "#4fd66b", "#5b9dff"], axes = [["Left", [1, 0, 0]], ["Back", [0, 1, 0]], ["Head", [0, 0, 1]]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], add = (a, b, by = 1) => a.map((n, i) => n + b[i] * by), minus = (a, b) => add(a, b, -1);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const colorOf = (normal) => colors[normal.map(Math.abs).reduce((best, n, i, all) => (n > all[best] ? i : best), 0)];
  // The three ways to look at the whole body: across is to the right of the picture, down is towards its bottom.
  const looks = [
    { name: "From the front", across: [1, 0, 0], down: [0, 0, -1] },
    { name: "From the side", across: [0, 1, 0], down: [0, 0, -1] },
    { name: "From above", across: [1, 0, 0], down: [0, 1, 0] },
  ];
  // Position of one original picture, or nothing when the file has none, as with X-rays.
  const placed = (imageId) => {
    const at = imageId && window.cornerstone.metaData.get("imagePlaneModule", imageId);
    if (!at?.imagePositionPatient || !at.rowCosines || at.usingDefaultValues || at.isDefaultValueSetForRowCosine) return;
    const across = [...at.rowCosines].map((n) => n * at.columnPixelSpacing), down = [...at.columnCosines].map((n) => n * at.rowPixelSpacing);
    const corner = add(add([...at.imagePositionPatient], across, -0.5), down, -0.5), wide = across.map((n) => n * at.columns), tall = down.map((n) => n * at.rows);
    return { imageId, frame: at.frameOfReferenceUID, across, down, corner, size: Math.hypot(...wide) * Math.hypot(...tall), normal: cross([...at.rowCosines], [...at.columnCosines]),
      center: add(add(corner, wide, 0.5), tall, 0.5), corners: [corner, add(corner, wide), add(add(corner, wide), tall), add(corner, tall)] };
  };
  // The outline of the slice a view is showing.
  const sliceOf = (viewport) => {
    if (viewport.type === "stack") return placed(viewport.getCurrentImageId?.());
    const box = viewport.getImageData?.(), camera = viewport.getCamera?.();
    if (!box?.direction || !camera?.viewPlaneNormal) return;
    const n = [...camera.viewPlaneNormal], sides = [0, 1, 2].map((i) => Array.from(box.direction).slice(i * 3, i * 3 + 3).map((c) => c * box.spacing[i] * box.dimensions[i]));
    const points = [];
    for (let axis = 0; axis < 3; axis++) for (const a of [0, 1]) for (const b of [0, 1]) {
      const from = add(add([...box.origin], sides[(axis + 1) % 3], a), sides[(axis + 2) % 3], b), slope = dot(sides[axis], n);
      const along = Math.abs(slope) < 1e-6 ? -1 : dot(minus(camera.focalPoint, from), n) / slope;
      if (along >= 0 && along <= 1) points.push(add(from, sides[axis], along));
    }
    if (points.length < 3) return;
    const center = points.reduce((sum, p) => add(sum, p, 1 / points.length), [0, 0, 0]), u = [...camera.viewUp], v = cross(n, u), angle = (p) => Math.atan2(dot(minus(p, center), v), dot(minus(p, center), u));
    return { frame: viewport.getFrameOfReferenceUID?.(), normal: n, center, corners: points.sort((a, b) => angle(a) - angle(b)) };
  };
  // For each way of looking, the picture that shows the most of the body, from the middle of its set. Usually the quick positioning scan.
  const overviews = new Map();
  const overview = (frame) => {
    if (overviews.has(frame)) return overviews.get(frame);
    const source = window.extensionManager.getActiveDataSource()[0], all = [];
    for (const set of window.services.displaySetService.getActiveDisplaySets()) {
      let ids = [];
      try { ids = source.getImageIdsForDisplaySet(set) || []; } catch { /* Not a set of pictures. */ }
      for (const id of ids) { const at = placed(id); if (at && at.frame === frame) all.push(at); }
    }
    if (!all.length) return [];
    const found = looks.map((look) => {
      const facing = cross(look.across, look.down), fits = all.filter((at) => Math.abs(dot(at.normal, facing)) > 0.85), biggest = Math.max(...fits.map((at) => at.size));
      const set = fits.filter((at) => at.size > biggest * 0.95).sort((a, b) => dot(a.center, facing) - dot(b.center, facing));
      return { ...look, facing, at: set[set.length >> 1], extent: all.flatMap((at) => at.corners) };
    });
    overviews.set(frame, found);
    for (const look of found) if (look.at) paint(look.at.imageId).then((picture) => { look.picture = picture; later(); }, () => { /* The outline alone still shows the position. */ });
    return found;
  };
  // One original picture as a small greyscale canvas, with the darkest and brightest few points ignored.
  const paint = async (imageId) => {
    const image = await window.cornerstone.imageLoader.loadAndCacheImage(imageId), pixels = image.getPixelData(), count = image.rows * image.columns;
    if (pixels.length !== count) throw Error("Not a greyscale picture");
    const sorted = Float32Array.from(pixels).sort(), low = sorted[Math.floor(count * 0.02)], high = Math.max(low + 1, sorted[Math.floor(count * 0.99)]);
    const canvas = Object.assign(document.createElement("canvas"), { width: image.columns, height: image.rows }), pen = canvas.getContext("2d"), out = pen.createImageData(image.columns, image.rows);
    for (let i = 0; i < count; i++) {
      const grey = ((pixels[i] - low) / (high - low)) * 255;
      out.data.set([grey, grey, grey, 255], i * 4);
    }
    pen.putImageData(out, 0, 0);
    return canvas;
  };
  const sharp = (canvas, width, height) => {
    const scale = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * scale)) Object.assign(canvas, { width: Math.round(width * scale), height: Math.round(height * scale) });
    const pen = canvas.getContext("2d");
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.clearRect(0, 0, width, height);
    return [pen, scale];
  };

  const map = document.createElement("div"), mapSize = 150;
  map.id = "body-map";
  const toggle = Object.assign(document.createElement("button"), { type: "button", onclick: () => { map.classList.toggle("closed"); later(); } });
  const tiles = [0, 1].map(() => {
    const figure = document.createElement("figure"), canvas = document.createElement("canvas"), caption = document.createElement("figcaption");
    figure.append(canvas, caption);
    const tile = { figure, canvas, caption };
    // Click or drag on the body to move the slice there.
    const go = (event) => {
      const { look, toWorld } = tile, state = grid().getState(), viewport = csViewport(state.activeViewportId), slice = viewport && sliceOf(viewport);
      if (!look || !slice) return;
      const box = canvas.getBoundingClientRect(), [a, d] = toWorld(event.clientX - box.left, event.clientY - box.top), n = slice.normal;
      const slope = dot(n, look.across) ** 2 + dot(n, look.down) ** 2;
      if (slope < 0.1) return; // This slice faces you here, so there is no line to move.
      const distance = (a - dot(slice.center, look.across)) * dot(n, look.across) + (d - dot(slice.center, look.down)) * dot(n, look.down);
      if (viewport.type === "stack") {
        const wanted = dot(slice.center, n) + distance, spots = viewport.getImageIds().map((id, index) => ({ index, at: placed(id) })).filter(({ at }) => at && Math.abs(dot(at.normal, n)) > 0.99);
        const nearest = spots.sort((x, y) => Math.abs(dot(x.at.center, n) - wanted) - Math.abs(dot(y.at.center, n) - wanted))[0];
        if (nearest) window.cornerstone.utilities.jumpToSlice(viewport.element, { imageIndex: nearest.index });
      } else {
        const box3 = viewport.getImageData(), middle = [0, 1, 2].reduce((sum, i) => add(sum, Array.from(box3.direction).slice(i * 3, i * 3 + 3), (box3.spacing[i] * box3.dimensions[i]) / 2), [...box3.origin]);
        const half = [0, 1, 2].reduce((sum, i) => sum + Math.abs(dot(Array.from(box3.direction).slice(i * 3, i * 3 + 3), n)) * box3.spacing[i] * box3.dimensions[i] / 2, 0) - 0.01;
        const { focalPoint, position } = viewport.getCamera(), now = dot(minus(focalPoint, middle), n), by = Math.max(-half, Math.min(half, now + distance)) - now;
        viewport.setCamera({ focalPoint: add(focalPoint, n, by), position: add(position, n, by) });
        viewport.render();
      }
    };
    canvas.onpointerdown = (event) => { canvas.setPointerCapture(event.pointerId); go(event); };
    canvas.onpointermove = (event) => { if (event.buttons & 1) go(event); };
    map.append(figure);
    return tile;
  });
  map.prepend(toggle);

  const drawTile = (tile, look, slices) => {
    const [pen, scale] = sharp(tile.canvas, mapSize, mapSize);
    const flat = (p) => [dot(p, look.across), dot(p, look.down)];
    const edges = (look.at ? look.at.corners : look.extent).map(flat).concat(slices.flatMap((s) => s.corners.map(flat)));
    const [left, top] = [0, 1].map((i) => Math.min(...edges.map((e) => e[i]))), [right, bottom] = [0, 1].map((i) => Math.max(...edges.map((e) => e[i])));
    const zoomed = (mapSize - 8) / Math.max(right - left, bottom - top), x0 = mapSize / 2 - ((left + right) / 2) * zoomed, y0 = mapSize / 2 - ((top + bottom) / 2) * zoomed;
    const spot = (p) => { const [a, d] = flat(p); return [x0 + a * zoomed, y0 + d * zoomed]; };
    Object.assign(tile, { look, toWorld: (x, y) => [(x - x0) / zoomed, (y - y0) / zoomed] });
    if (look.picture) {
      const [x, y] = spot(look.at.corner), [ax, ay] = flat(look.at.across), [dx, dy] = flat(look.at.down);
      pen.setTransform(ax * zoomed * scale, ay * zoomed * scale, dx * zoomed * scale, dy * zoomed * scale, x * scale, y * scale);
      pen.drawImage(look.picture, 0, 0, look.picture.width, look.picture.height);
      pen.setTransform(scale, 0, 0, scale, 0, 0);
    }
    for (const { corners, normal } of slices) {
      pen.beginPath();
      corners.map(spot).forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)));
      pen.closePath();
      pen.strokeStyle = pen.fillStyle = colorOf(normal);
      pen.globalAlpha = 0.16;
      pen.fill();
      pen.globalAlpha = 1;
      pen.lineWidth = 2;
      pen.lineJoin = "round";
      pen.stroke();
    }
    tile.caption.textContent = look.name;
    tile.canvas.style.cursor = slices.some((s) => dot(s.normal, look.across) ** 2 + dot(s.normal, look.down) ** 2 > 0.1) ? "crosshair" : "default";
  };

  // Three coloured arrows showing which way the body is turned in each view.
  const triads = new Map();
  const drawTriad = (id, viewport) => {
    if (!triads.has(id)) {
      const canvas = Object.assign(document.createElement("canvas"), { className: "body-axes" });
      document.body.append(canvas);
      triads.set(id, canvas);
    }
    const size = 128, middle = size / 2, canvas = triads.get(id), box = viewport.element.getBoundingClientRect(), [pen] = sharp(canvas, size, size), camera = viewport.getCamera();
    Object.assign(canvas.style, { left: box.left + 6 + "px", top: box.bottom - size - 72 + "px" });
    const up = [...camera.viewUp], towards = [...camera.viewPlaneNormal], across = cross(up, towards).map((n) => (viewport.flipHorizontal || camera.flipHorizontal ? -n : n));
    const drawn = axes.map(([name, way], i) => ({ name, color: colors[i], x: dot(way, across), y: -dot(way, up), near: dot(way, towards) })).sort((a, b) => a.near - b.near);
    pen.font = "600 11px Inter, system-ui, sans-serif";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.lineCap = "round";
    const label = (text, x, y, color) => { pen.lineWidth = 3; pen.strokeStyle = "#000"; pen.strokeText(text, x, y); pen.fillStyle = color; pen.fillText(text, x, y); };
    for (const { name, color, x, y, near } of drawn) {
      const length = Math.hypot(x, y), tip = [middle + x * 32, middle + y * 32];
      pen.strokeStyle = pen.fillStyle = color;
      if (length < 0.3) {
        // Pointing at you: a dot. Pointing away: a ring.
        pen.beginPath();
        pen.arc(middle, middle, 5, 0, 7);
        pen.lineWidth = 2;
        if (near > 0) pen.fill(); else { pen.fillStyle = "#000"; pen.fill(); pen.stroke(); }
        const free = drawn.filter((d) => Math.hypot(d.x, d.y) >= 0.3), away = [-Math.sign(free.reduce((sum, d) => sum + d.x, 0)) || 1, -Math.sign(free.reduce((sum, d) => sum + d.y, 0)) || 1];
        label(name, middle + away[0] * 20, middle + away[1] * 13, color);
        continue;
      }
      pen.lineWidth = 3;
      pen.beginPath();
      pen.moveTo(middle, middle);
      pen.lineTo(...tip);
      pen.stroke();
      const [ux, uy] = [x / length, y / length];
      pen.beginPath();
      pen.moveTo(tip[0] + ux * 8, tip[1] + uy * 8);
      pen.lineTo(tip[0] - uy * 5, tip[1] + ux * 5);
      pen.lineTo(tip[0] + uy * 5, tip[1] - ux * 5);
      pen.fill();
      label(name, Math.max(16, Math.min(size - 16, tip[0] + ux * 23)), Math.max(7, Math.min(size - 7, tip[1] + uy * 15)), color);
    }
  };

  const drawMap = () => {
    const state = grid().getState(), shownViews = [...state.viewports.keys()].map((id) => ({ id, viewport: csViewport(id) })).filter(({ viewport }) => viewport?.getCamera);
    const slices = shownViews.map((view) => ({ ...view, slice: sliceOf(view.viewport) })).filter(({ slice }) => slice);
    for (const [id, canvas] of triads) if (!slices.some((view) => view.id === id)) { canvas.remove(); triads.delete(id); }
    for (const { id, viewport } of slices) drawTriad(id, viewport);
    const main = slices.find(({ id }) => id === state.activeViewportId) || slices[0], found = main ? overview(main.slice.frame) : [];
    map.hidden = !found.length;
    if (map.hidden) return;
    const last = shownViews.at(-1).viewport.element.getBoundingClientRect();
    Object.assign(map.style, { top: last.top + 34 + "px", left: last.right - map.offsetWidth - 16 + "px" });
    const closed = map.classList.contains("closed");
    toggle.textContent = closed ? "Show body map" : "Hide body map";
    toggle.setAttribute("aria-expanded", String(!closed));
    if (closed) return;
    // Front and side when the scan has them. Otherwise whichever whole-body pictures exist.
    const order = [...found.filter((look) => look.at), ...found.filter((look) => !look.at)].slice(0, 2);
    tiles.forEach((tile, i) => drawTile(tile, order[i], slices.map(({ slice }) => slice)));
  };
  let waiting = false;
  function later() {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => {
      waiting = false;
      try { drawMap(); } catch (error) { console.warn("The body map could not be drawn.", error); }
    });
  }

  const bar = document.createElement("div");
  bar.id = "plane-bar";
  const style = document.createElement("style");
  style.textContent = `#plane-bar { position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); z-index: 40; display: flex; flex-direction: column; align-items: center; gap: 6px; font: 14px/1.3 Inter, system-ui, sans-serif; }
    #plane-bar div { display: flex; gap: 2px; padding: 4px; border-radius: 10px; background: #041c4a; box-shadow: 0 2px 12px #000a; }
    #plane-bar button { padding: 7px 13px; border-radius: 7px; color: #fff; white-space: nowrap; }
    #plane-bar button:hover:enabled { background: #123a7d; }
    #plane-bar button:focus-visible { outline: 2px solid #5acce6; }
    #plane-bar button[aria-pressed=true] { background: #5acce6; color: #04122e; }
    #plane-bar button:disabled { opacity: .4; }
    #plane-bar p { margin: 0; padding: 2px 8px; border-radius: 6px; background: #000a; color: #c8d6f0; font-size: 12px; white-space: nowrap; }
    #body-map { position: fixed; z-index: 30; padding: 4px; border-radius: 10px; background: #041c4ae6; box-shadow: 0 2px 12px #000a; color: #c8d6f0; font: 12px/1.3 Inter, system-ui, sans-serif; user-select: none; }
    #body-map[hidden], #body-map.closed figure { display: none; }
    #body-map button { width: 100%; padding: 4px 8px; border-radius: 6px; color: #fff; }
    #body-map button:hover { background: #123a7d; }
    #body-map button:focus-visible { outline: 2px solid #5acce6; }
    #body-map figure { margin: 4px 0 0; text-align: center; }
    #body-map canvas { display: block; width: 150px; height: 150px; border-radius: 6px; background: #000; touch-action: none; }
    [data-purpose] { height: auto !important; }
    [data-purpose]::after { content: attr(data-purpose); padding: 0 6px 8px 8px; color: #a9d8ff; font: 11px/1.35 Inter, system-ui, sans-serif; text-align: left; }
    [data-purpose][class*="170px"]::after { margin-top: -14px; }
    .body-axes { position: fixed; z-index: 20; width: 128px; height: 128px; pointer-events: none; }`;
  const button = (label, title, act) => Object.assign(document.createElement("button"), { type: "button", textContent: label, title, onclick: act });
  const row = document.createElement("div"), hint = document.createElement("p");
  const choices = planes.map(([id, label, title]) => Object.assign(button(label, title, () => show(id)), { plane: id }));
  row.append(...choices, button("Fit", "Show the whole picture again", fit));
  bar.append(hint, row);
  function draw() {
    const sets = (active()?.displaySetInstanceUIDs || []).map((id) => window.services.displaySetService.getDisplaySetByUID(id));
    const solid = sets.length > 0 && sets.every((set) => set?.isReconstructable);
    for (const choice of choices) {
      choice.setAttribute("aria-pressed", String(choice.plane === plane));
      choice.disabled = choice.plane !== "scan" && !solid;
      if (choice.disabled) choice.title = "These pictures can't be turned into other planes";
      else choice.title = planes.find(([id]) => id === choice.plane)[2];
    }
    hint.textContent = plane === "all" ? "Drag a line to pick a slice · Pinch to zoom · Two fingers to change slice" : "Drag to move · Pinch to zoom · Two fingers to change slice";
  }

  // What each set of pictures is for, worked out by throughline and sent with the list of scans.
  const purposes = new Map();
  const describe = () => {
    for (const picture of document.querySelectorAll("[data-cy^=study-browser-thumbnail]")) {
      const about = purposes.get(window.services.displaySetService.getDisplaySetByUID(picture.id.replace("thumbnail-", ""))?.SeriesInstanceUID);
      if (!about?.purpose || picture.dataset.purpose === about.purpose) continue;
      picture.dataset.purpose = about.purpose;
      picture.title = about.purpose + ". " + about.why;
    }
  };
  const describeSets = async () => {
    const address = new URL(new URLSearchParams(location.search).get("url"), location.href);
    if (address.origin !== location.origin) return;
    for (const study of (await (await fetch(address)).json()).studies) for (const set of study.series) purposes.set(set.SeriesInstanceUID, set.about);
    describe();
    // The viewer redraws this list as pictures load and when its layout changes.
    new MutationObserver(describe).observe(document.body, { childList: true, subtree: true });
  };

  const start = () => {
    let first;
    try { first = active()?.displaySetInstanceUIDs?.length && csViewport(grid().getState().activeViewportId); } catch { /* The viewer is still starting. */ }
    if (!first) return setTimeout(start, 200);
    document.head.append(style);
    document.body.append(bar, map);
    // These events stay on the picture they belong to, so listen on the way down.
    for (const name of ["CORNERSTONE_CAMERA_MODIFIED", "CORNERSTONE_STACK_NEW_IMAGE", "CORNERSTONE_VOLUME_NEW_IMAGE", "CORNERSTONE_IMAGE_RENDERED"]) window.addEventListener(name, later, true);
    window.addEventListener("resize", later);
    later();
    describeSets().catch((error) => console.warn("The scans could not be described.", error));
    shown = active().displaySetInstanceUIDs.join();
    setTools();
    draw();
    grid().subscribe(grid().EVENTS.GRID_STATE_CHANGED, () => {
      later();
      const sets = active()?.displaySetInstanceUIDs || [];
      if (!sets.length || sets.join() === shown) return;
      // A different set of pictures was picked. Keep the plane if those pictures allow it.
      const solid = sets.every((id) => window.services.displaySetService.getDisplaySetByUID(id)?.isReconstructable);
      shown = sets.join();
      setTimeout(show, 0, solid ? plane : "scan", sets);
    });
  };
  start();
})();
