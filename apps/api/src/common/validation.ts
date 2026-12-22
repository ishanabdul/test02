import type { z } from "zod";
import { Problems } from "./problem.js";

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw Problems.validation(
      result.error.issues.map((i) => ({ path: i.path.join(".") || "(body)", message: i.message })),
    );
  }
  return result.data;
}

/** ETag helpers: weak validator of the row version. */
export const etag = (version: number) => `W/"${version}"`;

export function parseIfMatch(header: string | undefined): number {
  if (!header) throw Problems.preconditionRequired();
  const m = /^(?:W\/)?"(\d{1,9})"$/.exec(header.trim());
  if (!m?.[1]) throw Problems.preconditionRequired();
  return Number(m[1]);
}
