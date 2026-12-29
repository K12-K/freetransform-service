import fs from "node:fs/promises";
import path from "node:path";
import { cropVector, NeedRaster } from "./vector.js";
import { cropRaster } from "./raster.js";
import { normalizeLayout } from "./layout.js";

export const meta = {
  id: "flipkart-label-crop",
  maxMb: 25,
  accept: ["application/pdf"],
};

export async function run({ inputPath, outDir, options, originalName, limits, onProgress }) {
  const layout = normalizeLayout(options.layout);
  const guides = layout === "a4-4" && options.guides === true;
  onProgress(5);

  const bytes = await fs.readFile(inputPath);

  let result;
  try {
    result = await cropVector(bytes, layout, { maxPages: limits.maxPages, onProgress, guides });
  } catch (err) {
    if (!(err instanceof NeedRaster)) throw err;
    result = await cropRaster(inputPath, outDir, layout, { maxPages: limits.maxPages, onProgress, guides });
  }

  const base = path.basename(originalName || "labels", path.extname(originalName || "")).replace(/[^\w.-]+/g, "_") || "labels";
  const filename = `${base}-${layout === "a4-4" ? "a4" : "labels"}.pdf`;
  const outPath = path.join(outDir, "output.pdf");
  await fs.writeFile(outPath, result.bytes);
  onProgress(100);

  return {
    file: outPath,
    filename,
    contentType: "application/pdf",
    bytes: result.bytes.length,
    pages: result.pages,
    method: result.method,
    warnings: result.warnings,
  };
}
