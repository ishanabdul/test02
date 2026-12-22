import { SetMetadata } from "@nestjs/common";
import type { z } from "zod";

export const API_DOC = "rb:apiDoc";

export interface ApiDocOptions {
  summary: string;
  /** Request body schema (the same zod schema the handler parses). */
  body?: z.ZodType;
  /** Query-string schema. */
  query?: z.ZodType;
  /** Success status, when not the method default (GET/PATCH/POST action 200, POST create 201). */
  status?: number;
  /** Requires If-Match with the resource version. */
  ifMatch?: boolean;
}

/** OpenAPI description for a route. Every route must carry one (test/unit/openapi.test.ts). */
export const ApiDoc = (opts: ApiDocOptions) => SetMetadata(API_DOC, opts);
