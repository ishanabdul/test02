import "reflect-metadata";
import { type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import { AppModule, CONTROLLERS } from "./app.module.js";
import { buildOpenApi } from "./openapi/spec.js";
import type { Env } from "./config/env.js";
import { requestIdMiddleware } from "./common/http.js";
import { createLogger, PinoNestLogger, requestLogMiddleware } from "./common/logger.js";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

export async function createApp(
  env: Env,
  opts: { throttle?: boolean; logger?: boolean } = {},
): Promise<INestApplication> {
  const logger = createLogger({ level: env.LOG_LEVEL, enabled: opts.logger !== false });
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env, opts), {
    logger: opts.logger === false ? false : new PinoNestLogger(logger),
    bodyParser: false,
    // Webhook signatures are checked over the exact bytes received.
    rawBody: true,
  });
  app.set("trust proxy", env.TRUST_PROXY_HOPS);
  app.disable("x-powered-by");
  app.use(requestIdMiddleware);
  if (opts.logger !== false) app.use(requestLogMiddleware(logger));
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      hsts: env.isProduction ? { maxAge: 31_536_000, includeSubDomains: true } : false,
      referrerPolicy: { policy: "no-referrer" },
    }),
  );
  // Reject cross-site state-changing requests whose Origin is not an allowed web origin
  // (defence in depth alongside SameSite cookies and the CSRF header).
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.header("origin");
    if (!SAFE.has(req.method) && origin && !env.webOrigins.includes(origin)) {
      res.status(403).type("application/problem+json").json({
        type: "https://errors.redbelt.app/origin-not-allowed",
        title: "Origin not allowed",
        status: 403,
        code: "ORIGIN_NOT_ALLOWED",
      });
      return;
    }
    next();
  });
  app.enableCors({
    origin: env.webOrigins,
    credentials: true,
    allowedHeaders: ["Content-Type", "X-CSRF-Token", "If-Match", "Idempotency-Key", "X-Request-Id"],
    exposedHeaders: ["ETag", "Location", "X-Request-Id"],
  });
  app.use(cookieParser());
  app.useBodyParser("json", { limit: "256kb" });
  // Spreadsheet imports arrive as CSV text (up to about 5,000 rows); nothing else accepts text/csv.
  app.useBodyParser("text", { limit: "2mb", type: "text/csv" });
  // API description for developers; not exposed in production (API-STANDARDS "Documentation").
  if (!env.isProduction) {
    const spec = buildOpenApi(CONTROLLERS, "dev");
    app.use("/api/docs", (req: Request, res: Response, next: NextFunction) => {
      if (req.method === "GET" && req.path === "/") res.json(spec);
      else next();
    });
  }
  app.setGlobalPrefix("api/v1");
  app.enableShutdownHooks();
  return app;
}
