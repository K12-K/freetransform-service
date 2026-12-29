import { rgb } from "pdf-lib";
import { placeFor, a4Guides } from "./layout.js";

/**
 * Puts cropped labels onto output pages. Both the vector and raster paths feed it, so the page
 * geometry exists in exactly one place.
 *
 *   const c = createComposer(outDoc, layout, { guides });
 *   c.place(width, height, (page, rect) => page.drawPage(embedded, rect));
 */
export function createComposer(out, layout, { guides = false } = {}) {
  let i = 0;
  let page = null;

  return {
    place(w, h, draw) {
      const p = placeFor(layout, i, w, h);
      if (p.newPage) {
        page = out.addPage([p.pageW, p.pageH]);
        // Drawn first, so labels always sit on top of them.
        if (layout === "a4-4" && guides) {
          for (const g of a4Guides()) {
            page.drawLine({
              start: { x: g.x1, y: g.y1 },
              end: { x: g.x2, y: g.y2 },
              thickness: 0.6,
              color: rgb(0.45, 0.45, 0.45),
              dashArray: [4, 3],
            });
          }
        }
      }
      draw(page, p.rect);
      i++;
    },
    get count() {
      return i;
    },
  };
}
