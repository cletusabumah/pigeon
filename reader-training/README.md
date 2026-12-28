# Reader training

How we made the reader that scans scoresheets **on the device**, and how to make it better. The app does not need this folder: it only uses the two files that come out of it.

| File in `frontend/src/scan/` | What it knows | Made by |
|------|---------------|---------|
| `chessReader.onnx` (2 MB) | What chess handwriting looks like | `prepare.py`, `boxes.py`, `public-sheets.py`, `cut-boxes.mjs`, `train.py`, `export.py` |
| `humanMoves.json` (150 KB) | Which moves people tend to play | `moves/positions.mjs`, `moves/fit.py` |

## How the reader works

1. **Find the boxes** (`findTable.js`). It follows the printed lines, so the sheet may be tilted or a little curved.
2. **Work out which move is where** (`sheetReader.js`), from the printed move numbers.
3. **Read each box** (`chessReader.onnx`). The network does not answer "Nf3". For every narrow slice of the box it gives the odds of each character.
4. **Find the game** (`reconstruct.js`). For every *legal* move we can now ask how likely it is that this ink says that move. We follow hundreds of possible games at once and keep the one that explains the whole sheet best. Where the ink fits two moves, `humanMoves.js` prefers the one a person would play.

Step 4 is why this works at all: a box that could be `Bg5` or `Bg6` on its own is usually settled by the rest of the game.

[`docs/what_we_learned.md`](../docs/what_we_learned.md#december-2026--our-own-scoresheet-reader) tells how we got here and how well it does.

## Measure it

Put photos of real sheets in a folder outside the repo, each with the finished game next to it (`club-night.jpg` and `club-night.pgn`, for example exported from Pigeon after correcting the scan). Then:

```bash
cd frontend && npm install && cd ../reader-training && npm install
node test-sheets.mjs ~/pigeon-sheets
```

It prints how many moves were read letter for letter, how many were right after the chess check, and how many corrections each sheet needs.

## Make it better

**More real handwriting is the most promising step**, above all from other players and other printed forms: the 206 tournament sheets we trained on all have the same form, and one player wrote more than a third of them. Every corrected sheet gives about 80 labelled boxes. Only use sheets we have consent for (see [`docs/test-data-protocol.md`](../docs/test-data-protocol.md)), and never commit them.

### 1. Get the raw material (once)

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
npm install --no-save $(cat fonts.txt)
```

- **EMNIST** (handwritten letters by hundreds of people): download the gzip files from [NIST](https://www.nist.gov/itl/products-and-services/emnist-dataset) and unpack the `emnist-balanced-*` ones into a folder.
- **PaddleOCR's PP-OCRv6 tiny recogniser**, our starting point, already converted to ONNX: put `PP-OCRv6_tiny_rec.onnx` and `ppocrv6_tiny_dict.txt` from [ppu-paddle-ocr-models](https://github.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr-models/tree/main/recognition) into `reader-training/data/`.
- **HCS** (tournament sheets from the USA, 385 MB): [`data.tar`](https://huggingface.co/datasets/Chesscorner/HCS_pictures) with the photos, to unpack into a folder, and [`train.jsonl`](https://huggingface.co/datasets/Chesscorner/jsonl-chess-dataset) with what is written in each box.
- **HSCS** (games copied by hand onto a German form, 5.7 GB): the `.parquet` files from [BenjaminKost/HSCS](https://huggingface.co/datasets/BenjaminKost/HSCS).

```bash
python prepare.py folder-with-emnist node_modules/@fontsource
python boxes.py preview.png     # have a look at the practice boxes
```

### 2. Cut up the real sheets

```bash
node cut-boxes.mjs ~/pigeon-sheets data/ours                       # our own

python public-sheets.py hcs folder-with-photos train.jsonl data/hcs-sheets    # the public ones
node cut-boxes.mjs data/hcs-sheets data/hcs
python public-sheets.py hscs folder-with-parquet-files data/hscs
```

Some of the text in the HCS list is not what the sheets say. We corrected about 450 of its 13,700 moves in `hcs-corrections.json`, and `public-sheets.py` uses those.

Next to each photo, `cut-boxes.mjs` wants the game (`club-night.pgn`) or, better, what is written in every box (`club-night.txt`: the moves as the player wrote them, with a `?` for a box that is empty or illegible).

### 3. Train and export

```bash
python train.py reader.pt --samples 300000 --real data/ours data/hcs data/hscs --test club-night,mombasa-r3
python export.py reader.pt ../frontend/src/scan/chessReader.onnx
```

The sheets named after `--test` are kept out of the training, so that the percentage it prints is honest. Then run `test-sheets.mjs` on **sheets it was not trained on** and only keep the new model if it needs fewer corrections. Keep every copy of a test game out: many HCS games are in there twice, under different numbers.

`--start reader.pt` continues from earlier weights. The model in the app was made in five rounds: three with drawn boxes only (490,000 samples together), then two of 300,000 samples, about two thirds of them real. The first of those two left out the test sheets and the player who wrote about 78 of the 206 HCS sheets, to see how the reader copes with a stranger. The last one used every sheet, with that player's in a folder of their own, so that they came up less often than the others.

### The move model

```bash
node moves/positions.mjs games.txt out/moves    # one game per line: e4 e5 Nf3 ...
python moves/fit.py out/moves ../frontend/src/scan/humanMoves.json
```

If you change what `judge()` in `humanMoves.js` notes about a move, fit the model again.

## Sources and licences

| What | Used for | Licence |
|------|----------|---------|
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv6 tiny recogniser | Starting point of `chessReader.onnx` | Apache 2.0 |
| [HCS](https://sites.google.com/view/chess-scoresheet-dataset), the Handwritten Chess Scoresheet dataset (Eicher, Farmer, Li, Majid, 2021) | 206 real tournament sheets | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| [HSCS](https://huggingface.co/datasets/BenjaminKost/HSCS), the Handwritten Standardized Chess Scoresheet Dataset (Benjamin Kostka) | 248 photos of hand-copied games | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [EMNIST](https://www.nist.gov/itl/products-and-services/emnist-dataset) (Cohen, Afshar, Tapson, van Schaik, 2017) | Letters for the practice boxes | Published by NIST for research; cite the paper |
| 74 handwriting and 12 print fonts from [Google Fonts](https://fonts.google.com/), as packaged by Fontsource | Practice boxes | SIL Open Font License or Apache 2.0 |
| [Lichess games](https://database.lichess.org/) (the 20,000-game sample from Kaggle, via [TidyTuesday](https://github.com/rfordatascience/tidytuesday/tree/main/data/2024/2024-10-01)) | `humanMoves.json` | CC0 |
