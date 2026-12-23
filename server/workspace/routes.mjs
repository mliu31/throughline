// Which workspace is open, and what the pages read from it.
import { HttpError } from "../http/http.mjs";

export default ({ profiles, keepSessions, state, eventsFor, suggestionsFor, suggesting, visitWords, readTheRest, gather, shareOnlyHere }) => ({
  "GET /api/state": { ask: ({ db, owner }) => ({ ...state(db), gather: gather.status(owner), shareOnlyHere }) },
  "GET /api/suggestions": {
    ask: ({ db }) => ({ suggestions: visitWords.has(db) ? suggestionsFor(db) : state(db).suggestions, suggesting: suggesting(db) }),
  },
  "GET /api/events": {
    ask: ({ db, key }) => {
      readTheRest(key);
      return eventsFor(db);
    },
  },
  "POST /api/workspace": {
    ask: ({ body, session }) => {
      if (!Object.hasOwn(profiles, body.open)) throw new HttpError(400, "Choose a workspace.");
      session.profile = body.open;
      keepSessions();
      return {};
    },
  },
});
