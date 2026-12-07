import { handleApi } from "../../lib/api.js";

export default async (req, context) => handleApi(req, context);

export const config = {
  path: ["/api/*", "/api/*/*"],
};
