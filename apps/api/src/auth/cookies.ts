import type { CookieOptions, Response } from "express";
import { SECURITY_POLICY } from "../config/security-policy.js";
import type { Env } from "../config/env.js";

/** `__Host-` prefix in production: Secure, Path=/, no Domain (docs/API-STANDARDS.md). */
export const sessionCookieName = (env: Env) => (env.isProduction ? "__Host-rb_session" : "rb_session");

const options = (env: Env): CookieOptions => ({
  httpOnly: true,
  secure: env.isProduction,
  sameSite: "lax",
  path: "/",
});

export function setSessionCookie(res: Response, env: Env, token: string): void {
  res.cookie(sessionCookieName(env), token, { ...options(env), maxAge: SECURITY_POLICY.sessionAbsoluteMs });
}

export function clearSessionCookie(res: Response, env: Env): void {
  res.clearCookie(sessionCookieName(env), options(env));
}
