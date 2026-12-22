// All geometry for the Flipkart label crop lives here.
//
// The crop window was tuned by eye against pdftoppm's default 150 dpi render:
// 380,45 → 860,795 px on an A4 page. That is 182.4,21.6 → 412.8,381.6 pt.
// Both the vector and the raster path read these numbers, so they stay in sync.

export const DPI = 150;
export const PT_PER_PX = 72 / DPI;

export const CROP_PX = { left: 380, top: 45, width: 480, height: 750 };

export const CROP_PT = {
  left: CROP_PX.left * PT_PER_PX,
  top: CROP_PX.top * PT_PER_PX,
  width: CROP_PX.width * PT_PER_PX,
  height: CROP_PX.height * PT_PER_PX,
};

export const SLOT = { w: 265, h: 360 };
export const A4 = { w: 595, h: 842 };
const MARGIN = 20;
const GAP = 10;

/** Flipkart labels arrive on A4. If a page is far from that, the fixed window is probably wrong. */
export function looksLikeA4(w, h) {
  return Math.abs(w - 595.28) < 8 && Math.abs(h - 841.89) < 8;
}

export const LAYOUTS = ["label", "a4-4"];

export function normalizeLayout(v) {
  return LAYOUTS.includes(v) ? v : "label";
}

/**
 * Where does label number `i` go?
 * Returns the page size plus the slot origin (PDF coordinates, origin bottom-left).
 */
export function slotFor(layout, i) {
  if (layout === "label") {
    return { newPage: true, pageW: SLOT.w, pageH: SLOT.h, x: 0, y: 0 };
  }
  const pos = i % 4;
  const col = pos % 2;
  const row = pos < 2 ? 0 : 1;
  return {
    newPage: pos === 0,
    pageW: A4.w,
    pageH: A4.h,
    x: MARGIN + col * (SLOT.w + GAP),
    y: row === 0 ? A4.h - MARGIN - SLOT.h : MARGIN,
  };
}

/** Fit a w×h box inside the slot without distorting it, centred. */
export function fitInSlot(w, h, slotX, slotY) {
  const scale = Math.min(SLOT.w / w, SLOT.h / h);
  const dw = w * scale;
  const dh = h * scale;
  return {
    x: slotX + (SLOT.w - dw) / 2,
    y: slotY + (SLOT.h - dh) / 2,
    width: dw,
    height: dh,
  };
}
