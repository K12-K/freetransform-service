import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { UserError } from "../../lib/errors.js";
import { DPI, CROP_PX, slotFor, fitInSlot } from "./layout.js";

const run = promisify(execFile);

async function pageCount(inputPath) {
  try {
    const { stdout } = await run("pdfinfo", [inputPath], { timeout: 15_000 });
    const m = stdout.match(/^Pages:\s+(\d+)/m);
    if (m) return Number(m[1]);
  } catch {
    /* fall through */
  }
  throw new UserError("Could not read this PDF. It may be corrupted or password protected.");
}

/**
 * Fallback for rotated pages and files pdf-lib can't parse.
 *
 * pdftoppm crops while rendering (-x -y -W -H), so only the label window is ever rasterised, the
 * output is JPEG instead of PNG, and the page range is split across a few processes. The old
 * pipeline rendered every full page to PNG, decoded it again in sharp, then re-encoded it in pdf-lib.
 */
export async function cropRaster(inputPath, workDir, layout, { maxPages, onProgress }) {
  const total = await pageCount(inputPath);
  if (total > maxPages) {
    throw new UserError(`This PDF has ${total} pages. The limit is ${maxPages} per file.`);
  }
  onProgress(20);

  const procs = Math.max(1, Math.min(4, os.availableParallelism?.() ?? 2, Math.ceil(total / 8)));
  const per = Math.ceil(total / procs);
  const chunks = [];
  for (let c = 0; c < procs; c++) {
    const first = c * per + 1;
    const last = Math.min(total, first + per - 1);
    if (first <= last) chunks.push({ c, first, last, dir: path.join(workDir, `r${c}`) });
  }

  try {
    await Promise.all(
      chunks.map(async ({ first, last, dir }) => {
        await fs.mkdir(dir, { recursive: true });
        await run(
          "pdftoppm",
          [
            "-r", String(DPI),
            "-x", String(CROP_PX.left),
            "-y", String(CROP_PX.top),
            "-W", String(CROP_PX.width),
            "-H", String(CROP_PX.height),
            "-jpeg", "-jpegopt", "quality=90",
            "-f", String(first),
            "-l", String(last),
            inputPath,
            path.join(dir, "p"),
          ],
          { timeout: 90_000 },
        );
      }),
    );
  } catch {
    throw new UserError("Could not render this PDF. It may be corrupted or password protected.");
  }
  onProgress(65);

  const out = await PDFDocument.create();
  const ptPerPx = 72 / DPI;
  let i = 0;
  let page = null;
  for (const { dir } of chunks) {
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".jpg")).sort();
    for (const f of files) {
      const img = await out.embedJpg(await fs.readFile(path.join(dir, f)));
      const slot = slotFor(layout, i);
      if (slot.newPage) page = out.addPage([slot.pageW, slot.pageH]);
      page.drawImage(img, fitInSlot(img.width * ptPerPx, img.height * ptPerPx, slot.x, slot.y));
      i++;
    }
  }
  if (i === 0) throw new UserError("No pages could be rendered from this PDF.");

  onProgress(90);
  return {
    bytes: await out.save({ useObjectStreams: true }),
    pages: i,
    method: "raster",
    warnings: [],
  };
}
