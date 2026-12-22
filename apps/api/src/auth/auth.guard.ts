import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Permission } from "@redbelt/shared";
import { AccessService } from "../access/access.service.js";
import { ALLOW_MUST_CHANGE, IS_PUBLIC, REQUIRED_PERMISSION } from "../access/decorators.js";
import { ENV, type Env } from "../config/env.js";
import type { ApiRequest } from "../common/http.js";
import { Problems } from "../common/problem.js";
import { sessionCookieName } from "./cookies.js";
import { SessionService } from "./session.service.js";
import { csrfTokenFor } from "./tokens.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Global guard. Deny by default: every route needs a valid session unless marked @Public, and
 * must declare either @RequirePermission or @AllowMustChangePassword (self-service routes).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    private readonly access: AccessService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<ApiRequest>();
    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    const token = cookies[sessionCookieName(this.env)];
    if (!token) throw Problems.unauthenticated();
    const session = await this.sessions.resolve(token);
    if (!session) throw Problems.unauthenticated();

    const access = await this.access.forUser(session.userId);
    if (this.sessions.isIdleExpired(session, access.isPrivileged)) {
      await this.sessions.revoke(session.id, "idle_timeout");
      throw Problems.unauthenticated();
    }
    if (!SAFE_METHODS.has(req.method) && !this.sessions.csrfMatches(token, req.header("x-csrf-token"))) {
      throw Problems.csrf();
    }

    const selfService = this.reflector.getAllAndOverride<boolean>(ALLOW_MUST_CHANGE, targets) === true;
    if (session.mustChangePassword && !selfService) throw Problems.passwordChangeRequired();

    const permission = this.reflector.getAllAndOverride<Permission | Permission[] | undefined>(
      REQUIRED_PERMISSION,
      targets,
    );
    if (!permission && !selfService) throw Problems.forbidden("Route has no permission declared");
    const anyOf = permission === undefined ? [] : Array.isArray(permission) ? permission : [permission];
    if (anyOf.length && !anyOf.some((p) => access.hasAnywhere(p))) throw Problems.forbidden();

    await this.sessions.touch(session);
    req.session = {
      id: session.id,
      userId: session.userId,
      mustChangePassword: session.mustChangePassword,
      csrfToken: csrfTokenFor(token),
    };
    req.access = access;
    return true;
  }
}
