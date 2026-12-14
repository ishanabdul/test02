import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from "@nestjs/common";
import type { Response } from "express";
import { Prisma } from "../generated/prisma/client.js";
import type { ApiRequest } from "./http.js";
import { ProblemError } from "./problem.js";

const TYPE_BASE = "https://errors.redbelt.app/";

const PG_CODES: Record<string, () => ProblemError> = {
  "23505": () => new ProblemError(409, "DUPLICATE", "A record with these values already exists"),
  "23503": () => new ProblemError(409, "REFERENCE_CONFLICT", "The record is linked to another record"),
  "23514": () => new ProblemError(422, "CONSTRAINT_VIOLATED", "The data breaks a data-integrity rule"),
  "23P01": () => new ProblemError(409, "OVERLAP", "The record overlaps an existing one"),
  "42501": () => new ProblemError(403, "FORBIDDEN", "You do not have permission"),
};

/** SQLSTATE carried by a Prisma driver-adapter error, if any. */
function postgresCode(e: Prisma.PrismaClientKnownRequestError): string | undefined {
  const meta = e.meta as { driverAdapterError?: { cause?: { originalCode?: unknown } } } | undefined;
  const code = meta?.driverAdapterError?.cause?.originalCode;
  return typeof code === "string" ? code : undefined;
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger("Problem");

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<ApiRequest>();
    const problem = this.toProblem(exception, req);
    res
      .status(problem.status)
      .type("application/problem+json")
      .json({
        // Extensions first so they can never override the standard members.
        ...(problem.extensions ?? {}),
        type: TYPE_BASE + problem.code.toLowerCase().replaceAll("_", "-"),
        title: problem.title,
        status: problem.status,
        ...(problem.detail ? { detail: problem.detail } : {}),
        code: problem.code,
        requestId: req.requestId,
        ...(problem.errors?.length ? { errors: problem.errors } : {}),
      });
  }

  private toProblem(exception: unknown, req: ApiRequest): ProblemError {
    if (exception instanceof ProblemError) return exception;
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status === 404) return new ProblemError(404, "NOT_FOUND", "Not found");
      if (status === 429) return new ProblemError(429, "RATE_LIMITED", "Too many requests; try again later");
      if (status === 413) return new ProblemError(413, "PAYLOAD_TOO_LARGE", "Request body too large");
      if (status === 400) return new ProblemError(400, "BAD_REQUEST", "Malformed request");
      if (status < 500) return new ProblemError(status, "HTTP_" + status, exception.message);
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === "P2002")
        return new ProblemError(409, "DUPLICATE", "A record with these values already exists");
      if (exception.code === "P2025") return new ProblemError(404, "NOT_FOUND", "Not found");
      // A database rule caught something the service layer should have: answer with a 4xx, but
      // warn so the gap gets closed. Never echo the database message (it can contain row data).
      const code = postgresCode(exception);
      const mapped = code ? PG_CODES[code] : undefined;
      if (mapped) {
        this.logger.warn(
          `[${req.requestId}] ${req.method} ${req.path}: database rejected request (SQLSTATE ${code})`,
        );
        return mapped();
      }
    }
    // Body-parser errors (malformed JSON) carry a status/type.
    const e = exception as { status?: number; type?: string };
    if (e?.type === "entity.parse.failed") return new ProblemError(400, "BAD_REQUEST", "Malformed JSON body");
    if (e?.type === "entity.too.large")
      return new ProblemError(413, "PAYLOAD_TOO_LARGE", "Request body too large");

    // Unexpected: log server-side with request id; never leak internals to the client.
    const err = exception instanceof Error ? exception : new Error(String(exception));
    this.logger.error(`[${req.requestId}] ${req.method} ${req.path}: ${err.name}: ${err.message}`, err.stack);
    return new ProblemError(500, "INTERNAL", "Unexpected error");
  }
}
