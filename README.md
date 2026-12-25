# Throughline

Your medical history, on your own computer. Throughline pulls your records from every health system you use, plus scans and paper records, and keeps them in one encrypted file that only you can open. It is free and non-commercial.

![Overview: a year of care as a calendar, with what it was made of above it](docs/screenshots/overview.png)

| My Health | Whole Story |
| :--- | :--- |
| ![My Health: every kind of care as a row of time, with the one picked beside it](docs/screenshots/my-health.png) | ![Whole Story: everything about one kind of care, the newest first](docs/screenshots/whole-story.png) |
| **Problem Suggestions** | **Records** |
| ![Problem Suggestions: the problems the app suggests for each visit, to take or remove](docs/screenshots/problem-suggestions.png) | ![Records: what each health system sent](docs/screenshots/records.png) |

The pictures show the made-up test patient that Epic and athenahealth publish for developers, not a real person.

## Install and run

You need [Node.js](https://nodejs.org) 22.13 or later. Run these in PowerShell, from the project folder. On a Mac or Linux, write `npm` instead of `npm.cmd`. Only Windows has been tested so far. Linux also needs `secret-tool`, which keeps the recovery key.

Install what the app needs, the first time and whenever its packages change. Leave out `--ignore-scripts` and npm tries to compile the database driver, which fails on a computer with no C++ compiler. The driver comes ready-made, so there is nothing to compile.

```powershell
npm.cmd install --ignore-scripts
```

Fetch the scan viewer, once (48 MB):

```powershell
npm.cmd run viewer
```

Start the app, then open the address it prints. Only that address opens your records, and each one works once. Throughline prints the next.

```powershell
npm.cmd run dev
```

Leave that window open while you use the app. To stop it, press Ctrl+C there. After a change to `.env`, stop it and start it again.

| Command | What it does |
| --- | --- |
| `npm.cmd run key` | Shows your recovery key. Write it down and keep it private. Without it, your records can’t be opened on another computer. |
| `npm.cmd start` | Builds the pages, then runs the app. For using it without working on the code. |
| `npm.cmd test` | Runs every test, with made-up records. |
| `npm.cmd run types` | Checks the pages’ code for mistakes. |

## Read more

- [RUNNING.md](./RUNNING.md): connecting health systems, adding scans and paper, requesting records, and letting an agent read your records.
- [server/README.md](./server/README.md): how the server is laid out, and the rules a test holds it to.
- [web/README.md](./web/README.md): how the pages are put together.
- [CLAUDE.md](./CLAUDE.md): the design principles and the decisions already made.
