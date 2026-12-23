// Says in plain words what a set of pictures is for. Fixed rules on the settings the scanner wrote into the file, so the same file always gives the same line.
// The scanner's numbers come first and the name given by the technologist second. When they disagree, or nothing fits, the line says less.
const list = (value) => [value].flat().flatMap((item) => String(item?.Alphabetic ?? item ?? "").split("\\")).map((item) => item.trim().toUpperCase()).filter(Boolean);
const number = (value) => {
  const first = [value].flat()[0];
  return first === undefined || first === null || first === "" ? NaN : Number(first);
};

// Which way the slices face. Several directions in one set means there is no single view.
function view(headers) {
  const found = new Set();
  for (const { ImageOrientationPatient: o } of headers) {
    const [a, b, c, d, e, f] = [o].flat().map(Number);
    if (![a, b, c, d, e, f].every(Number.isFinite)) return { name: "", ways: 0 };
    const facing = [b * f - c * e, c * d - a * f, a * e - b * d].map(Math.abs), most = Math.max(...facing);
    found.add((most < 0.94 ? "tilted " : "") + ["side view", "front view", "crosswise view"][facing.indexOf(most)]);
  }
  return { name: found.size === 1 ? [...found][0] : "", ways: new Set([...found].map((name) => name.replace("tilted ", ""))).size };
}

function mri(head, name, kind) {
  const tr = number(head.RepetitionTime), te = number(head.EchoTime), ti = number(head.InversionTime), method = list(head.ScanningSequence), options = list(head.ScanOptions);
  const numbers = [["repetition", tr], ["echo", te], ["inversion", ti]].filter(([, n]) => n > 0).map(([label, n]) => label + " " + Math.round(n) + " ms").join(", ");
  const settings = numbers && "Scanner settings: " + numbers + ".";
  const say = (purpose, why) => ({ purpose, why: [why, settings].filter(Boolean).join(" ") });
  if (kind.includes("ADC") || /\badc\b/i.test(name)) return say("Map of water movement", "Calculated from the diffusion pictures (ADC).");
  if (kind.includes("DIFFUSION") || number(head.DiffusionBValue) > 0 || /\b(dwi|diffusion|dti)\b/i.test(name)) return say("Water movement in tissue", "Diffusion pictures.");
  if (/\b(mra|mrv|tof|angio\w*)\b/i.test(name)) return say("Blood vessels", "Named as a blood vessel scan.");
  if (/\b(swi|swan|swip|venobold)\b/i.test(name)) return say("Traces of blood and iron", "Susceptibility pictures.");
  if (/\b(perfusion|pwi|dsc|asl)\b/i.test(name)) return say("Blood flow", "Named as a blood flow scan.");
  if (/\bmrcp\b/i.test(name)) return say("Bile and pancreas ducts", "Named as a bile duct scan (MRCP).");
  if (kind.includes("FAT") && !kind.includes("WATER")) return say("Fat on its own", "One of a set that separates fat from water (Dixon).");
  if (["IN_PHASE", "OUT_PHASE", "OPP_PHASE"].some((word) => kind.includes(word)) || /\b(in|out|opp\w*)[ _-]?(of[ _-]?)?phase\b/i.test(name)) return say("Fat inside tissue", "In-phase or out-of-phase pictures (Dixon).");

  // T1, T2 and the rest, from the timing. Gradient scans are timed too differently for these limits, so those go by name.
  const named = /\bflair\b/i.test(name) ? (/\bt1\b/i.test(name) ? "T1" : "FLAIR") : /stir\b|\btirm\b/i.test(name) ? "STIR" : /\b(t1\w*|mprage|bravo|vibe|lava|spgr|thrive)\b/i.test(name) ? "T1"
    : /\bt2(\*|\b|w)/i.test(name) ? "T2" : /\b(pd|proton)\w*\b/i.test(name) ? "PD" : "";
  const spin = method.includes("SE") && !method.includes("GR");
  let measured = "";
  if (method.includes("IR") && spin && ti > 0) measured = ti >= 80 && ti <= 300 ? "STIR" : ti >= 1500 && te >= 60 ? "FLAIR" : ti >= 600 && ti < 1500 && te <= 40 ? "T1" : "";
  else if (spin && !method.includes("IR")) measured = te <= 30 && tr > 0 && tr <= 1000 ? "T1" : tr >= 1800 && te >= 50 ? "T2" : tr >= 1800 && te > 0 ? "PD" : "";
  // Intermediate pictures are called T2 at some hospitals and PD at others.
  const close = measured && named && [measured, named].sort().join() === "PD,T2";
  const type = measured && named && measured !== named && !close ? "" : measured || named;
  const noFat = type === "STIR" || options.includes("FS") || kind.includes("WATER") || /\b(fat[ _-]?sat\w*|fs|spair|spir|water)\b/i.test(name);
  const agent = list(head.ContrastBolusAgent).join(" "), dye = (agent && !/^(no|none|n\/a|without)\b/i.test(agent)) || /\bpost[ _-]?(gad\w*|con\w*|c)\b|\+ ?c\b|\bc\+|\bgad\w*\b/i.test(name);
  const how = (label) => label + (measured ? " pictures, recognised by their timing." : " pictures, recognised by name.");
  if (type === "T1" && dye) return say("What takes up contrast dye", how("T1"));
  if (type === "T1") return say(noFat ? "Anatomy, with fat darkened" : "Anatomy", how("T1"));
  if (type === "STIR") return say("Fluid and swelling", how("STIR") + " Fat is darkened.");
  if (type === "FLAIR") return say("Swelling and scars, with normal fluid darkened", how("FLAIR"));
  if (type === "T2") return say(noFat ? "Fluid and swelling" : "Fluid and anatomy", how("T2") + (noFat ? " Fat is darkened." : ""));
  if (type === "PD") return say(noFat ? "Cartilage, ligaments and fluid" : "Cartilage and ligaments", how("Proton density") + (noFat ? " Fat is darkened." : ""));
  return say("", measured && named ? "The name and the timing disagree, so the purpose is left out." : "The file does not say enough to tell the purpose.");
}

