# The server

Everything Node runs. It reads and saves the records, and the pages in `web/` only draw what it sends. The two sides share the plain logic in `shared/` and meet nowhere else.

## Where things are

| Folder | What it holds |
|---|---|
| `server.mjs` | Starts the app. It only puts the parts together: opens the records, makes each part from what it needs, collects the routes and listens. |
| `mcp.mjs`, `key.mjs`, `restore.mjs` | The other things a person runs: the records tools for an agent, the recovery key, putting a backup back. |
| `dev.mjs` | Runs the app while it is being worked on (`npm run dev`) and starts it again when code in `server/` or `shared/` changes. It checks the files' dates instead of using Node's `--watch`, which leaks memory on Windows once a folder it watches is deleted. |
| `root.mjs` | The one place that knows the project's folder, where `.env`, `.aster` and `.viewer` are. |
| `records/` | The records themselves: what arrived, how it is filed, what a paper says, bringing records in from a portal. |
| `history/` | What the records add up to: events, problems, and which problems a visit may be about. |
| `requests/` | Asking a hospital for records: the letter, where it stands, an agent's drafts. |
| `reports/` | A report about one problem and the links that share it. |
| `workspace/` | A person's whole workspace: loading it, saving it, and what the pages are sent about it. |
| `http/` | How a request is answered: the one-time link and sessions, pages and files, errors and the log. |
| `adapters/` | Everything outside the app, one file for each: the store and its upgrades, the EHR sign-ins, email, fax, the letter as a PDF, paper reading, scans, Jeff, the records folder, the scan viewer. |
| `adapters/hospitals/` | The public lists of health systems, hospital websites and records offices, each beside the code that reads it. |

The pages' areas map onto these: `connect`, `import`, `record` and `records` are `records/`. `map`, `timeline` and `journal` are `history/`. `report` is `reports/`. `requests` is `requests/`.

## The rules

`tests/layout.test.mjs` reads every import in `server/`, `shared/` and `web/src/` and checks these on every `npm test`, so the layout cannot slide back unnoticed.

- **A rule reaches for nothing.** In an area, `routes.mjs` (and `import-routes.mjs`) and `service.mjs` do the work that reaches outside. Every other file is a rule: it uses only other rules, `shared/`, and the parts of Node that only work things out. No disk, no network, no package, no settings. A rule is handed what it needs, such as `files`, and can be tested with no app running. `workspace/` has no rules: all of it loads, saves and sends.
- **An adapter never uses the app back.** It may use the rules. It never uses a route, a service or the site.
- **Only the requests service can send.** Nothing goes out until the patient has read it and pressed Send, and that check is in `requests/service.mjs`, so no other file may use the email or fax adapter.
- **Only `adapters/store.mjs` opens the records file,** and `adapters/migrations.mjs` imports nothing, because a migration that shipped must never change.
- **The pages and the server meet only in `shared/`,** which uses neither.
- **Nothing loops** in the server or in `shared/`. No file is used, however far down the line, by a file it uses.
- **A test sits beside what it tests,** named after it: `schema.mjs` and `schema.test.mjs`. A helper only tests use ends in `.test-help.mjs`. Tests of the whole app are in `tests/`.

## Adding something

- A new route is one entry in its area's `routes.mjs`, and the shape of what it takes goes in `shared/contract.js`.
- A new rule goes in the area it belongs to, takes what it needs as arguments, and gets a test beside it.
- Something new outside the app (a service, a file format, a program) is a new file in `adapters/`. The area's `service.mjs` or `routes.mjs` uses it. A rule never does.
- A file that needs the project's folder asks `root.mjs`. It never works the folder out from where it sits, because files move.
