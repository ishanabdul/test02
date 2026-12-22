import "reflect-metadata";
import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants.js";
import { RequestMethod, type Type } from "@nestjs/common";
import { z } from "zod";
import { IS_PUBLIC, REQUIRED_PERMISSION, ALLOW_MUST_CHANGE } from "../access/decorators.js";
import { API_DOC, type ApiDocOptions } from "./doc.js";

const PREFIX = "/api/v1";

type JsonSchema = Record<string, unknown>;

function toSchema(schema: z.ZodType): JsonSchema {
  // io: "input" describes what clients send (before transforms/defaults are applied).
  const s = z.toJSONSchema(schema, { io: "input", unrepresentable: "any", target: "draft-2020-12" });
  delete (s as { $schema?: string }).$schema;
  return s as JsonSchema;
}

function queryParameters(schema: z.ZodType): JsonSchema[] {
  const s = toSchema(schema) as { properties?: Record<string, JsonSchema>; required?: string[] };
  return Object.entries(s.properties ?? {}).map(([name, prop]) => ({
    name,
    in: "query",
    required: (s.required ?? []).includes(name),
    schema: prop,
  }));
}

const PROBLEM_REF = { $ref: "#/components/schemas/Problem" };
const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: PROBLEM_REF } },
});

function joinPath(base: string, sub: string): string {
  const parts = [base, sub].map((p) => p.replace(/^\/+|\/+$/g, "")).filter(Boolean);
  return `${PREFIX}/${parts.join("/")}`.replace(/\/+$/, "") || PREFIX;
}

export interface RouteInfo {
  controller: string;
  handler: string;
  method: string;
  path: string;
  doc: ApiDocOptions | undefined;
}

export function listRoutes(controllers: readonly Type[]): RouteInfo[] {
  const out: RouteInfo[] = [];
  for (const c of controllers) {
    const base = String(Reflect.getMetadata(PATH_METADATA, c) ?? "");
    for (const name of Object.getOwnPropertyNames(c.prototype)) {
      if (name === "constructor") continue;
      const fn = (c.prototype as Record<string, unknown>)[name];
      if (typeof fn !== "function") continue;
      const m = Reflect.getMetadata(METHOD_METADATA, fn) as RequestMethod | undefined;
      if (m === undefined) continue;
      out.push({
        controller: c.name,
        handler: name,
        method: RequestMethod[m].toLowerCase(),
        path: joinPath(base, String(Reflect.getMetadata(PATH_METADATA, fn) ?? "")),
        doc: Reflect.getMetadata(API_DOC, fn) as ApiDocOptions | undefined,
      });
    }
  }
  return out;
}

/** OpenAPI 3.1 document built from controller metadata and the zod schemas handlers parse. */
export function buildOpenApi(controllers: readonly Type[], version: string): JsonSchema {
  const paths: Record<string, Record<string, JsonSchema>> = {};
  for (const c of controllers) {
    for (const r of listRoutes([c])) {
      const fn = (c.prototype as Record<string, unknown>)[r.handler] as object;
      const isPublic = Reflect.getMetadata(IS_PUBLIC, fn) === true;
      const required = Reflect.getMetadata(REQUIRED_PERMISSION, fn) as string | string[] | undefined;
      const permission = Array.isArray(required) ? required.join(" or ") : required;
      const allowMustChange = Reflect.getMetadata(ALLOW_MUST_CHANGE, fn) === true;
      const doc = r.doc ?? { summary: r.handler };
      const oaPath = r.path.replace(/:(\w+)/g, "{$1}");
      const params: JsonSchema[] = [...r.path.matchAll(/:(\w+)/g)].map((m) => ({
        name: m[1],
        in: "path",
        required: true,
        schema: { type: "string", format: "uuid" },
      }));
      if (doc.query) params.push(...queryParameters(doc.query));
      if (doc.ifMatch)
        params.push({
          name: "If-Match",
          in: "header",
          required: true,
          description: 'Current version from the ETag, e.g. W/"3"',
          schema: { type: "string" },
        });
      const httpCode = Reflect.getMetadata(HTTP_CODE_METADATA, fn) as number | undefined;
      const successStatus = String(doc.status ?? httpCode ?? (r.method === "post" ? 201 : 200));
      const responses: Record<string, unknown> = {
        [successStatus]:
          successStatus === "204"
            ? { description: "No content" }
            : { description: "Success", content: { "application/json": {} } },
        "400": problem("Malformed request"),
        "422": problem("Validation failed"),
      };
      if (!isPublic) {
        responses["401"] = problem("No valid session");
        responses["403"] = problem("Missing permission, or the branch is outside your scope");
      }
      if (params.some((p) => p.in === "path")) responses["404"] = problem("Not found or not visible to you");
      if (doc.ifMatch) {
        responses["412"] = problem("Version is stale; reload and retry");
        responses["428"] = problem("If-Match header required");
      }
      if (r.method !== "get") responses["409"] = problem("Conflicts with the current state");
      const op: JsonSchema = {
        operationId: `${r.controller.replace(/Controller$/, "")}_${r.handler}`,
        summary: doc.summary,
        tags: [r.controller.replace(/Controller$/, "")],
        "x-permission": isPublic ? "public" : (permission ?? "authenticated"),
        ...(allowMustChange ? { "x-allowed-with-temporary-password": true } : {}),
        ...(permission
          ? {
              description: `Requires \`${permission}\` (checked again at the target branch in the service layer and by row-level security).`,
            }
          : {}),
        ...(isPublic ? { security: [] } : {}),
        ...(params.length ? { parameters: params } : {}),
        ...(doc.body
          ? {
              requestBody: {
                required: true,
                content: { "application/json": { schema: toSchema(doc.body) } },
              },
            }
          : {}),
        responses,
      };
      (paths[oaPath] ??= {})[r.method] = op;
    }
  }
  const sortedPaths = Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b)));
  return {
    openapi: "3.1.0",
    info: {
      title: "Red Belt Academy ERP API",
      version,
      description:
        "REST API under /api/v1. Errors are RFC 9457 problem+json. State-changing requests need the " +
        "session cookie and the X-CSRF-Token header. Branch scope is enforced server-side for every operation.",
    },
    servers: [{ url: "/" }],
    security: [{ session: [], csrf: [] }],
    components: {
      securitySchemes: {
        session: { type: "apiKey", in: "cookie", name: "rb_session" },
        csrf: { type: "apiKey", in: "header", name: "X-CSRF-Token" },
      },
      schemas: {
        Problem: {
          type: "object",
          required: ["type", "title", "status", "code"],
          properties: {
            type: { type: "string", format: "uri" },
            title: { type: "string" },
            status: { type: "integer" },
            detail: { type: "string" },
            code: { type: "string" },
            requestId: { type: "string" },
            errors: {
              type: "array",
              items: {
                type: "object",
                properties: { path: { type: "string" }, message: { type: "string" } },
              },
            },
          },
        },
      },
    },
    paths: sortedPaths,
  };
}
