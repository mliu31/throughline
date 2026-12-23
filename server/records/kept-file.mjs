// A file the patient added, of any kind. The app reads and shows a PDF, PNG or JPEG. Every other kind is kept whole as it
// arrived and handed back as a file, to open in its own program.
export const otherFile = "application/octet-stream";
const endings = { "application/pdf": /\.pdf$/i, "image/png": /\.png$/i, "image/jpeg": /\.jpe?g$/i };
export const shownInBrowser = (mime) => Object.hasOwn(endings, mime || "");

// The record's title is the file's name without its ending. A kind the app cannot show keeps its ending beside the title,
// because that is what says which program opens it.
export function paperName(fileName, mime) {
  const name = String(fileName || "").replace(/\s+/g, " ").trim();
  if (shownInBrowser(mime)) return { title: name.replace(endings[mime], "") };
  const ending = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toLowerCase();
  return ending ? { title: name.slice(0, -ending.length - 1).trim(), ending } : { title: name };
}
// The name a kept file is handed back under: its title and its ending, without the marks a file name cannot hold.
export function fileNameOf({ title, ending }) {
  const name = String(title || "").replace(/[\\/:*?"<>|\p{C}]+/gu, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "") || "file";
  return /^[a-z0-9]{1,8}$/.test(ending || "") ? name + "." + ending : name;
}
