import { shaped } from "./shape.ts";

// Makes a scan ready to draw away from the page, so the page never stops while a large one is worked out. It is sent the
// file's bytes and sends back the shape, or nothing for a file that cannot be drawn.
addEventListener("message", (asked: MessageEvent<ArrayBuffer>) => {
  const send = postMessage as (made: unknown, moved?: Transferable[]) => void;
  let made = null;
  try { made = shaped(asked.data); } catch { /* A file that cannot be read is one that cannot be drawn. */ }
  send(made, made ? [made.points.buffer, made.corners.buffer, made.facings.buffer] : []);
});
