// Tool registry. A new tool is one folder with `meta` and `run`, plus one line here.
import * as flipkartLabelCrop from "./flipkartLabelCrop/index.js";

export const tools = {
  [flipkartLabelCrop.meta.id]: flipkartLabelCrop,
};
