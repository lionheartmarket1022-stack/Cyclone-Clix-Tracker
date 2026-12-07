import { handlePixel } from "../../lib/public.js";

export default async (req, context) => handlePixel(req, context);

export const config = {
  path: "/px/:click_id",
};
