import { api, sendFile } from "../../lib/api.ts";
import { paperLimit, type Review, type ScanServer } from "./bringing.ts";
import type { PageWords } from "./paperForm.ts";

export const scans: ScanServer = {
  start: () => api("imaging-start", {}),
  send: (id, file) => sendFile("imaging-file?id=" + encodeURIComponent(id), file),
  review: (id) => api<Review>("imaging?id=" + encodeURIComponent(id)),
  cancel: (id) => void api("imaging-cancel", { id }).catch(() => {}),
};
// What a paper record says. One that cannot be read still opens the form, with the reason.
export const readPaper = async (file: File, signal: AbortSignal): Promise<PageWords> => {
  try {
    if (file.size > paperLimit) throw Error("It is over 100 MB.");
    return await sendFile<PageWords>("paper-read", file, signal);
  } catch (error) { return { problem: "failed", message: (error as Error).message }; }
};
// A file to save with its visit, as the server takes it.
export async function fileData(file: File) {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(Error("This file could not be read."));
    reader.readAsDataURL(file);
  });
  return { fileName: file.name, data: url.split(",")[1] };
}
