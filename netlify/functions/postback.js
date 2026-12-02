import { handlePostback } from "../../lib/public.js";

export default async (req, context) => handlePostback(req);

export const config = {
  path: "/pb",
};
