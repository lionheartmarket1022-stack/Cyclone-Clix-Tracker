import { handleApi } from "../../lib/api.js";

export default async (req, context) => handleApi(req, context);

export const config = {
  // `*` is one path segment. Public stats and token rotation are deeper than the original routes.
  path: [
    "/api/*",
    "/api/*/*",
    "/api/*/*/*",
    "/api/*/*/*/*",
    "/api/public/stats/*",
    "/api/links/*/public-stats/rotate",
  ],
};
