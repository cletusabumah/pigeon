# What We Learned

Our weekly log — what we did, accomplished, and learned building Pigeon.  
We update every **Sunday** after the demo. One section per week.

**Founders:** Alex Mutua (product, frontend, security) · Cletus Abumah (backend, OCR, database)

---

## How to use this file

Each week, we copy the template below, fill it in, and keep previous weeks for history. This becomes our interview material and project memory.

```markdown
## Week N — [dates]

### Weekly goal
What we planned on Monday.

### What we did
- Bullet list of tasks completed.

### What we accomplished
- Shippable outcomes (features, docs, deploys, tests).

### What we learned
- Technical lessons, user feedback, mistakes, surprises.

### Blockers
- What slowed us down and how we handled it.

### Next week
- Top 3 priorities for Monday.
```

---

## Pre-build — Planning phase (through June 2026)

### Weekly goal

Define product vision, documentation, team structure, and master plan before writing code.

### What we did

- Wrote product vision, MVP spec, roadmap, and step-by-step master plan.
- Documented why Pigeon wins vs existing scoresheet scanners (archive, dashboard, coaches, organizers).
- Defined team roles, 60/40 equity split, and September internship target.
- Researched competitors (Chess Scanner, KnightVision, Score Sheet Scanner, CheSScan).
- **User validation:** I spoke with dozens of players and coaches about the problem and our approach.
- Added weekly todo tracker (`todos/week-01.json` + `pdone` command).
- Rewrote docs from our POV (we / I where appropriate).

### What we accomplished

- Full planning docs in `docs/` — ready to start Phase 0 (git + scaffold).
- Clear differentiation: lifelong event archive, not one-off scanning.
- Agreement on stack direction: Python (FastAPI) + React/Vite + SQL.
- User demand signal: players and coaches consistently said they need a product like this.

### What we learned

- **The problem is real.** Lower-section and chessmat games rarely get archived; Chess.com/Lichess are for analysis of a few games, not full tournament history.
- **Competitors exist** — we must win on archive-by-event, stats, coach workflow, and correction UX — not “we also scan scoresheets.”
- **Perfect OCR is not the MVP.** Human correction is expected; speed and a smooth correction screen matter more than magic handwriting recognition.
- **Scope discipline matters.** September must-haves (Phase A) are separate from coach bulk, full dashboard stats, and engine analysis.
- Planning without code is useful only up to a point — execution starts with git and scaffold.

### Blockers

- Git repo not initialized yet (next step).
- Wireframes in `wireframes.md` — we will refine as we build.
- OCR engine choice in `ocr-strategy.md` — we start with Tesseract + preprocessing; add cloud OCR later for hard sheets.

### Next week (Week 1 — Phase 0)

1. Initialize private git repo (Alex).
2. Scaffold backend + frontend (Alex: frontend, Cletus: backend).
3. CI on pull requests (Cletus lead).
4. Begin Phase 1 tickets for upload + OCR spike.

---

## Week 1 — June 2026

### Weekly goal

Phase 0 foundation — git, frontend scaffold, docs, todos.

### What we accomplished

- Git repo + GitHub, React/Vite frontend, planning docs, `pdone` tracker.
- Merged Cletus backend + Alex docs onto `main`.

---

## Week 2 — June 2026

### Weekly goal

Upload a scoresheet from the browser and get raw OCR text back from the API.

### What we did (Cletus — backend)

- Merged upload API (ticket 1.1): JPEG/PNG validation, size limit, `POST /api/v1/uploads`.
- Implemented OCR spike (ticket 1.3): `TesseractOcrProvider` + `POST /api/v1/uploads/{id}/process`.
- Fixed CI to run pytest from `backend/`; added `.env.example` with OCR and CORS settings.
- Documented stack rationale in README; CORS via `settings.cors_origins_list`.
- Removed accidental commits of local upload files under `backend/storage/`.

### What we did (Alex — frontend)

- Built upload UI with drag-drop and camera capture (`UploadView.jsx`).
- Added Vite proxy and API client (`vite.config.js`, `api.js`).
- Built correction screen shell — image left, moves right (`CorrectionView.jsx`).
- Created synthetic test fixture `test-fixtures/synthetic-01.svg` + `docs/testing.md`.
- Merged integrate branch to `main` after partner merge confusion (see `merge-recovery.md`).

