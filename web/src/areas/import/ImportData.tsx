import { useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { Button } from "../../ui/parts.tsx";
import { clearFailure, failure, note, openPopup, Popup, useOnClose } from "../../ui/popup.tsx";
import { asKept, droppedFiles, noScans, sendScans, sorted, type Progress } from "./bringing.ts";
import { scans as server } from "./server.ts";

// A disc's own files are left out, so a folder can come to nothing. A file chosen by itself comes to nothing only when it is empty or a program.
const nothing = ({ programs = 0, empty = 0, inFolder = false }) => inFolder ? "Nothing in that folder could be imported. To keep one file from it as it is, choose the file itself."
  : programs && !empty ? programs === 1 ? "That is a program, not a record." : "Those are programs, not records."
  : empty && !programs ? empty === 1 ? "That file is empty." : "Those files are empty." : "Nothing here could be imported.";

// One place to bring files in, of any kind. What is inside decides where they go: scans to the scan import, and every other file to the visit form.
// A PDF or a photo is read to fill the form in. Any other kind is kept as it is.
// A browser picker opens files or a folder, never both. Attach opens files and ZIPs. A folder or a disc comes in by dropping it.
// With nothing to drop, a visit can still be typed in.
export function ImportData({ error }: { error?: string }) {
  const [over, setOver] = useState(false), [progress, setProgress] = useState<Progress | null>(null), stop = useRef<(() => void) | null>(null), closed = useRef(false);
  useLayoutEffect(() => { if (error) failure(error); }, [error]);
  useOnClose(() => { closed.current = true; stop.current?.(); });

  // A drop with both scans and paper does the scans first. The paper records wait, and open once the scans are saved.
  const bring = async (files: File[], inside?: Set<File>) => {
    const { scans, papers, programs, empty } = await sorted(files, inside);
    if (closed.current) return;
    if (!scans.length) return papers.length ? openPopup("visitForm", { files: papers }) : failure(nothing({ programs, empty, inFolder: !!inside?.size }));
    clearFailure();
    setProgress({ value: 0, words: "Looking for scans…" });
    const run = sendScans(scans, setProgress, server);
    stop.current = run.stop;
    try {
      const kept = await run.done;
      if (!kept) return;
      openPopup("scanReview", { ...kept, papers });
    } catch (problem) {
      stop.current = null;
      setProgress(null);
      // A ZIP with no scans in it is some other kind of file, such as a document, and is kept like any other.
      const kept = (problem as Error).message === noScans ? scans.filter((file) => !inside?.has(file)).map(asKept) : [];
      if (!papers.length && !kept.length) return failure(problem);
      // The scans failed, but the other files in the same drop can still be added.
      openPopup("visitForm", { files: [...papers, ...kept] });
      if (!kept.length) note((problem as Error).message);
    }
  };
  const drag = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    // Moving over the words or the button inside still counts as over the box.
    if (e.type === "dragleave" && e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setOver(e.type === "dragenter" || e.type === "dragover");
    if (e.type === "drop") droppedFiles(e.dataTransfer.items).then(({ files, inside }) => bring(files, inside)).catch(() => note("That folder could not be read."));
  };
  if (progress) return <Popup title="Adding Scans"><p role="status" data-scanprogress>{progress.words}</p>
    <progress className="scanprogress" max={1} value={progress.value} aria-label="Progress" /></Popup>;
  return <Popup title="Import Data" back={() => openPopup("addData", {})}>
    <div className={"scandrop" + (over ? " over" : "")} data-importdrop onDragEnter={drag} onDragOver={drag} onDragLeave={drag} onDrop={drag}><p>Drop files, a folder or a scan disc here</p>
      <label className="btn">Attach<input type="file" multiple data-importfiles onChange={(e) => {
        const files = [...e.target.files || []];
        // So the same files can be chosen again after a problem.
        e.target.value = "";
        if (files.length) bring(files).catch(() => failure(nothing({})));
      }} /></label></div>
    <p className="importmanual">No scan or document? <Button look="textbtn" onPress={() => openPopup("visitForm", {})}>Enter a visit manually</Button></p></Popup>;
}
