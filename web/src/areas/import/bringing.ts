// Files on their way in: which are scans, which are paper records and which are kept as they are, and sending a disc of scans a few files at a time.
export const paperLimit = 100 * 1024 * 1024;
// A kind the app has no reader for, such as a 3D scan. It is kept whole, and opens in its own program.
export const otherFile = "application/octet-stream";
export const noScans = "No scans could be read from those files.";
export interface ScanStudy {
  uid: string; title: string; type: string; date: string; images: number; place: string; patient: string; birthDate: string;
  saved: boolean; report: string; certain: boolean; otherPerson: boolean; choices: { id: string; title: string; date: string }[];
}
export interface Review { studies: ScanStudy[]; unreadable: number }
export interface Progress { value: number; words: string }

// What a file is, by its first bytes. Its name and the type the browser gives are only a fallback: files from a portal or a disc can have neither.
async function kindOf(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 132).arrayBuffer()), word = (from: number, length: number) => String.fromCharCode(...bytes.slice(from, from + length));
  // Hospitals also hand scans over as a ZIP.
  if (word(128, 4) === "DICM" || word(0, 2) === "PK") return "scan";
  if (word(0, 5) === "%PDF-") return "application/pdf";
  if (word(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (word(0, 3) === "\xff\xd8\xff") return "image/jpeg";
  const ending = /\.(pdf|png|jpe?g)$/i.exec(file.name)?.[1]!.toLowerCase();
  if (/^(application\/pdf|image\/png|image\/jpeg)$/.test(file.type)) return file.type;
  if (ending) return ending === "pdf" ? "application/pdf" : ending === "png" ? "image/png" : "image/jpeg";
  // A program, by how one for Windows starts. It is no record.
  return word(0, 2) === "MZ" ? "program" : otherFile;
}
const typed = (file: File, type: string) => file.type === type ? file : new File([file], file.name, { type });
export const asKept = (file: File) => typed(file, otherFile);
// What the computer leaves in a folder for itself.
const housekeeping = /^(\.|~\$|thumbs\.db$|desktop\.ini$)/i;
// Every file the patient chose is taken, whatever kind it is. `inside` are the files that came in a dropped folder. A folder with
// scans or a program in it is a disc that brought its own viewer, so only its scans and paper records are taken from it.
export async function sorted(files: File[], inside: ReadonlySet<File> = new Set()) {
  const kinds = await Promise.all(files.map(async (file) => ({ file, kind: file.size ? await kindOf(file) : "" })));
  const firstBytes = async (file: File, from: number, length: number) => String.fromCharCode(...new Uint8Array(await file.slice(from, from + length).arrayBuffer()));
  let disc = false;
  for (const { file, kind } of kinds) disc ||= inside.has(file) && (kind === "program" || (kind === "scan" && await firstBytes(file, 128, 4) === "DICM"));
  const scans: File[] = [], papers: File[] = [];
  for (const { file, kind } of kinds) {
    if (kind === "scan") scans.push(file);
    else if (kind === otherFile) { if (!inside.has(file) || (!disc && !housekeeping.test(file.name))) papers.push(asKept(file)); }
    else if (kind && kind !== "program") papers.push(typed(file, kind));
  }
  // How many were left out for being a program or empty, so the patient can be told why nothing came in.
  return { scans, papers, programs: kinds.filter(({ kind }) => kind === "program").length, empty: kinds.filter(({ kind }) => !kind).length };
}
// A dropped folder arrives as a tree. Read every level. `inside` are the files that were in a folder, not dropped themselves.
export async function droppedFiles(items: DataTransferItemList): Promise<{ files: File[]; inside: Set<File> }> {
  const files: File[] = [], inside = new Set<File>();
  const walk = async (entry: FileSystemEntry, within = false) => {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      if (within) inside.add(file);
      return void files.push(file);
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) return;
      for (const child of batch) await walk(child, true);
    }
  };
  // The browser empties the list after the drop, so take everything before waiting.
  const dropped = [...items].filter((item) => item.kind === "file").map((item) => item.webkitGetAsEntry?.() || item.getAsFile());
  for (const item of dropped) if (item && "arrayBuffer" in item) files.push(item); else if (item) await walk(item);
  return { files, inside };
}

export interface ScanServer { start: () => Promise<{ id: string }>; send: (id: string, file: File) => Promise<unknown>; review: (id: string) => Promise<Review>; cancel: (id: string) => void }
// Sends the scans, four at once. `stop` ends it and clears what was sent. `done` gives nothing when it was stopped.
export function sendScans(files: File[], tell: (progress: Progress) => void, server: ScanServer) {
  let over = false, id = "";
  const end = () => { if (over) return; over = true; if (id) server.cancel(id); };
  const run = async (): Promise<{ id: string; review: Review } | null> => {
    ({ id } = await server.start());
    // The popup can close before the import has a number to cancel.
    if (over) { server.cancel(id); return null; }
    const queue = [...files], total = queue.length;
    let sent = 0;
    if (total === 1) tell({ value: 0, words: "Reading the files. A large ZIP can take a few minutes…" });
    const worker = async () => {
      for (let file; !over && (file = queue.shift());) {
        await server.send(id, file);
        if (over) return;
        sent++;
        tell({ value: sent / total, words: total === 1 ? "Reading the files…" : sent.toLocaleString("en-US") + " of " + total.toLocaleString("en-US") + " files read" });
      }
    };
    await Promise.all([1, 2, 3, 4].map(worker));
    if (over) return null;
    const review = await server.review(id);
    if (over) return null;
    if (!review.studies.length) throw Error(noScans);
    // From here on the import belongs to the popup that checks it.
    over = true;
    return { id, review };
  };
  return { done: run().catch((error) => { if (over) return null; end(); throw error; }), stop: end };
}
