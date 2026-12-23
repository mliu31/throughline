import { useEffect, useRef, useState } from "react";
import type { Vector3 } from "three";
import { Wait } from "../../ui/Wait.tsx";
import { framed } from "./fit.ts";
import type { Shape } from "./shape.ts";
import "./model.css";

// A 3D scan, such as a dentist's scan of the teeth, drawn with three.js (https://threejs.org, MIT license), the open source
// library. It is large, so it is fetched only when a scan is shown. Dragging turns the scan, and a double click puts it
// back. A pinch brings it closer, and so does the wheel once the scan has been pressed or with Ctrl held: until then the
// wheel, and a swipe up or down, scroll the page the scan sits in. `from` is a file just chosen, or the address of a saved one.
// A file that cannot be drawn calls `onFail`, and whoever shows it says what it is another way.
export function Model({ from, label, onFail }: { from: File | string; label: string; onFail: () => void }) {
  const box = useRef<HTMLDivElement>(null), [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true, close = () => {};
    const draw = async () => {
      // The scan is made ready away from the page, so the popup it sits in opens at once and the mark's line keeps running.
      const worker = new Worker(new URL("./shape.worker.ts", import.meta.url), { type: "module" });
      close = () => worker.terminate();
      const made = (typeof from === "string" ? fetch(from).then((answer) => { if (!answer.ok) throw Error("The file could not be fetched."); return answer.arrayBuffer(); }) : from.arrayBuffer())
        .then((bytes) => new Promise<Shape | null>((done, failed) => { worker.onmessage = (answer) => done(answer.data); worker.onerror = () => failed(Error("The scan could not be worked out.")); worker.postMessage(bytes, [bytes]); }))
        .finally(() => worker.terminate());
      const [THREE, { OrbitControls }, scan] = await Promise.all([import("three"), import("three/addons/controls/OrbitControls.js"), made]);
      if (!live) return;
      if (!scan) throw Error("This is not a 3D scan the viewer can draw.");
      const { points, size, view } = scan, shape = new THREE.BufferGeometry();
      shape.setAttribute("position", new THREE.BufferAttribute(points, 3));
      shape.setAttribute("normal", new THREE.BufferAttribute(scan.facings, 3));
      shape.setIndex(new THREE.BufferAttribute(scan.corners, 1));

      const frame = box.current!, renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }), canvas = renderer.domElement;
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      const scene = new THREE.Scene(), angle = 32, camera = new THREE.PerspectiveCamera(angle, 1, size / 100, size * 100);
      camera.up.set(...view.up);
      // A scan is an open surface, so both of its sides are drawn. The light comes from above and well to one side of the eye,
      // wherever it looks from, and little light fills in from elsewhere, so the hollows between the teeth are in shade.
      const surface = new THREE.MeshStandardMaterial({ color: 0xece5d6, roughness: 0.8, metalness: 0.04, side: THREE.DoubleSide });
      const lamp = new THREE.DirectionalLight(0xffffff, 2.1);
      lamp.position.set(1.8, 1.4, 0.35);
      camera.add(lamp);
      scene.add(new THREE.Mesh(shape, surface), new THREE.HemisphereLight(0xffffff, 0x30362f, 0.3), camera);

      const controls = new OrbitControls(camera, canvas), paint = () => renderer.render(scene, camera);
      // The whole scan, in the middle of the frame, seen from the way `from` points. Where that put the camera is kept, so
      // a turn can be told from a move closer or to one side: a turn changes neither how far the eye is nor what it looks at.
      let far = 0, placing = false;
      const at = new THREE.Vector3();
      const show = (from: Vector3, most?: number) => {
        const { target, distance } = framed(points, [from.x, from.y, from.z], [camera.up.x, camera.up.y, camera.up.z], angle, (frame.clientWidth || 1) / (frame.clientHeight || 1), 0.08, most);
        controls.target.set(...target);
        camera.position.copy(from).normalize().multiplyScalar(distance).add(controls.target);
        camera.lookAt(controls.target);
        far = distance;
        at.copy(controls.target);
      };
      // From its starting side. `swing` turns the eye a little round it.
      const place = (swing = 0) => {
        placing = true;
        show(new THREE.Vector3(...view.toward).applyAxisAngle(camera.up, swing));
        controls.update();
        placing = false;
      };
      // `turned` is set once the person has turned the scan, and `free` once they have brought it closer or moved it aside.
      // Until it is free the whole scan is kept in view, from whichever side it is seen and whatever size its frame is.
      let turned = false, free = false, settling = 0, held = false;
      const whole = () => show(camera.position.clone().sub(controls.target), 40000);
      const fit = () => {
        const width = frame.clientWidth, height = frame.clientHeight;
        if (!width || !height) return;
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        if (!settling) { if (!turned) place(); else if (!free) whole(); }
        paint();
      };
      controls.minDistance = size * 0.15;
      controls.maxDistance = size * 12;
      controls.addEventListener("change", () => {
        if (!free && !placing) {
          if (Math.abs(camera.position.distanceTo(controls.target) - far) > far * 1e-6 || controls.target.distanceTo(at) > size * 1e-6) free = true;
          else whole();
        }
        paint();
      });
      controls.addEventListener("start", () => { turned = true; cancelAnimationFrame(settling); settling = 0; });
      // A swipe up or down still scrolls the page. A sideways drag turns the scan, and two fingers bring it closer.
      canvas.style.touchAction = "pan-y";
      // The wheel scrolls the page the scan sits in, unless the scan has been pressed or Ctrl is held, which is also how a pinch on a trackpad arrives.
      const wheel = (e: WheelEvent) => { if (!held && !e.ctrlKey) e.stopImmediatePropagation(); };
      const hold = () => { held = true; }, release = () => { held = false; };
      canvas.addEventListener("wheel", wheel, { capture: true, passive: true });
      canvas.addEventListener("pointerdown", hold);
      canvas.addEventListener("pointerleave", release);
      // The arrow keys turn the scan, and plus and minus bring it closer and take it away.
      const turn = (e: KeyboardEvent) => {
        const step = 0.12, away = camera.position.clone().sub(controls.target);
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") away.applyAxisAngle(camera.up, e.key === "ArrowLeft" ? -step : step);
        else if (e.key === "ArrowUp" || e.key === "ArrowDown") away.applyAxisAngle(new THREE.Vector3().crossVectors(camera.up, away).normalize(), e.key === "ArrowUp" ? -step : step);
        else if (e.key === "+" || e.key === "=" || e.key === "-") away.multiplyScalar(e.key === "-" ? 1.15 : 1 / 1.15);
        else if (e.key === "Home") { back(); return e.preventDefault(); }
        else return;
        e.preventDefault();
        turned = true;
        camera.position.copy(controls.target).add(away);
        controls.update();
        paint();
      };
      const back = () => { turned = free = false; place(); paint(); };
      canvas.tabIndex = 0;
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", label);
      canvas.addEventListener("keydown", turn);
      canvas.addEventListener("dblclick", back);
      const watch = new ResizeObserver(fit);
      watch.observe(frame);
      frame.append(canvas);
      fit();
      setReady(true);
      // Once, as it opens, the scan swings a little to one side and settles, which shows it is a shape that turns. People who ask for less motion get it still.
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const began = performance.now(), swing = (now: number) => {
          const part = Math.min(1, (now - began) / 1300);
          place(0.2 * Math.sin(Math.PI * part) ** 2);
          paint();
          settling = part < 1 && !turned ? requestAnimationFrame(swing) : 0;
        };
        settling = requestAnimationFrame(swing);
      }
      close = () => {
        cancelAnimationFrame(settling);
        canvas.removeEventListener("wheel", wheel, { capture: true });
        canvas.removeEventListener("pointerdown", hold);
        canvas.removeEventListener("pointerleave", release);
        watch.disconnect();
        canvas.removeEventListener("keydown", turn);
        canvas.removeEventListener("dblclick", back);
        controls.dispose();
        shape.dispose();
        surface.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
        canvas.remove();
      };
      if (!live) close();
    };
    draw().catch(() => { if (live) onFail(); });
    return () => { live = false; close(); };
  }, [from]); // eslint-disable-line
  return <div ref={box} className={"model3d" + (ready ? " ready" : "")} data-model>{!ready && <Wait now label="Loading the 3D scan" />}</div>;
}
