# OCR Strategy

How Pigeon reads scoresheets — chosen to fit our goals, timeline, and team.

**Owners:** Cletus Abumah (integration, experiments) · Alex Mutua (correction UI, uncertainty display)

---

## Where we are (December 2026)

Pigeon reads photos with our own small handwriting model and the rules of chess, in the browser. A scan costs nothing, needs no key and no server, and the photo never leaves the device.

Tesseract, which got us through Phase 1, is still in the backend. `OCR_PROVIDER` in `backend/.env` switches between them.

### What we compared

First, what each reader makes of one neat, real tournament sheet with 106 moves, without any help from the rules of chess:

| Reader | Read letter for letter |
|--------|-----|
| Tesseract, as in our backend | 2 |
| PaddleOCR, ready-made models from smallest to largest (PP-OCRv6 tiny, small, medium) | 27, 35, 45 |
| PP-OCRv6 tiny after our training with drawn chess moves | 95 |

Then our reader on 25 real sheets of 20 games, none of which it was trained on (1,530 moves, from the [HCS dataset](https://sites.google.com/view/chess-scoresheet-dataset)):

| | Trained on drawn boxes only | Trained on real sheets as well |
|---|---|---|
| Moves read letter for letter | 67% | 86% |
| Moves right after the chess check, before anyone corrects anything | 97.5% | 99.2% |
| Corrections needed per sheet | 1.1 | 0.4 (none on 18 of the 25) |
| Moves marked to compare with the photo, per sheet | 6.4 | 2.3 |
| Wrong moves without a mark, on all 25 sheets together | 8 | 1 |

**Expect a little less from a new player.** Some of these sheets were written by players who also wrote sheets we trained on. So we trained once more without the player who wrote most of them, and tested on 20 of that player's sheets: 75% read letter for letter, 98.6% right after the chess check, 0.9 corrections per sheet.

**And more to check on a messy sheet.** We could only test on games that the typed text of the collection gives without gaps, about half of them. On 36 of the others, which the reader had not seen either, it marked 16 moves per sheet to look at instead of 4, and on 3 it lost the thread.

**All of these sheets have the same printed form.** We also tried drawn sheets of nine other designs (three columns, one long column, columns for clock times, shaded rows), and those worked, and so did two photos of our own on two other forms, once the app could follow the folds in the paper. We still have to measure sheets from our own tournaments: see [`reader-training/`](../reader-training/README.md). The reader in the app was trained on the test sheets as well, after the test, so these 25 can't tell us anything new about it.

[`what_we_learned.md`](what_we_learned.md#december-2026--our-own-scoresheet-reader) explains the idea behind it and how we trained it.

### Why this and not something else

| Way | Verdict |
|-----|---------|
| **Tesseract** | Made for print. It cannot read handwriting, whatever we do to the photo first. |
| **Ready-made handwriting models** | Better, but on nine real sheets they read only about a third of the moves letter for letter. Good as a starting point. |
| **Cloud OCR** (Google, AWS, Azure) | Costs money for every scan, needs a key and a server, and does not know chess either. Not tested. |
| **Our own small model with the rules of chess** | Chosen. The model only has to say how likely each *legal* move is. The rest of the game settles most doubts. |

### How to make it better

1. **Sheets from our own tournaments.** They show whether other printed forms and other players work as well. Every corrected sheet gives about 80 boxes to train with, and `reader-training/` explains how.
2. **Both players' sheets of the same game.** Where one is illegible, the other usually is not.
3. **Sheets that start later than move 1**, and piece letters in other languages.

The rest of this page is our original plan from Phase 1. It is still right about the correction screen. It was too careful about training our own model: starting from a ready-made one, that took hours, not months.

---

## Our goals

- Extract move text from photos of handwritten or printed scoresheets.
- Flag **uncertain** text so users correct those moves first.
- Ship a working scanner by September with **human correction** as part of the product.
- Compare accuracy vs competitors **before product completion** (Phase 4 in `master-plan.md`).
- Keep costs low during development; avoid training a custom ML model as freshmen.

---

## Recommendation: two-stage approach

### Stage 1 — Prototype (Phase 1, Weeks 2–4): **Tesseract + OpenCV**

| | |
|---|---|
| **What** | [Tesseract OCR](https://github.com/tesseract-ocr/tesseract) via `pytesseract` in Python, with image preprocessing |
| **Preprocessing** | OpenCV: grayscale, contrast, deskew, crop to scoresheet region, optional binarization |
| **Why now** | Free, runs locally, no API keys, no per-scan cost, good for learning and CI |
| **Limitation** | Weak on messy handwriting — **expected**; correction UI carries the product |

**Cletus:** build an `OcrProvider` interface so we can swap engines without rewriting the API.

```python
# Concept — not production code yet
class OcrResult:
    raw_text: str
    lines: list[str]
    segments: list[dict]  # text, confidence, bounding_box

def run_ocr(image_path: str) -> OcrResult: ...
```

Return **per-word or per-line confidence** from Tesseract (`image_to_data`) so Alex can highlight uncertain moves in the UI.

### Stage 2 — Accuracy pass (Phase 3–4): **Google Cloud Vision API** (fallback)

| | |
|---|---|
| **What** | [Cloud Vision Document Text Detection](https://cloud.google.com/vision/docs/ocr) |
| **When** | After Stage 1 works end-to-end; use for low-confidence regions or full re-scan |
| **Why** | Stronger on varied handwriting than Tesseract alone; pay-per-image (~$1.50 per 1000 images in general pricing — verify current rates) |
| **How** | If Tesseract average confidence on a line &lt; threshold → optional Vision API pass on that crop |

**Alternative:** AWS Textract — similar idea; pick one cloud provider, not both.

### Stage 3 — Post-September (only if metrics justify it)

- Compare multiple engines on our consented test set.
- Chess-specific post-processing (regex for SAN: `Nf3`, `O-O`, `exd5`, `#`, `+`).
- Optional fine-tuning or custom model — **not** before September.

---

## What we are not doing first

| Option | Why not now |
|--------|-------------|
| Train our own handwriting model | Months of ML work + labeled data; wrong priority |
| Cloud-only from day one | Cost, API keys, offline dev harder |
| Single engine forever | Tesseract alone will not match KnightVision marketing claims |
| Perfect OCR promise | Conflicts with product truth; correction is the feature |

---

## Chess-specific pipeline (after raw OCR)

Raw OCR text is not enough. **Cletus** owns a parser layer:

1. Split text into move pairs (1. e4 e5, 2. Nf3 …).
2. Normalize common OCR mistakes (`0-O` → `O-O`, `l` vs `1`, `S` vs `5` in context).
3. Feed parsed moves to **python-chess** for legality validation.
4. Return first illegal move index to the correction UI.

OCR + parser + validator together define “scan quality,” not OCR alone.

---

## Testing plan (when scanner exists)

As Alex noted: formal scoresheet testing comes **after** the scanner is built.

| When | What |
|------|------|
| Phase 1 | 3 fixture images; manual “good enough to correct?” |
| Phase 4 | 10+ consented scoresheets; measure **moves corrected per game** |
| Before September ship | Same sheets through Chess Scanner + KnightVision; record time and correction count |

Document results in `what_we_learned.md` and a future `docs/ocr-evaluation.md`.

---

## Phase 1 decision (Week 1)

**Approved direction for scaffold:**

- **Engine:** Tesseract 5.x + OpenCV preprocessing
- **Interface:** pluggable `OcrProvider` in backend
- **UI:** confidence thresholds → yellow/red highlights on move list
- **Revisit:** Google Cloud Vision in Phase 3 if correction rate is too high on real sheets

---

## Dependencies (backend)

```
pytesseract
opencv-python-headless
python-chess
Pillow
```

Tesseract binary must be installed on dev machines (document in README during Phase 0).

Cloud Vision (later):

```
google-cloud-vision
```

Store API key in `.env` only — never commit.
