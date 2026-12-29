// All geometry for the Flipkart label crop lives here.
//
// The crop window is measured against pdftoppm's 150 dpi render of an A4 page, then converted to
// points. Both the vector and the raster path read these numbers, so they stay in sync.
// The UI mirrors them in ui/lib/geometry.ts. Change both together.
//
// History: window was 380,45 480x750 and slot 265x360. Tuned on a thermal printer to the values below.

export const DPI = 150;
export const PT_PER_PX = 72 / DPI;

// The window cut from every source page, in 150 dpi pixels measured from the top left.
export const CROP_PX = { left: 390, top: 45, width: 455, height: 750 };

export const CROP_PT = {
  left: CROP_PX.left * PT_PER_PX,
  top: CROP_PX.top * PT_PER_PX,
  width: CROP_PX.width * PT_PER_PX,
  height: CROP_PX.height * PT_PER_PX,
};

// "label" layout: one page per label, this size (the thermal printer's paper).
export const SLOT = { w: 238, h: 364 };

export const A4 = { w: 595, h: 842 };

// "a4-4" layout: gap between labels, in points (10 pt = 3.5 mm, room for scissors and a guide line).
export const A4_GAP = 10;
// Dashed cutting guides stick out this far past the outer labels.
export const GUIDE_OVERSHOOT = 14;

/**
 * The scale that makes the nominal window fill the thermal page. The A4 layout reuses it, so a label
 * is the same physical size whether you print one per page or four per sheet.
 */
export const LABEL_SCALE = Math.min(SLOT.w / CROP_PT.width, SLOT.h / CROP_PT.height);

/** Size of one drawn label, in points. */
export const LABEL_DRAWN = { w: CROP_PT.width * LABEL_SCALE, h: CROP_PT.height * LABEL_SCALE };

/** Flipkart labels arrive on A4. If a page is far from that, the fixed window is probably wrong. */
export function looksLikeA4(w, h) {
  return Math.abs(w - 595.28) < 8 && Math.abs(h - 841.89) < 8;
}

export const LAYOUTS = ["label", "a4-4"];

export function normalizeLayout(v) {
  return LAYOUTS.includes(v) ? v : "label";
}

/**
 * The 2x2 block on an A4 sheet. It is centred on the page, so the gap between labels is exactly
 * A4_GAP in both directions and the outer margins come out equal on opposite sides.
 * Coordinates are PDF points, origin bottom-left.
 */
export const A4_GRID = (() => {
  const blockW = LABEL_DRAWN.w * 2 + A4_GAP;
  const blockH = LABEL_DRAWN.h * 2 + A4_GAP;
  return {
    cellW: LABEL_DRAWN.w,
    cellH: LABEL_DRAWN.h,
    blockW,
    blockH,
    left: (A4.w - blockW) / 2,
    bottom: (A4.h - blockH) / 2,
  };
})();

/**
 * Where does label number `i` go, and how big is it drawn?
 * `w`,`h` are the size of the cropped piece in points (normally the nominal window).
 * Returns the page to put it on and the rectangle to draw into.
 */
export function placeFor(layout, i, w, h) {
  if (layout === "label") {
    const s = Math.min(SLOT.w / w, SLOT.h / h);
    const dw = w * s;
    const dh = h * s;
    return {
      newPage: true,
      pageW: SLOT.w,
      pageH: SLOT.h,
      rect: { x: (SLOT.w - dw) / 2, y: (SLOT.h - dh) / 2, width: dw, height: dh },
    };
  }

  const g = A4_GRID;
  const pos = i % 4;
  const col = pos % 2;
  const topRow = pos < 2;
  const cellX = g.left + col * (g.cellW + A4_GAP);
  const cellY = topRow ? g.bottom + g.cellH + A4_GAP : g.bottom;
  const dw = w * LABEL_SCALE;
  const dh = h * LABEL_SCALE;
  return {
    newPage: pos === 0,
    pageW: A4.w,
    pageH: A4.h,
    rect: { x: cellX + (g.cellW - dw) / 2, y: cellY + (g.cellH - dh) / 2, width: dw, height: dh },
  };
}

/** Dashed cross through the middle of the gaps, for scissors. */
export function a4Guides() {
  const g = A4_GRID;
  const cx = A4.w / 2;
  const cy = A4.h / 2;
  return [
    { x1: cx, y1: g.bottom - GUIDE_OVERSHOOT, x2: cx, y2: g.bottom + g.blockH + GUIDE_OVERSHOOT },
    { x1: g.left - GUIDE_OVERSHOOT, y1: cy, x2: g.left + g.blockW + GUIDE_OVERSHOOT, y2: cy },
  ];
}
