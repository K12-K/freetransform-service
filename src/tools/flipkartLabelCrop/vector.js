import { PDFDocument } from "pdf-lib";
import { UserError } from "../../lib/errors.js";
import { CROP_PT, looksLikeA4, slotFor, fitInSlot } from "./layout.js";

/** Thrown when the vector path can't handle this file and the raster path should try instead. */
export class NeedRaster extends Error {}

/**
 * Crop without rasterising. Each page is embedded as a form XObject clipped to the label window,
 * so text and barcodes stay vector, nothing is decoded or re-encoded, and the cost is a single
 * parse of the source file.
 *
 * Caveat: the rest of the page is clipped, not deleted. Anyone who opens the output in an editor
 * can still find the invoice block. The raster path is the one that really discards it.
 */
export async function cropVector(bytes, layout, { maxPages, onProgress }) {
  let src;
  try {
    src = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    throw new NeedRaster("pdf-lib could not parse the file");
  }

  const pages = src.getPages();
  if (pages.length === 0) throw new UserError("This PDF has no pages.");
  if (pages.length > maxPages) {
    throw new UserError(`This PDF has ${pages.length} pages. The limit is ${maxPages} per file.`);
  }
  if (pages.some((p) => p.getRotation().angle % 360 !== 0)) {
    throw new NeedRaster("rotated pages");
  }

  onProgress(25);

  // pdftoppm renders the MediaBox by default, and the crop window was tuned against that.
  let offA4 = 0;
  const boxes = pages.map((p) => {
    const mb = p.getMediaBox();
    if (!looksLikeA4(mb.width, mb.height)) offA4++;
    const top = mb.y + mb.height - CROP_PT.top;
    const bottom = Math.max(mb.y, top - CROP_PT.height);
    const left = mb.x + CROP_PT.left;
    const right = Math.min(mb.x + mb.width, left + CROP_PT.width);
    return { left, right, bottom, top };
  });

  const out = await PDFDocument.create();
  const embedded = await out.embedPages(pages, boxes);
  onProgress(60);

  let page = null;
  embedded.forEach((emb, i) => {
    const slot = slotFor(layout, i);
    if (slot.newPage) page = out.addPage([slot.pageW, slot.pageH]);
    page.drawPage(emb, fitInSlot(emb.width, emb.height, slot.x, slot.y));
  });

  onProgress(85);
  const outBytes = await out.save({ useObjectStreams: true });

  return {
    bytes: outBytes,
    pages: pages.length,
    method: "vector",
    warnings: offA4
      ? [`${offA4} page${offA4 === 1 ? " is" : "s are"} not A4. The crop window is fixed, so check those labels.`]
      : [],
  };
}
