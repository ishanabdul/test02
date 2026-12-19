import type { LoggerService } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { pino, type DestinationStream, type Logger } from "pino";
import type { ApiRequest } from "./http.js";

/**
 * Structured JSON logging (SECURITY.md §7). Sensitive fields are replaced with "[REDACTED]" wherever
 * they appear in a log object, at the top level or one/two levels deep. Request logs carry only
 * method, path (no query string), status, duration, request id and user id; never bodies, headers
 * or cookies.
 */
const SENSITIVE = [
  "password",
  "currentPassword",
  "newPassword",
  "temporaryPassword",
  "passwordHash",
  "token",
  "csrfToken",
  "sessionToken",
  "secret",
  "authorization",
  "cookie",
  "set-cookie",
  "iban",
  "emiratesId",
  "medical",
  "medicalNotes",
  "medicalConditions",
];

export const REDACT_PATHS = SENSITIVE.flatMap((k) => {
  const key = /^[A-Za-z_$][\w$]*$/.test(k) ? k : `["${k}"]`;
  const dot = key.startsWith("[") ? key : `.${key}`;
  return [key, `*${dot}`, `*.*${dot}`];
});

export function createLogger(
  opts: { level?: string; enabled?: boolean } = {},
  destination?: DestinationStream,
): Logger {
  return pino(
    {
      level: opts.level ?? "info",
      enabled: opts.enabled ?? true,
      base: { service: "redbelt-api" },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
      formatters: { level: (label) => ({ level: label }) },
    },
    destination,
  );
}

/** Routes NestJS's own log calls (bootstrap, exception filter) through pino. */
export class PinoNestLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}

  private write(level: "info" | "warn" | "error" | "debug" | "trace", message: unknown, rest: unknown[]) {
    // Nest passes (message, context) or (message, stack, context).
    const context = typeof rest.at(-1) === "string" ? (rest.at(-1) as string) : undefined;
    const stack = rest.length > 1 && typeof rest[0] === "string" ? rest[0] : undefined;
    const fields: Record<string, unknown> = {};
    if (context) fields.context = context;
    if (stack) fields.stack = stack;
    if (message instanceof Error) {
      fields.err = message;
      this.logger[level](fields, message.message);
    } else if (typeof message === "object" && message !== null) {
      this.logger[level]({ ...fields, ...(message as object) });
    } else {
      this.logger[level](fields, String(message));
    }
  }

  log(message: unknown, ...rest: unknown[]) {
    this.write("info", message, rest);
  }
  error(message: unknown, ...rest: unknown[]) {
    this.write("error", message, rest);
  }
  warn(message: unknown, ...rest: unknown[]) {
    this.write("warn", message, rest);
  }
  debug(message: unknown, ...rest: unknown[]) {
    this.write("debug", message, rest);
  }
  verbose(message: unknown, ...rest: unknown[]) {
    this.write("trace", message, rest);
  }
}

/** One log line per request, written when the response finishes. */
export function requestLogMiddleware(logger: Logger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const r = req as ApiRequest;
      const status = res.statusCode;
      const line = {
        requestId: r.requestId,
        method: req.method,
        // originalUrl without the query string: queries can hold search terms (names, phones).
        path: req.originalUrl.split("?")[0],
        status,
        durationMs: Number((process.hrtime.bigint() - start) / 1_000_000n),
        ...(r.session ? { userId: r.session.userId } : {}),
      };
      if (status >= 500) logger.error(line, "request failed");
      else if (status >= 400) logger.warn(line, "request rejected");
      else logger.info(line, "request completed");
    });
    next();
  };
}
