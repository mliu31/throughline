import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { shown } from "../../lib/text.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Model } from "../model/Model.tsx";
import { drawn, endingOf } from "../model/fit.ts";
import { otherFile } from "./bringing.ts";
import type { Choice } from "./paperForm.ts";

// The place on the page to mark. A new one each time a box is gone into, so the page moves back to it.
export interface Pointing { choice: Choice | undefined }
interface Sheet { number: number; page: PDFPageProxy; shape: string; drawn: () => void; failed: (error: unknown) => void }
const longest = 20, steps = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
// The reader is large, so it is fetched only when a PDF is opened, from where the older pages get it too.
const reader = "/vendor/pdf.mjs", worker = "/vendor/pdf.worker.mjs";
async function openPdf(file: File) {
  const pdfjs = await import(/* @vite-ignore */ reader) as typeof import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false });
}

// The paper record beside the form, drawn here so the form can point to where each detail came from.
// `broken` is a page that cannot be shown, and `said` that the form has already told why.
export function PaperPages({ file, url, pointing, broken, onBroken, said }: { file: File; url?: string; pointing: Pointing | null; broken: boolean; onBroken: () => void; said: boolean }) {
  const isPdf = file.type === "application/pdf", frame = useRef<HTMLDivElement>(null);
  const [sheets, setSheets] = useState<Sheet[]>([]), [total, setTotal] = useState(0), [on, setOn] = useState(1), [zoom, setZoom] = useState(1), [dragging, setDragging] = useState(false), [flat, setFlat] = useState(false);
  useEffect(() => {
    if (!isPdf) return;
    let live = true, close = () => {};
    const draw = async () => {
      const task = await openPdf(file);
      close = () => void task.destroy();
      if (!live) return close();
      const doc: PDFDocumentProxy = await task.promise, count = Math.min(doc.numPages, longest);
      if (live) setTotal(count);
      // One page after another, so the first is there at once.
      for (let number = 1; live && number <= count; number++) {
        const page = await doc.getPage(number), { width, height } = page.getViewport({ scale: 1 });
        if (live) await new Promise<void>((drawn, failed) => setSheets((was) => [...was, { number, page, shape: width + " / " + height, drawn, failed }]));
      }
    };
    draw().catch(() => { if (live) onBroken(); });
    return () => { live = false; close(); };
  }, [file, isPdf]); // eslint-disable-line

  // Zoom keeps the middle of what the patient was looking at in the middle.
  const middle = useRef<{ x: number; y: number } | null>(null);
  const resize = (next: number) => {
    const el = frame.current!;
    middle.current = { x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth, y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight };
    setZoom(next);
  };
  useLayoutEffect(() => {
    const el = frame.current!, at = middle.current;
    if (!at) return;
    middle.current = null;
    el.scrollLeft = at.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = at.y * el.scrollHeight - el.clientHeight / 2;
  }, [zoom]);
  // A zoomed page can be dragged around, as well as scrolled.
  const grab = (e: PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1 || e.button !== 0) return;
    const el = e.currentTarget, start = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    setDragging(true);
    const move = (m: globalThis.PointerEvent) => { el.scrollLeft = start.left - (m.clientX - start.x); el.scrollTop = start.top - (m.clientY - start.y); };
    const stop = () => { setDragging(false); removeEventListener("pointermove", move); removeEventListener("pointerup", stop); };
    addEventListener("pointermove", move);
    addEventListener("pointerup", stop);
  };
  // Which page is in view: the one across the middle of the frame.
  const follow = () => {
    const el = frame.current!, half = el.getBoundingClientRect().top + el.clientHeight / 2;
    setOn(Math.max(1, [...el.children].filter((sheet) => sheet.getBoundingClientRect().top <= half).length));
  };

  // A box gone into before its page was drawn is shown once it is.
  const from = pointing?.choice, ready = !!from?.box && (isPdf ? sheets.some(({ number }) => number === from.page) : from.page === 1);
  const mark = pointing && from?.box && ready ? { box: from.box, unsure: !!from.unsure, page: from.page! } : null;
  useEffect(() => {
    const el = frame.current!, sheet = mark && el.children[mark.page - 1] as HTMLElement | undefined;
    if (!sheet) return;
    const [left, top] = mark.box;
    el.scrollTo({ top: sheet.offsetTop + top * sheet.clientHeight - el.clientHeight / 3, left: sheet.offsetLeft + left * sheet.clientWidth - 24, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [pointing, ready]); // eslint-disable-line
  const times = useRef(0), last = useRef(pointing);
  if (last.current !== pointing) { last.current = pointing; times.current++; }
  const marked = (page: number) => mark?.page === page && <div key={times.current} className={"vf-mark" + (mark.unsure ? " unsure" : "")} style={spot(mark.box)} />;

  // A file kept as it is has no page. A 3D scan is drawn, and any other kind gets the mark for a file. Its name says which one this is.
  if (file.type === otherFile) {
    const solid = drawn(endingOf(file.name)) && !flat;
    return <div className="vf-page"><div ref={frame} className={"vf-pageframe vf-kept" + (solid ? " vf-solid" : "")} data-pages data-kept>
      {solid ? <Model from={file} label={"3D scan: " + file.name} onFail={() => setFlat(true)} /> : <Icon name="note" size={40} />}<span>{shown(file.name)}</span></div></div>;
  }
  return <div className="vf-page">
    <div ref={frame} className={"vf-pageframe" + (zoom > 1 ? " zoomed" : "") + (dragging ? " dragging" : "")} data-pages role="img" aria-label="The paper record" style={{ "--zoom": zoom } as object} onPointerDown={grab} onScroll={follow}>
      {broken ? said ? <div className="vf-noshow"><Icon name="note" size={40} /></div> : <p className="vf-nopage">This {isPdf ? "PDF" : "photo"} could not be shown here.</p> : isPdf ? sheets.map((sheet) => <PdfSheet key={sheet.number} sheet={sheet} zoom={zoom}>{marked(sheet.number)}</PdfSheet>)
        : <div className="vf-sheetpage" data-page="1"><img alt="" src={url} onError={onBroken} />{marked(1)}</div>}</div>
    {!broken && <div className="vf-pagebar"><span className="vf-pagecount" data-pagecount aria-live="polite">{!!total && "Page " + Math.min(on, total) + " of " + total}</span>
      <div className="vf-zoom" role="group" aria-label="Page size">
        <button type="button" data-zoom="-1" aria-label="Zoom out" title="Zoom out" disabled={zoom <= steps[0]!} onClick={() => resize(steps.findLast((step) => step < zoom) ?? zoom)}><Icon name="minus" size={16} /></button>
        <button type="button" data-zoom="0" aria-label="Fit the page to the width" title="Fit to width" onClick={() => resize(1)}><span data-zoomed>{Math.round(zoom * 100)}%</span></button>
        <button type="button" data-zoom="1" aria-label="Zoom in" title="Zoom in" disabled={zoom >= steps.at(-1)!} onClick={() => resize(steps.find((step) => step > zoom) ?? zoom)}><Icon name="plus" size={16} /></button></div></div>}</div>;
}
const spot = ([left, top, right, bottom]: NonNullable<Choice["box"]>, pad = 0.006) =>
  ({ left: (left - pad) * 100 + "%", top: (top - pad) * 100 + "%", width: (right - left + pad * 2) * 100 + "%", height: (bottom - top + pad * 2) * 100 + "%" });

// One page, drawn sharp enough for the size it is shown at. Zooming in draws it again, larger.
function PdfSheet({ sheet, zoom, children }: { sheet: Sheet; zoom: number; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), width = useRef(0);
  useEffect(() => {
    let live = true;
    const draw = async () => {
      const flat = sheet.page.getViewport({ scale: 1 }), want = Math.min(box.current!.clientWidth * devicePixelRatio, 4000);
      if (width.current < want * 0.95) {
        const view = sheet.page.getViewport({ scale: want / flat.width }), fresh = document.createElement("canvas");
        [fresh.width, fresh.height] = [Math.ceil(view.width), Math.ceil(view.height)];
        await sheet.page.render({ canvas: fresh, canvasContext: fresh.getContext("2d")!, viewport: view }).promise;
        if (!live || !canvas.current) return;
        // Copied over in one step, so the page never blinks.
        [canvas.current.width, canvas.current.height] = [fresh.width, fresh.height];
        canvas.current.getContext("2d")!.drawImage(fresh, 0, 0);
        width.current = fresh.width;
      }
      sheet.drawn();
    };
    const later = setTimeout(() => draw().catch(sheet.failed), width.current ? 150 : 0);
    return () => { live = false; clearTimeout(later); };
  }, [sheet, zoom]);
  return <div ref={box} className="vf-sheetpage" data-page={sheet.number} style={{ aspectRatio: sheet.shape }}><canvas ref={canvas} />{children}</div>;
}
