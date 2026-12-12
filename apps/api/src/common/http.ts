import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { AccessContext } from "../access/access-context.js";

export interface AuthenticatedSession {
  id: string;
  userId: string;
  mustChangePassword: boolean;
  /** Derived from the session cookie; returned by /auth/me so the web app can recover it after a reload. */
  csrfToken: string;
}

/** Fields the API adds to Express requests. */
export interface ApiRequest extends Request {
  requestId: string;
  session?: AuthenticatedSession;
  access?: AccessContext;
}

const REQUEST_ID = /^[A-Za-z0-9._:-]{8,64}$/;

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header("x-request-id");
  const id = incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
  (req as ApiRequest).requestId = id;
  res.setHeader("X-Request-Id", id);
  next();
}

export function clientIp(req: Request): string | null {
  const ip = req.ip ?? null;
  if (!ip) return null;
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}
