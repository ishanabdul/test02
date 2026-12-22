import { describe, expect, it } from "vitest";
import { normalisePhone, parseCsv, parseDate } from "../../src/imports/csv.js";

describe("import helpers", () => {
  it("reads CSV with quotes, commas, new lines, CRLF and a byte-order mark", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\n\n"two\nlines",z')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["two\nlines", "z"],
    ]);
  });

  it("writes UAE phone numbers in international form", () => {
    for (const p of [
      "050 123 4567",
      "0501234567",
      "971501234567",
      "00971501234567",
      "+971 50-123-4567",
      "501234567",
    ])
      expect(normalisePhone(p)).toBe("+971501234567");
    expect(normalisePhone("+44 20 7946 0958")).toBe("+442079460958");
    expect(normalisePhone("12345")).toBeNull();
  });

  it("reads dates day-first and flags ones that could be read either way", () => {
    expect(parseDate("2015-03-04")).toEqual({ date: "2015-03-04", ambiguous: false });
    expect(parseDate("04/03/2015")).toEqual({ date: "2015-03-04", ambiguous: true });
    expect(parseDate("25/03/2015")).toEqual({ date: "2015-03-25", ambiguous: false });
    expect(parseDate("31/02/2015")).toBeNull();
    expect(parseDate("March 4")).toBeNull();
  });
});