### What we accomplished

- End-to-end path: browser upload → FastAPI → OCR process → JSON response.
- Pigeon-branded UI replacing default Vite template.
- Swappable `OcrProvider` — mock for CI, Tesseract locally.
- Week 3 todos ready for parser, validation, and wired correction.

### What we learned

- **`git pull` on `main` does not bring other branches** — must merge feature branches first.
- **Tesseract on handwriting is noisy** — correction UX is the product, not perfect OCR.
- Vite proxy + CORS config both matter for local dev.
- Correction layout is the highest-risk UX — building the shell early was right.

### Blockers

- Correction screen still uses placeholder moves — wire to review API in Week 3.
- Branch protection on `main` — Alex (repo admin).

### Next week (Week 3)

1. Alex: wire correction UI to review API + uncertainty highlights + e2e flow.
2. Cletus: move parser + chess validation + PGN export.
3. Both: more synthetic fixtures (ticket 1.10).

---

## Week 3 — Core loop wired (Jul 2026)

### What we did (Alex — frontend)

- Wired `CorrectionView` to the review API — editable moves, header fields, save via `PATCH /games/{id}/moves`.
- Added uncertainty highlights on low-confidence moves (confidence below 0.6) and illegal-move styling with suggestion dropdowns.
- Connected full scan → correct → verify → PGN download flow in the React app.
- Extended `api.js` with review, update, verify, and PGN download helpers.

### What we did (Cletus — backend)

- Added `game_status` filter on `GET /games` for organizer review queues.
- Extended OCR and review schemas with board/section fields.
- PGN export, move parser, chess validation, and synthetic fixtures shipped (see week-03 todos).

### What we accomplished

- Phase 1 core loop complete: upload scoresheet → OCR → review/correct → verify → download `.pgn`.
- Backend and frontend share one API contract for moves, confidence, and legality checks.

### What we learned

- Low-confidence OCR moves need visible UI treatment — users trust the product when uncertainty is honest.
- Alternative-move suggestions from python-chess make correction fast when OCR misreads a letter.
- Board/section metadata on scoresheets matters for tournament archive — worth extracting early.

### Blockers

- Mock OCR provider still used in CI.

---

## Week 4 — Archive & replay (Jul 2026)

### What we did (Alex — frontend)

- Archive tab: create tournament, search/filter games, browse events → game lists.
- Replay panel: step through verified games on a chess board from saved PGN.
- Dashboard: win rate as White/Black, top openings computed client-side from PGN.
- Save flow sends full metadata (event, round, board, section, players) on verify.

### What we did (Alex — backend support for save flow)

- Review update creates Event and Player records when missing, so new tournament names persist on verify.

### What we accomplished

- Phase 2 kickoff: saved games are browsable, searchable, and replayable in the Pigeon paper UI.
- Week 4 Alex todos complete; Cletus owns search API and event CRUD tests next.

### What we learned

- Client-side PGN replay avoids waiting on a dedicated replay endpoint — chess.js is enough for v1.
- Opening stats need verified PGN on disk; dashboard stays empty until games are saved through Review.

### Blockers

- Search is client-side only until Cletus ships `GET /games/search`.
- Auth still local-dev only — no per-user archive isolation yet.

### Next week (Week 5)

1. Cletus: search API + event CRUD tests.
2. Alex: polish replay UX, mobile layout pass on archive.
3. Both: save 2+ games under one event for Phase 2 exit demo.

---

## December 2026 — Our own scoresheet reader

### Goal

Photograph a scoresheet and get the game back, on GitHub Pages, without a server and without paying for every scan.

### What we learned

> The trick is to stop asking "what does this say?" and ask "which legal move does this ink look most like?" for the whole game at once.

