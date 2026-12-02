import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnv } from "../lib/env.js";
import { seedAdmin } from "../lib/auth.js";
import { closePool } from "../lib/db.js";
import { migrate } from "./migrate.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

loadDotEnv(path.join(root, ".env"));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  migrate()
    .then(() => seedAdmin())
    .then((result) => {
      console.log(result.created ? "operator created" : "operator already present or env missing");
    })
    .then(() => closePool())
    .catch(async (err) => {
      console.error(err);
      await closePool();
      process.exit(1);
    });
}
