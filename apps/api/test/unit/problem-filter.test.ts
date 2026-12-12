import { describe, expect, it, vi } from "vitest";
import { ProblemFilter } from "../../src/common/problem.filter.js";
import { Prisma } from "../../src/generated/prisma/client.js";

function run(exception: unknown) {
  const res = { status: vi.fn(), type: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.type.mockReturnValue(res);
  const req = { requestId: "req-1", method: "POST", path: "/x" };
  const host = { switchToHttp: () => ({ getResponse: () => res, getRequest: () => req }) };
  new ProblemFilter().catch(exception, host as never);
  return {
    status: res.status.mock.calls[0]![0] as number,
    body: res.json.mock.calls[0]![0] as Record<string, unknown>,
  };
}

const pgError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError("db said no: Failing row contains (secret data)", {
    code: "P2010",
    clientVersion: "test",
    meta: { driverAdapterError: { cause: { originalCode: code, kind: "postgres" } } },
  });

describe("ProblemFilter", () => {
  it.each([
    ["23514", 422, "CONSTRAINT_VIOLATED"],
    ["23505", 409, "DUPLICATE"],
    ["23503", 409, "REFERENCE_CONFLICT"],
    ["42501", 403, "FORBIDDEN"],
  ])("maps SQLSTATE %s to %i without leaking the database message", (code, status, problem) => {
    const { status: s, body } = run(pgError(code));
    expect(s).toBe(status);
    expect(body.code).toBe(problem);
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("unknown errors become 500 with no internals", () => {
    const { status, body } = run(new Error("connection string postgres://user:pw@host"));
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("pw@");
    expect(body.requestId).toBe("req-1");
  });
});
