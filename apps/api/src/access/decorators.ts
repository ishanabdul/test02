import { SetMetadata } from "@nestjs/common";
import type { Permission } from "@redbelt/shared";

export const IS_PUBLIC = "rb:isPublic";
export const REQUIRED_PERMISSION = "rb:requiredPermission";
export const ALLOW_MUST_CHANGE = "rb:allowMustChangePassword";

/** No session needed (login, health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * Gate 1 of 4 (docs/SECURITY.md §3): the caller must hold the permission somewhere.
 * Services then check it at the target branch, repositories filter, and RLS backs it up.
 */
export const RequirePermission = (permission: Permission) => SetMetadata(REQUIRED_PERMISSION, permission);

/** Endpoint reachable while the user still has a temporary password (me, change-password, logout). */
export const AllowMustChangePassword = () => SetMetadata(ALLOW_MUST_CHANGE, true);
