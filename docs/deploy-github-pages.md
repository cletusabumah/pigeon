# Deploy to GitHub Pages

How I put Pigeon online so that anyone can scan a scoresheet from their phone.

## How it fits together

GitHub Pages only serves files, so it cannot run the FastAPI backend. It does not have to: Pigeon's own reader runs in the visitor's browser, and so do checking the moves, correcting them and keeping the games. The site needs no key and no server, and a scan costs nothing. How the reader works is in [`ocr-strategy.md`](ocr-strategy.md).

The FastAPI backend stays the path to accounts and synced archives, and `npm run dev` still uses it.

## Put it online

1. In the repository's **Settings** → **Pages** → **Build and deployment** → **Source**, choose **GitHub Actions**.
2. Merge to `main`, or run **Deploy to GitHub Pages** by hand from the **Actions** tab.

The site appears at `https://cletusabumah.github.io/pigeon/`. Open it on a phone and take a photo of a real scoresheet. The first scan downloads the reader (about 6 MB); after that the browser usually has it.

## Measure how well it reads

After each scan that is saved, Pigeon says how many moves had to be corrected. Do this for 10 or more sheets in different handwriting and note the numbers in `what_we_learned.md`: that is the correction rate the MVP spec asks for. If the reader needs too many corrections, train it on more handwriting: see [`reader-training/`](../reader-training/README.md).

Keep photos of real sheets out of the repo (see [`test-data-protocol.md`](test-data-protocol.md)).

## Known limits

- **Games live in one browser.** There is no sync between devices. Clearing the browser's data deletes them, and Safari may do that by itself when the site has not been opened for a week. The Archive tab can download everything as one PGN file.
- **Games start at move 1.** A second page that starts at move 61 is refused.
- **The reader reads only the moves**, in English notation (K, Q, R, B, N), from a table with printed lines. Names, event and result are typed in.
- **Some misreads are legal moves that nothing later contradicts.** In my test game, 36 of the 135 one-letter misreads that give another legal move could not be noticed at all. So comparing the moves with the photo stays part of the job.
- **GitHub Pages is not for running a business.** [GitHub's rules](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) exclude commercial software services. The same build runs on Cloudflare Pages or Netlify when I get there.

## Run the live version on a laptop

```bash
cd frontend && npm run dev -- --mode pages
```
