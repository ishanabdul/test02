import "reflect-metadata";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTROLLERS } from "../../src/app.module.js";
import { renderOpenApi } from "../../src/openapi/export.js";
import { buildOpenApi, listRoutes } from "../../src/openapi/spec.js";

describe("OpenAPI document", () => {
  const routes = listRoutes(CONTROLLERS);
  const spec = buildOpenApi(CONTROLLERS, "test") as {
    openapi: string;
    paths: Record<string, Record<string, Record<string, unknown>>>;
  };

  it("every route has an @ApiDoc summary", () => {
    const missing = routes.filter((r) => !r.doc?.summary).map((r) => `${r.controller}.${r.handler}`);
    expect(missing).toEqual([]);
  });

  it("every route appears once, with its permission", () => {
    const ops = Object.values(spec.paths).flatMap((p) => Object.values(p));
    expect(ops).toHaveLength(routes.length);
    for (const op of ops) expect(op["x-permission"]).toBeTruthy();
    expect(spec.openapi).toBe("3.1.0");
  });

  it("documents request bodies from the zod schemas (input shape)", () => {
    const create = spec.paths["/api/v1/branches"]!.post!;
    const schema = (create.requestBody as { content: Record<string, { schema: Record<string, unknown> }> })
      .content["application/json"]!.schema;
    expect(schema.required).toEqual(expect.arrayContaining(["code", "name"]));
    expect(schema.additionalProperties).toBe(false);
    expect(Object.keys(create.responses as object)).toContain("201");
    expect(spec.paths["/api/v1/auth/login"]!.post!["x-permission"]).toBe("public");
    expect(Object.keys(spec.paths["/api/v1/auth/logout"]!.post!.responses as object)).toContain("204");
  });

  it("never documents a password or token as a query parameter", () => {
    const params = Object.values(spec.paths)
      .flatMap((p) => Object.values(p))
      .flatMap((op) => (op.parameters as { name: string; in: string }[] | undefined) ?? [])
      .filter((p) => p.in === "query")
      .map((p) => p.name.toLowerCase());
    expect(params.filter((n) => /password|token|secret/.test(n))).toEqual([]);
  });

  it("docs/api/openapi.json is up to date (run `pnpm openapi`)", () => {
    const committed = readFileSync(resolve(import.meta.dirname, "../../../../docs/api/openapi.json"), "utf8");
    expect(committed).toBe(renderOpenApi());
  });
});
