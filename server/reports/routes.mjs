// A report about one problem, for a doctor, and the links that share it.
import { randomUUID } from "node:crypto";
import * as reports from "./report.mjs";

export default ({ token, hash, readerPort, eventsFor }) => {
  // Whether the app lists a problem the records name for this workspace now. Worked out only when one of those is asked for.
  const found = (db) => (id) => eventsFor(db).problems.some((problem) => problem.found && problem.id === id);
  return {
    "POST /api/report-words": { apply: (next, { body }) => { reports.keepWords(next, body.problem, body.words, found(next)); } },
    "POST /api/share": {
      apply: (next, { body, host }) => {
        const secret = token(), s = reports.share(next, body, { id: randomUUID(), hash: hash(secret), found: found(next) });
        const base = process.env.SHARE_BASE_URL || ("http://" + host.split(":")[0] + ":" + readerPort);
        return { url: base.replace(/\/$/, "") + "/s/" + secret, expires: s.expires };
      },
    },
    "POST /api/revoke": {
      apply: (next, { body }) => {
        const s = next.shares.find((s) => s.id === body.id);
        if (!s) throw Error("Link not found.");
        s.revoked = true;
      },
    },
  };
};
