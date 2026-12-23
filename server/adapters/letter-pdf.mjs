// Draws a records request letter as a PDF, with fonts that can write most names. What the letter says comes from the rules
// in requests/letters.mjs.
import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import { letterHead, letterParts, listed, today } from "../requests/letters.mjs";

const require = createRequire(import.meta.url);
// The fonts built into PDF cannot write every name. These cover most alphabets.
const font = (name) => require.resolve("dejavu-fonts-ttf/ttf/" + name + ".ttf");

export async function letterPdf(request, kind, signature, day = today()) {
  const { person } = request, parts = letterParts(request, kind, day);
  const doc = new PDFDocument({ size: "LETTER", margins: { top: 46, bottom: 46, left: 62, right: 62 }, info: { Title: parts.title, Author: person.name } });
  const chunks = [], done = new Promise((resolve, reject) => doc.on("data", (chunk) => chunks.push(chunk)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject));
  doc.registerFont("plain", font("DejaVuSans")).registerFont("bold", font("DejaVuSans-Bold"));
  doc.font("plain").fontSize(9).text(letterHead(request).from, { lineGap: 1 });
  doc.moveDown(0.8).text(parts.date).moveDown(0.8).text(letterHead(request).to);
  doc.moveDown(0.9).font("bold").fontSize(12).text(parts.title).moveDown(0.5).font("plain").fontSize(9).text(parts.identity, { lineGap: 1.5 });
  for (const item of parts.body) doc.moveDown(0.65).text(item, { lineGap: 1.8 });
  // Keep the signature with its name.
  if (doc.y > doc.page.height - 46 - 100) doc.addPage();
  doc.moveDown(0.9).text("Sincerely,");
  if (signature) {
    doc.image(signature, doc.x, doc.y + 4, { fit: [190, 44] });
    doc.y += 52;
  } else doc.moveDown(0.6).font("bold").text("/s/ " + person.name).font("plain");
  doc.text(parts.closing);
  if (parts.list.length) {
    doc.addPage().font("bold").fontSize(12).text("Scans I already know about").font("plain").fontSize(9).moveDown(0.4)
      .text(parts.listNote).moveDown(0.8);
    for (const item of parts.list) doc.text("• " + listed(item), { lineGap: 2 });
  }
  doc.end();
  return done;
}