- **Our reader never says "Nf3".** For every thin slice of a box it gives the odds of each letter and digit, and from those we work out how well each legal move fits the ink. There are about 30 legal moves in a position, and most of them look nothing like what is in the box.
- **The rest of the game settles the doubts.** A box may look like `Bg5` or `Bg6`, but often only one of them is legal, or only one still makes sense ten moves later. So we follow hundreds of possible games at once and keep the one that fits all the boxes best.
- **That check does most of the work.** Our first version read only 67% of the moves letter for letter and still got 97.5% of them right.
- **Tesseract is made for print.** On a neat handwritten sheet of 106 moves it got 2.
- **Real photos taught the reader more than drawings did.** With them, 67% letter for letter became 86%.
- **They also found a bug that had nothing to do with handwriting.** On 15 of 206 sheets the app missed the first row or two, because a dark heading hid the line above them, and every later move landed in the wrong place. The nine sheets we had tested with never showed it. Now the app goes by the printed numbers: if the first row it sees says 2, there must be one above it.
- **Paper folds.** The first two sheets we photographed ourselves had been folded, so their columns got wider below the crease. The app expected straight lines: it lost the last four moves of one game and could not read the other. The sheets we had trained on were all flat. Now the app follows the lines around a fold. It also turns the photo by itself if there is no game to be seen, because a phone held flat over a sheet often saves the photo turned.
- **Players write more than moves.** After the last one there may be "resigns", the time or a signature, and our reader only knows moves. The app leaves out what can't be one and marks what is left. On about one sheet in ten there is still something to remove.
- **A good score can come from a bad test.** Many games are in the collection two or three times under different numbers, and one player wrote more than a third of the tournament sheets. We kept every copy of a test game out of the training, and trained once without that player to see how the reader copes with a stranger's handwriting.
- **Labels have mistakes too.** That player's `c` looks like an `a`, so some moves had been typed as `a3` where only `c3` fits the game. The reader pointed us to most of these. We corrected about 450 of 13,700 labels.
- **Players write down impossible moves themselves.** No reader can fix that, so the correction screen stays.

### How we trained the reader

1. **Started from a ready-made model.** PaddleOCR's smallest text reader is free to use and knows about 6,900 characters. We cut it down to the 26 signs in chess notation, which leaves a file of 2 MB. Before any training it read 22% of the boxes on real sheets.
2. **Drew practice boxes.** We made 125,000 of them out of handwritten letters from the EMNIST collection and 74 handwriting fonts, with printed lines, ink from the rows above and below, blur and shadows. The squares are random, so that it learns letters and not openings.
3. **Added 454 photos of handwritten sheets.** 206 are tournament sheets from the HCS collection (13,700 moves). The other 248 are games that people copied by hand onto a German form, from the HSCS collection (13,900 moves). The app's own code cuts the tournament sheets into boxes, so the reader practises on exactly what it will see later. Every time a box comes up it looks a little different: tilted, stretched, paler, or written with a thicker pen.
4. **Taught the chess check what people play.** A second, tiny network learned from 900,000 moves of online games which moves are likely. Where the ink fits two moves, the likelier one wins.
5. **Tested on sheets it had never seen**, and then trained once more on all the photos for the version in the app.

| Trained on | Tested on | Read letter for letter | Right after the chess check | Corrections per sheet |
|---|---|---|---|---|
| Drawn boxes only | 25 new sheets | 67% | 97.5% | 1.1 |
| Drawn boxes and 138 tournament sheets | the same 25 | 86% | 99.2% | 0.4 |
| Drawn boxes only | 20 sheets by the player above | 62% | 96.3% | 1.3 |
| Drawn boxes and 358 photos by everybody else | the same 20 | 75% | 98.6% | 0.9 |

The last line is the one to expect for somebody new with difficult handwriting. Even that is a little friendly, because we could only test on games that the typed text gives without gaps, which is about half of the collection. On 36 of the messier sheets, which the reader had not seen either, it marked 16 moves per sheet to look at (4 on the others), and on 3 of them it lost the thread.

The training for the final version took about three hours on an ordinary computer without a graphics card. The scripts are in [`reader-training/`](../reader-training/README.md), and [`ocr-strategy.md`](ocr-strategy.md) compares all the ways to read a sheet.

### Next

1. Photograph ten of our own tournament sheets, with consent, and measure those. All the tournament sheets we have trained on use the same printed form.
2. Train on them as well. Every sheet corrected in Pigeon gives about 80 labelled boxes.

---
