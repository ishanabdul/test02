/**
 * Writes docs/api/openapi.json from controller metadata. `--check` exits 1 when the committed file
 * is out of date (run in CI).
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTROLLERS } from "../app.module.js";
import { buildOpenApi } from "./spec.js";

const here = dirname(fileURLToPath(import.meta.url));
const apiRoot = resolve(here, "../..");
const target = resolve(apiRoot, "../../docs/api/openapi.json");

export function renderOpenApi(): string {
  const pkg = JSON.parse(readFileSync(resolve(apiRoot, "package.json"), "utf8")) as { version: string };
  return JSON.stringify(buildOpenApi(CONTROLLERS, pkg.version), null, 2) + "\n";
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const next = renderOpenApi();
  if (process.argv.includes("--check")) {
    let current = "";
    try {
      current = readFileSync(target, "utf8");
    } catch {
      /* missing */
    }
    if (current !== next) {
      console.error("docs/api/openapi.json is out of date: run `pnpm openapi`");
      process.exit(1);
    }
    console.log("docs/api/openapi.json is up to date");
  } else {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, next);
    console.log(`wrote ${target}`);
  }
}
