import { Body, Controller, Get, HttpCode, Inject, Post, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { AllowMustChangePassword, Public } from "../access/decorators.js";
import { ENV, type Env } from "../config/env.js";
import type { AuthenticatedSession } from "../common/http.js";
import { Access, CurrentSession, Meta } from "../common/request.decorators.js";
import { parse } from "../common/validation.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuthService, type RequestMeta } from "./auth.service.js";
import { clearSessionCookie, setSessionCookie } from "./cookies.js";
import { ApiDoc } from "../openapi/doc.js";

const LoginBody = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(256),
});

const ChangePasswordBody = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(1).max(256),
});

@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiDoc({ summary: "Sign in with email and password", body: LoginBody })
  @Post("login")
  @HttpCode(200)
  async login(@Body() body: unknown, @Meta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    const { email, password } = parse(LoginBody, body);
    const result = await this.auth.login(email, password, meta);
    setSessionCookie(res, this.env, result.token);
    return { user: result.user, csrfToken: result.csrfToken };
  }

  @AllowMustChangePassword()
  @ApiDoc({ summary: "Sign out (ends the session)" })
  @Post("logout")
  @HttpCode(204)
  async logout(
    @CurrentSession() session: AuthenticatedSession,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(session.id, session.userId, meta);
    clearSessionCookie(res, this.env);
  }

  @AllowMustChangePassword()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiDoc({ summary: "Change own password", body: ChangePasswordBody })
  @Post("change-password")
  @HttpCode(200)
  async changePassword(
    @Body() body: unknown,
    @CurrentSession() session: AuthenticatedSession,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { currentPassword, newPassword } = parse(ChangePasswordBody, body);
    const issued = await this.auth.changePassword(session.userId, currentPassword, newPassword, meta);
    setSessionCookie(res, this.env, issued.token);
    return { csrfToken: issued.csrfToken };
  }

  /** Who am I, and what may I do where. The UI uses this to shape navigation (never as security). */
  @AllowMustChangePassword()
  @ApiDoc({ summary: "Current user, permissions by branch, CSRF token" })
  @Get("me")
  async me(@CurrentSession() session: AuthenticatedSession, @Access() access: AccessContext) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: session.userId },
      select: { id: true, email: true, fullName: true, mustChangePassword: true },
    });
    return {
      user,
      csrfToken: session.csrfToken,
      branchScope: access.rlsScope === "all" ? "all" : [...access.rlsScope].sort(),
      permissions: access.permissionList(),
    };
  }
}
