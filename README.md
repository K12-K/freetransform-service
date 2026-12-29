# freetransform-service

PDF and image processing API behind freetransform.in. First tool: Flipkart label crop.

## What changed from the BullMQ + R2 version

| Before | Now |
|---|---|
| upload → multer disk → R2 → Redis queue → worker downloads from R2 | upload → local temp file → worker thread |
| `pdftoppm` renders every full page to PNG | pdf-lib embeds each page clipped to the label window. No rendering. |
| sharp decodes and re-crops every PNG, pdf-lib re-decodes it with `embedPng` | not needed |
| result uploaded to R2, client polls every 2 s | result served from the VPS; request returns the link directly when done in under `SYNC_WAIT_MS` |
| Upstash commands for queue, progress, status polling | no Redis |
| R2 objects never deleted | job folders deleted after `FILE_TTL_MIN`, or immediately on `DELETE /api/jobs/:id` |

Rotated pages and PDFs that pdf-lib can't parse take a raster fallback: `pdftoppm` crops while rendering and writes JPEG, split across up to 4 processes.

## Run

```bash
cp .env.example .env
npm install
npm run dev          # needs poppler-utils installed only for the raster fallback
npm test             # boots the server and checks the HTTP flow end to end
```

## Deploy on the VPS

```bash
cp .env.example .env     # set CORS_ORIGINS to your Vercel + freetransform.in origins
docker compose up -d --build
```

Point an `A` record for `api.freetransform.in` at the VPS. Caddy gets the certificate on its own.
If you proxy through Cloudflare, free plans cap request bodies at 100 MB; this API caps at 25 MB anyway.

## API

`POST /api/process` multipart: `file`, `layout` (`label` | `a4-4`), `guides` (`1` adds a dashed cutting cross on `a4-4`), optional `tool` (default `flipkart-label-crop`)
- `200` `{ jobId, status: "completed", result: { url, pages, bytes, method, warnings, expiresAt } }`
- `202` `{ jobId, status: "queued" | "active", progress }` when the job outlives `SYNC_WAIT_MS`; poll `GET /api/status/:jobId`
- `400` bad input, `413` too large, `429` rate limited, `503` queue full

`GET /api/file/:jobId` serves the PDF inline so the browser's PDF viewer opens it (`?download=1` forces a save; `/api/download/:jobId` is an alias). `DELETE /api/jobs/:jobId` removes it now. `GET /api/health`.

## Adding a tool

1. `src/tools/<name>/index.js` exporting `meta` and `async run({ inputPath, outDir, options, originalName, limits, onProgress })` that writes a file and returns `{ file, filename, contentType, ... }`
2. One line in `src/tools/index.js`.

Tools run in worker threads, so CPU-heavy work never blocks the API.

## When Redis comes back

If you run a second API node, replace `JobManager` with BullMQ on a Redis you host (a `redis:7` container on the same VPS costs about 10 MB of RAM and has no command quota). Don't point it at the Upstash free plan: an idle BullMQ worker polls continuously and the 500k/month command cap is easy to hit with zero traffic.

## Tuning the crop and the sheet

All geometry is in `src/tools/flipkartLabelCrop/layout.js`: `CROP_PX` (the window, in 150 dpi pixels from the top left),
`SLOT` (the one-per-page paper size) and `A4_GAP`. The A4 sheet is a centred 2 x 2 block of labels drawn at the same scale as
the one-per-page output. Mirror any change in `ui/lib/geometry.ts`, which the diagrams and copy read from.
