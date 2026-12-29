// End-to-end check: boots the server, uploads real PDFs over HTTP, inspects what comes back.
import { spawn } from "node:child_process";
import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import assert from "node:assert/strict";
import { A4_GAP, A4_GRID, LABEL_DRAWN, SLOT } from "../src/tools/flipkartLabelCrop/layout.js";

const PORT = 4111;
const base = `http://127.0.0.1:${PORT}/api`;

async function makePdf(n, { rotateFirst = false } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < n; i++) {
    const p = doc.addPage([595.28, 841.89]);
    p.drawText(`LABEL ${i + 1}`, { x: 200, y: 700, size: 20, font });
    p.drawText("INVOICE BLOCK", { x: 60, y: 300, size: 20, font });
    if (rotateFirst && i === 0) p.setRotation(degrees(90));
  }
  return doc.save();
}

async function post(bytes, fields = {}, name = "labels.pdf") {
  const fd = new FormData();
  fd.append("file", new Blob([bytes], { type: "application/pdf" }), name);
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fetch(`${base}/process`, { method: "POST", body: fd });
}

const server = spawn("node", ["src/app.js"], {
  env: { ...process.env, PORT, TEMP_DIR: "./tmp-test", CORS_ORIGINS: "http://localhost:3000", MAX_UPLOAD_MB: "2" },
  stdio: ["ignore", "inherit", "inherit"],
});
const stop = () => server.kill();
process.on("exit", stop);

for (let i = 0; i < 50; i++) {
  try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 100));
}

const results = [];
const ok = (name) => { results.push(name); console.log("  ok  ", name); };

try {
  // 1. vector path, single-label layout, finishes inside the sync window
  let t = performance.now();
  let res = await post(await makePdf(12), { layout: "label" });
  let body = await res.json();
  const ms = Math.round(performance.now() - t);
  assert.equal(res.status, 200); assert.equal(body.status, "completed");
  assert.equal(body.result.pages, 12); assert.equal(body.result.method, "vector");
  ok(`label layout, 12 pages, answered inline in ${ms} ms`);

  const dl = await fetch(body.result.url);
  assert.equal(dl.status, 200);
  assert.match(dl.headers.get("content-disposition"), /^inline; filename="labels-labels\.pdf"/);
  const out = await PDFDocument.load(await dl.arrayBuffer());
  assert.equal(out.getPageCount(), 12);
  const { width, height } = out.getPage(0).getSize();
  assert.deepEqual([Math.round(width), Math.round(height)], [SLOT.w, SLOT.h]);
  ok(`served inline; 12-page ${SLOT.w}x${SLOT.h} pt PDF`);

  const forced = await fetch(`${body.result.url}?download=1`);
  assert.match(forced.headers.get("content-disposition"), /^attachment/);
  ok("?download=1 switches to attachment");

  // 2. a4-4 layout: 10 labels -> 3 pages
  res = await post(await makePdf(10), { type: "a4-4" }); // legacy field name still works
  body = await res.json();
  const a4 = await PDFDocument.load(await (await fetch(body.result.url)).arrayBuffer());
  assert.equal(a4.getPageCount(), 3);
  assert.equal(Math.round(a4.getPage(0).getWidth()), 595);
  ok("a4-4 layout packs 10 labels onto 3 A4 pages (legacy `type` field accepted)");

  // geometry: block is centred, gap is exactly A4_GAP, and guides add content without changing page count
  const g = A4_GRID;
  assert.ok(Math.abs(g.left * 2 + g.blockW - 595) < 1e-6 && Math.abs(g.bottom * 2 + g.blockH - 842) < 1e-6);
  assert.ok(g.blockW === LABEL_DRAWN.w * 2 + A4_GAP);
  res = await post(await makePdf(4), { layout: "a4-4", guides: "1" });
  body = await res.json();
  const withG = await (await fetch(body.result.url)).arrayBuffer();
  res = await post(await makePdf(4), { layout: "a4-4" });
  const noG = await (await fetch((await res.json()).result.url)).arrayBuffer();
  assert.equal((await PDFDocument.load(withG)).getPageCount(), 1);
  assert.ok(withG.byteLength > noG.byteLength);
  ok("A4 block centred with a 10 pt gap; cutting guides option adds the dashed cross");

  // 3. rotated page forces the raster fallback
  res = await post(await makePdf(5, { rotateFirst: true }), { layout: "label" });
  body = await res.json();
  assert.equal(body.status, "completed"); assert.equal(body.result.method, "raster");
  assert.equal(body.result.pages, 5);
  ok("rotated page falls back to poppler crop, 5 pages");

  // 4. status endpoint + delete
  const st = await (await fetch(`${base}/status/${body.jobId}`)).json();
  assert.equal(st.status, "completed");
  assert.equal((await fetch(`${base}/jobs/${body.jobId}`, { method: "DELETE" })).status, 204);
  assert.equal((await fetch(`${base}/status/${body.jobId}`)).status, 404);
  assert.equal((await fetch(body.result.url)).status, 404);
  ok("status works, DELETE removes the job and its file");

  // 5. rejects
  res = await post(new TextEncoder().encode("hello, not a pdf"), {}, "x.pdf");
  assert.equal(res.status, 400);
  ok("non-PDF bytes rejected even with a .pdf name");

  res = await post(new Uint8Array(3 * 1024 * 1024).fill(37), {});
  assert.equal(res.status, 413);
  ok("oversize upload gets 413");

  res = await fetch(`${base}/status/../../etc/passwd`);
  assert.ok([400, 404].includes(res.status));
  ok("path-ish job ids are refused");

  // 6. CORS
  res = await fetch(`${base}/health`, { headers: { Origin: "https://evil.example" } });
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  ok("unlisted origin gets no CORS header");

  console.log(`\n${results.length} checks passed`);
} catch (e) {
  console.error("\nFAILED:", e);
  process.exitCode = 1;
} finally {
  stop();
}
