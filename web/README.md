# The pages

TypeScript, React, Vite, TanStack Router, React Aria and D3. The Node server in `../server` reads and saves everything. These pages only draw it. The look is `src/styles.css`.

- `npm run dev` serves these pages at http://localhost:5173 and shows edits at once.
- `npm run types` checks the types. `npm run build` makes the files the app ships with, in `dist/`.
- `npm run test:pages` runs the pages' tests. Each sits beside the file it tests, such as `src/areas/map/map-words.test.ts`.

## Where things are

| Folder | What it holds |
|---|---|
| `src/lib` | `api` (every question to the server), `store` (the records, `reload()`), `types` (what the server sends), `text` (dates and words), `files` (what a note says) |
| `src/ui` | Shared pieces: `Icon`, `parts` (buttons, tags, rows, folds), `form` (fields, dropdowns, the searchable list), `popup` |
| `src/areas` | One folder for each part of the app |
| `src/nav.ts`, `src/router.tsx`, `src/popups.ts` | Pages and their addresses, and every popup by name |
| `tools/look.mjs` | Looks at the real app in a hidden browser that can never save anything |
| `../shared/words.js`, `../shared/history.js` | Plain logic shared with the server |

## Rules

- **Words.** Text from a record goes through `shown()` or `<Pieces>`, which set its parts apart by space instead of dots. What a person edits never does, so it is saved unchanged.
- **Reading.** `useDb()` and `useEvents()` in components, `db()` in handlers. After a save, call `reload()`. Never keep a second copy of the records.
- **Saving.** `api("entries", body)`. Throw, and the open popup (or the message at the bottom) says what went wrong. `<Form>` and `<Button>` already catch.
- **Popups.** `openPopup("record", { id })`, with `{ back: true }` for an arrow back. Each is made of `<Popup title>`. One popup at a time. A popup that must clean up uses `useOnClose`.
- **Pages.** What a page is filtered by lives in its address: `setSearch("/timeline", { kind })`. `go`, `showVisit` and `showRecords` move around.
- **Components over copies.** One idea has one component. If `ui/` has it, use it.
- **Logic apart from drawing.** Anything with a rule in it goes in a plain `.ts` file with relative imports that end in `.ts`, and has a test beside it.
- An area's own styles go in its folder. `styles.css` is for what more than one area uses.
