/**
 * Session and login policy from docs/SECURITY.md §2. Values are the documented defaults;
 * change them here only with an entry in docs/RELEASE-LOG.md.
 */
export const SECURITY_POLICY = {
  sessionAbsoluteMs: 12 * 60 * 60 * 1000,
  sessionIdleMs: 8 * 60 * 60 * 1000,
  sessionIdlePrivilegedMs: 30 * 60 * 1000,
  /** Avoid a DB write on every request: refresh last_seen_at at most this often. */
  sessionTouchIntervalMs: 60 * 1000,
  maxFailedLogins: 5,
  lockoutMs: 15 * 60 * 1000,
  passwordMinLength: 12,
  passwordMaxLength: 256,
} as const;
