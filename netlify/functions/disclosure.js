import { handleDisclosure } from "../../lib/public.js";

export default async (req, context) => handleDisclosure(req, context);

export const config = {
  path: "/d/:click_id",
};
