import { documents, keptFileKind, names, personName, personShown, refusal, shorten } from "../../../../shared/words.js";
import { countLabel, fmt, line } from "../../lib/text.ts";
import type { RecordNode, State } from "../../lib/types.ts";
import type { Gap } from "./received.ts";

// A scan's images, counted as in its popup.
const scanned = (text: string) => text.replace(/(?:^| · )(\d+) sets? · (\d+) images?$/, (all, sets, images) =>
  (all.startsWith(" · ") ? " · " : "") + images + (images === "1" ? " image" : " images") + " in " + sets + (sets === "1" ? " set" : " sets"));
// On a card, a value that already names its label ("Significance: Tier 1: Strong significance") is said alone.
const own = (piece: string) => { const [name, ...rest] = piece.split(": "), value = rest.join(": "); return value && value.toLowerCase().includes(name!.toLowerCase()) ? value : piece; };

// The first line of what a record says, cut at a whole piece, short enough to show in full on a narrow card.
function firstLine({ text, title, kind }: RecordNode) {
  if (!text || text === title) return "";
  const first = text.split("\n")[0]!, scan = kind === "imaging";
  // A scan's kind ("X-ray") is not said again when its title names it.
  const pieces = (scan ? scanned(first) : first).split(" · ").filter((piece, i) => !(scan && i === 0 && names(title, piece))).map(own);
  let said = "";
  for (const piece of pieces) {
    if (said && (said + " · " + piece).length > 64) break;
    said = said ? said + " · " + piece : shorten(piece, 64);
  }
  return said;
}

// The one short line under a card's title. Everything else is in its popup.
export function cardLine(file: RecordNode, gaps: Gap[] | undefined, db: Pick<State, "sources" | "patient">): string {
  // The Empty tag says a record came with nothing inside it. Only a partial record needs words for what is missing.
  if (gaps?.length && !gaps.every((gap) => gap.absent)) return gaps.map((gap) => gap.title).join(" and ") + " not received. " + [...new Set(gaps.map((gap) => refusal(gap.reason)))].join(" ");
  // A file kept as it is has no words of its own. Its card says what kind it is.
  if (file.kind === "scan" && file.mime === "application/octet-stream") return keptFileKind(file.ending);
  const text = firstLine(file), day = file.requestedFor?.slice(0, 10) ?? "";
  // Repeated orders share a title. The visit each one came from tells them apart.
  const order = file.resourceType === "ServiceRequest" && line(file.encounterReferences?.[0]?.display, day.length === 10 && day !== file.date?.slice(0, 10) && "Requested for " + fmt(day, true));
  // A visit's card says what it was for, which tells apart two visits of one day. A canceled or missed one says so first.
  const fact = (name: string) => line(...file.facts?.find(([label]) => label === name)?.[1] || []);
  const forWhat = file.resourceType === "Encounter" && !text && line(fact("Status"), fact("Why"));
  const doneAt = file.parent && db.sources[file.source];
  const said = line(doneAt && "Done at " + doneAt.name, order || text || forWhat);
  if (said) return said;
  const files = documents(file.attachments).length;
  if (files) return countLabel(files, "file");
  const person = personName(file.author);
  return person && person.toLowerCase() !== String(file.title).toLowerCase() ? personShown(person, db.patient) : "";
}
