/** RFC 9457 problem details (docs/API-STANDARDS.md). */
export interface FieldError {
  path: string;
  message: string;
}

export class ProblemError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly title: string,
    readonly detail?: string,
    readonly errors?: FieldError[],
    /** Extra members (RFC 9457 extensions), e.g. possible duplicates the caller may review. */
    readonly extensions?: Record<string, unknown>,
  ) {
    super(detail ?? title);
  }
}

export const Problems = {
  validation: (errors: FieldError[]) =>
    new ProblemError(400, "VALIDATION_FAILED", "Request validation failed", undefined, errors),
  unauthenticated: () => new ProblemError(401, "UNAUTHENTICATED", "Authentication required"),
  invalidCredentials: () => new ProblemError(401, "INVALID_CREDENTIALS", "Email or password is incorrect"),
  forbidden: (detail?: string) => new ProblemError(403, "FORBIDDEN", "You do not have permission", detail),
  csrf: () => new ProblemError(403, "CSRF_FAILED", "Missing or invalid CSRF token"),
  passwordChangeRequired: () =>
    new ProblemError(403, "PASSWORD_CHANGE_REQUIRED", "Change your temporary password to continue"),
  notFound: (entity = "Resource") => new ProblemError(404, "NOT_FOUND", `${entity} not found`),
  conflict: (code: string, title: string, detail?: string) => new ProblemError(409, code, title, detail),
  preconditionRequired: () =>
    new ProblemError(428, "PRECONDITION_REQUIRED", "If-Match header with the current version is required"),
  stale: () =>
    new ProblemError(412, "STALE_VERSION", "The record was changed by someone else; reload and retry"),
  business: (code: string, title: string, detail?: string) => new ProblemError(422, code, title, detail),
};
