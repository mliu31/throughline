// Tests what each set of pictures in a scan is said to be for.

import test from "node:test";
import assert from "node:assert/strict";
import { scanPurpose } from "./scan-purpose.mjs";

test("Each set of pictures says what it is for, from the scanner's own settings", () => {
  const front = [1, 0, 0, 0, 0, -1], tilted = [1, 0, 0, 0, 0.71, -0.71], across = [1, 0, 0, 0, 1, 0], side = [0, 1, 0, 0, 0, -1];
  const mr = (name, rest, way = front) => scanPurpose([{ Modality: "MR", SeriesDescription: name, ScanningSequence: "SE", ImageOrientationPatient: way, ...rest }]).purpose;
  assert.equal(mr("Obl COR T1", { RepetitionTime: 600, EchoTime: 10 }, tilted), "For seeing anatomy · tilted front view");
  assert.equal(mr("COR STIR", { ScanningSequence: ["SE", "IR"], RepetitionTime: 3500, EchoTime: 41, InversionTime: 170 }), "For seeing fluid and swelling · front view");
  assert.equal(mr("AX T2 FAT SAT", { RepetitionTime: 4320, EchoTime: 63, ScanOptions: "FS" }, across), "For seeing fluid and swelling · crosswise view");
  assert.equal(mr("T2 SAG", { RepetitionTime: 3500, EchoTime: 94 }, side), "For seeing fluid and anatomy · side view");
  assert.equal(mr("Series 4", { RepetitionTime: 600, EchoTime: 10 }), "For seeing anatomy · front view");
  assert.equal(mr("AX FLAIR", { ScanningSequence: ["SE", "IR"], RepetitionTime: 9000, EchoTime: 120, InversionTime: 2500 }, across), "For seeing swelling and scars, with normal fluid darkened · crosswise view");
  assert.equal(mr("T1 POST GAD", { RepetitionTime: 600, EchoTime: 10 }), "For seeing what takes up contrast dye · front view");
  assert.equal(mr("WATER: T1 Lava-Flex", { ScanningSequence: "GR", RepetitionTime: 7, EchoTime: 3, ImageType: ["DERIVED", "PRIMARY", "DIXON", "WATER"] }), "For seeing anatomy, with fat darkened · front view");
  // A name that contradicts the timing, or a file that says little, gets no claim about the purpose.
  assert.equal(mr("T1", { RepetitionTime: 4000, EchoTime: 100 }), "Front view");
  assert.equal(mr("Series 4", { ScanningSequence: "GR", RepetitionTime: 7, EchoTime: 3 }), "Front view");
  assert.equal(scanPurpose([{ Modality: "MR" }]).purpose, "");
  assert.equal(scanPurpose([]).purpose, "");
  assert.equal(scanPurpose([front, side, across].map((way) => ({ Modality: "MR", SeriesDescription: "Scan", ImageOrientationPatient: way }))).purpose, "Quick pictures for positioning");
  assert.equal(scanPurpose([{ Modality: "CR", SeriesDescription: "L-SPINE LAT STANDING" }]).purpose, "Side view, standing");
  assert.equal(scanPurpose([{ Modality: "CT", SeriesDescription: "CHEST", ConvolutionKernel: "LUNG", ImageOrientationPatient: across }]).purpose, "For seeing lung detail · crosswise view");
});
