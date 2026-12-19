import { Badge } from "@redbelt/ui";
import type { User } from "@/lib/types";

export function userStatus(u: User) {
  if (u.status === "disabled") return <Badge>Disabled</Badge>;
  if (u.lockedUntil && new Date(u.lockedUntil) > new Date()) return <Badge tone="warning">Locked</Badge>;
  if (u.mustChangePassword) return <Badge tone="info">Must change password</Badge>;
  return <Badge tone="success">Active</Badge>;
}
