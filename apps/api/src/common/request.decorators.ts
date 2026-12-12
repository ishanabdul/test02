import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { AccessContext } from "../access/access-context.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { clientIp, type ApiRequest, type AuthenticatedSession } from "./http.js";
import { Problems } from "./problem.js";

export const Access = createParamDecorator((_: unknown, ctx: ExecutionContext): AccessContext => {
  const a = ctx.switchToHttp().getRequest<ApiRequest>().access;
  if (!a) throw Problems.unauthenticated();
  return a;
});

export const CurrentSession = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthenticatedSession => {
    const s = ctx.switchToHttp().getRequest<ApiRequest>().session;
    if (!s) throw Problems.unauthenticated();
    return s;
  },
);

export const Meta = createParamDecorator((_: unknown, ctx: ExecutionContext): RequestMeta => {
  const req = ctx.switchToHttp().getRequest<ApiRequest>();
  return { ip: clientIp(req), userAgent: req.header("user-agent") ?? null, requestId: req.requestId };
});
