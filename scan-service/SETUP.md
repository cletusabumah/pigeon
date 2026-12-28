# Scan service

**Switched off.** Pigeon reads scoresheets with its own reader, in the browser. This service is the other way: it sends a photo to Claude, an AI model made by Anthropic, which reads the moves and the names. Every scan costs money, so I only switch it on when I want to pay for that.

It exists because GitHub Pages only serves files, and an API key in a page would be public. The key lives here instead, in a Cloudflare Worker, and people need an access code to use it.

With the FastAPI backend, this service is not needed. There, `OCR_PROVIDER=claude_vision` and `ANTHROPIC_API_KEY` in `backend/.env` are enough.

## Switch it on

### 1. Get an API key and cap what it can spend

1. In the [Claude Console](https://platform.claude.com/), create a workspace called `pigeon` and an API key that belongs to it.
2. On [Spend limits](https://platform.claude.com/spending/spend-limits), under **Workspace limits**, choose `pigeon` and set a **Monthly spend limit**. This is what limits the damage if someone abuses the service, so do not skip it.

### 2. Deploy the service

Needs Node 22.19+ and a free [Cloudflare](https://dash.cloudflare.com/sign-up) account.

```bash
cd scan-service
npx wrangler@4 login
npx wrangler@4 secret put ANTHROPIC_API_KEY   # paste the key; say yes to creating the Worker
npx wrangler@4 secret put SCAN_CODE           # make up an access code for the testers
npx wrangler@4 deploy
```

The last command prints the address, like `https://pigeon-scan.<name>.workers.dev`.

If the site will not be at `https://cletusabumah.github.io`, change `ALLOWED_ORIGINS` in `wrangler.jsonc` before deploying.

### 3. Tell the site

In the repository's **Settings** → **Secrets and variables** → **Actions** → **Variables**, add two variables:

| Name | Value |
|------|-------|
| `OCR_PROVIDER` | `claude_vision` |
| `SCAN_URL` | the address from step 2 |

They are built into the site, so run the **Deploy to GitHub Pages** workflow again. The Scan tab then asks for the access code and says that photos go to Claude. Keep that sentence: people have to know when their photo goes to another company.

## Switch it off

Delete the variable `OCR_PROVIDER`, or set it to `pigeon`, and run the workflow again. The site then has no trace of this service.

## What a scan costs

Estimated from the list prices of Claude Opus 5.6 in December 2026 ($4 per million input tokens, $20 per million output tokens): the photo and instructions cost about 2 cents, and the reading plus the model's thinking probably 5 to 15 cents. `MAX_TOKENS` in `src/index.js` caps one scan at about 35 cents. Check the real figure in the Console after the first ten scans.

## If it reads badly

Change `MODEL` or `EFFORT` in `wrangler.jsonc`, deploy again, and repeat with the same sheets. If long sheets fail with "The reader did not finish this sheet", raise `MAX_TOKENS` in `src/index.js`.

Everybody shares one access code. Before I offer this to the public, it needs accounts with a quota per user (Phase 3).

## Try it on a laptop

```bash
npx wrangler@4 dev              # in scan-service; reads ANTHROPIC_API_KEY and SCAN_CODE from .dev.vars
cd ../frontend && VITE_OCR_PROVIDER=claude_vision VITE_SCAN_URL=http://localhost:8787 npm run dev -- --mode pages
```
