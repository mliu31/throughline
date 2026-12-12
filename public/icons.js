const paths = {
  map:
    '<circle cx="5" cy="15" r="2.7"/><circle cx="12" cy="5" r="2.7"/><circle cx="19" cy="16" r="2.7"/><path d="m6.5 12.7 4-5.4m3.2.2 3.8 6M8 15.3l8 .6"/>',
  timeline:
    '<path d="M6 3v18m5-15h9m-9 6h6m-6 6h9"/><circle cx="6" cy="6" r="1.6"/><circle cx="6" cy="12" r="1.6"/><circle cx="6" cy="18" r="1.6"/>',
  brief: '<path d="M8 5H5v16h14V5h-3m-7 6h6m-6 4h6"/><rect x="8" y="3" width="8" height="4" rx="1.5"/>',
  source:
    '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 6v6c0 4 16 4 16 0V6M4 12v6c0 4 16 4 16 0v-6"/>',
  journal: '<path d="M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm2 0v18m3-13h5m-5 4h4"/>',
  note: '<path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h6"/>',
  problem: '<path d="M2 12h4l2.5-7 4 14 3.5-11 2 4h4"/>',
  system:
    '<path d="M20.6 4.9a5.5 5.5 0 0 0-7.8 0l-.8.9-.8-.9a5.5 5.5 0 0 0-7.8 7.8L12 21l8.6-8.3a5.5 5.5 0 0 0 0-7.8Z"/><path d="M3.5 12h4l2-3 3 6 2-3h3"/>',
  visit:
    '<path d="M4 3v4a5 5 0 0 0 10 0V3M3 3h3m6 0h3M9 12v3.5a5 5 0 0 0 10 0V13"/><circle cx="19" cy="10.5" r="2.5"/>',
  treatment:
    '<path d="m9 4-6 8a5.5 5.5 0 0 0 8.8 6.6l7-8.6a5.5 5.5 0 0 0-8.8-6.6zM6.8 8.4l8.5 6.5"/><path d="m13 5.6 1-.5"/>',
  test:
    '<path d="M7 3h10m-8 0v7l-5 8a2 2 0 0 0 1.8 3h12.4a2 2 0 0 0 1.8-3l-5-8V3M7 15h10"/><circle cx="10" cy="18" r=".6"/>',
  condition: '<path d="M12 3v18M3 12h18"/>',
  scan: '<path d="M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5m0-4h18"/>',
  systems: '<path d="m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5m-18 5 9 5 9-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  external: '<path d="M7 17 18 6M7 6h11v11"/>',
  down: '<path d="m7 10 5 5 5-5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.35 6.65M20 4v7h-7"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m14.5 14.5 5 5"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  expand: '<path d="M8 3H3v5m13-5h5v5m0 8v5h-5m-8 0H3v-5"/>',
  focus:
    '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="2"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/>',
  share:
    '<circle cx="18" cy="5" r="3"/><circle cx="5" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8 10.5 7-4M8 13.5l7 4"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  link:
    '<path d="m10 13 4-4M8 15l-1 1a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2 2 1-1a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0"/>',
  shield: '<path d="m12 2 8 3v6c0 5-4 8-8 11-4-3-8-6-8-11V5z"/><path d="m8 12 3 3 5-6"/>',
  folder: '<path d="M3 6h7l2 2h9v12H3z"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  pen: '<path d="m4 20 1-6L16 3l5 5L10 19zm9-14 5 5"/>',
  grip: '<path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke-width="3.5"/>',
  filter:
    '<path d="M3 7h8m4 0h6M3 17h3m5 0h10"/><circle cx="13" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  spark: '<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  clinic: '<path d="M4 21V6h16v15M9 21v-5h6v5m-3-13v5m-2.5-2.5h5"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
  hand:
    '<path d="M7 12V6a1.4 1.4 0 0 1 3 0v5-7a1.4 1.4 0 0 1 3 0v7-6a1.4 1.4 0 0 1 3 0v6-4a1.4 1.4 0 0 1 3 0v8c0 9-9 9-12 4l-3-5a1.5 1.5 0 0 1 2-2l2 2"/>',
};
export const drawing = (k) => paths[k] || paths.note;
export const icon = (k, s = 18) =>
  '<svg aria-hidden="true" width="' + s + '" height="' + s +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
  drawing(k) + "</svg>";
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]),
  );
export const kinds = {
  document: "Clinical note",
  request: "Service request",
  problem: "Problem",
  system: "Body system",
  visit: "Visit",
  test: "Test",
  treatment: "Treatment",
  request: "Order or referral",
  note: "Patient note",
  condition: "Condition",
  scan: "Paper record",
};