function ct(head, name, kind) {
  const kernel = list(head.ConvolutionKernel).join(" "), agent = list(head.ContrastBolusAgent).join(" "), dye = agent && !/^(no|none|n\/a|without)\b/i.test(agent) ? ", with contrast dye" : "";
  const say = (purpose, why) => ({ purpose: purpose + dye, why: why + (kernel ? " Sharpness setting: " + kernel + "." : "") });
  if (/\bdose\b/i.test(name)) return { record: true, purpose: "Radiation dose record", why: "Named as a dose report." };
  if (/\b(cta|angio\w*)\b/i.test(name)) return say("Blood vessels", "Named as a blood vessel scan.");
  // Siemens names end in a sharpness number, such as B70f or Br64. Higher is sharper.
  const sharpness = Number(/\b[BHIJ][A-Z]?(\d\d)/.exec(kernel)?.[1]);
  if (/\blungs?\b/i.test(name + " " + kernel)) return say("Lung detail", "Recognised by its name or sharpness setting.");
  if (/\bbone/i.test(name + " " + kernel)) return say("Bone detail", "Recognised by its name or sharpness setting.");
  if (sharpness >= 60) return say("Fine detail, such as bone or lung", "Recognised by its sharpness setting.");
  if (/\b(soft|std|standard)/i.test(name + " " + kernel) || sharpness < 50) return say("Organs and soft tissue", "Recognised by its name or sharpness setting.");
  return say("", "The file does not say enough to tell the purpose.");
}

function xray(head, name) {
  const words = list(head.ViewPosition).join(" ") + " " + name.toUpperCase();
  const side = /\bFROG/.test(words) ? "Hip turned outward" : /\b(LAT|LATERAL|LL|RL|LLD|RLD)\b/.test(words) ? "Side view" : /\b(OBL\w*|LAO|RAO|LPO|RPO)\b/.test(words) ? "Angled view"
    : /\b(AP|PA)\b/.test(words) ? "Front view" : /\b(SUNRISE|AXIAL|MERCHANT|SKYLINE)\b/.test(words) ? "View along the joint" : "";
  const how = /\b(STANDING|UPRIGHT|ERECT|WEIGHT.?BEARING|WB)\b/.test(words) ? "standing" : /\b(SUPINE|RECUMBENT)\b/.test(words) ? "lying down" : /\bFLEX\w*/.test(words) ? "bending forward" : /\bEXT(ENSION)?\b/.test(words) ? "bending back" : "";
  return { purpose: [side, how].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase()), why: side || how ? "From the view recorded with the X-ray." : "The file does not say which view this is." };
}

const others = { US: "Ultrasound pictures", PT: "How active tissue is", NM: "How active tissue is", XA: "Moving X-ray", RF: "Moving X-ray", BMD: "Bone density", SR: "Written measurements" };
// `headers` describe the pictures of one set. `purpose` is empty when the file does not say enough.
export function scanPurpose(headers) {
  const head = headers[0] || {}, type = list(head.Modality)[0] || "", name = [list(head.SeriesDescription)[0], list(head.ProtocolName)[0]].find(Boolean) || "", kind = list(head.ImageType);
  if (["CR", "DX", "RG"].includes(type)) return xray(head, name);
  if (type === "MG") {
    const words = list(head.ViewPosition).join(" ") + " " + name;
    return { purpose: /\bMLO\b/.test(words) ? "Angled view" : /\bCC\b/.test(words) ? "View from above" : "", why: "From the view recorded with the mammogram." };
  }
  if (!["MR", "CT"].includes(type)) return { purpose: others[type] || "", why: "From the type of scan." };
  const { name: facing, ways } = view(headers);
  if (kind.includes("LOCALIZER") || ways === 3 || /\b(loc|localizer|localiser|scout|survey|topogram|surview|plane ?loc\w*)\b/i.test(name)) {
    return { purpose: "Quick pictures for positioning", why: "Used to plan the rest of the scan." };
  }
  const found = (type === "MR" ? mri : ct)(head, name.replaceAll("_", " "), kind);
  // Worded as what the pictures are good at, so nobody reads the line as something found in their body.
  const purpose = found.purpose && !found.record ? "For seeing " + found.purpose[0].toLowerCase() + found.purpose.slice(1) : found.purpose;
  return { purpose: [purpose, facing].filter(Boolean).join(" · ").replace(/^./, (c) => c.toUpperCase()), why: found.why };
}
