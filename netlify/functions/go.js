import { handleRedirect } from "../../lib/tracking.js";

export default async (req, context) => handleRedirect(req, context);

export const config = {
  path: "/l/:slug",
};
