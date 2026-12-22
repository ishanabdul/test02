/**
 * Small RFC 4180 CSV reader (quotes, doubled quotes, commas and new lines inside quotes, CRLF or LF,
 * an optional UTF-8 byte-order mark as Excel writes it). Returns rows of cells; blank lines are dropped.
 */
export function parseCsv(text: string): string[][] {
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
      continue;
    }
    if (c === '"' && cell === "") quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

/** UAE numbers written locally (050 123 4567, 971501234567, 00971...) to E.164; null if it cannot be read. */
export function normalisePhone(v: string): string | null {
  let p = v.replace(/[\s().-]/g, "");
  if (!p) return null;
  if (p.startsWith("00")) p = `+${p.slice(2)}`;
  else if (/^971\d{8,9}$/.test(p)) p = `+${p}`;
  else if (/^0\d{8,9}$/.test(p)) p = `+971${p.slice(1)}`;
  else if (/^5\d{8}$/.test(p)) p = `+971${p}`;
  return /^\+[1-9]\d{6,14}$/.test(p) ? p : null;
}

/**
 * A date as YYYY-MM-DD. Accepts YYYY-MM-DD and day-first D/M/YYYY or D-M-YYYY (the UAE order).
 * `ambiguous` is set when the day could also be read as the month (both 12 or under, and different).
 */
export function parseDate(v: string): { date: string; ambiguous: boolean } | null {
  const t = v.trim();
  let y: number, m: number, d: number;
  let ambiguous = false;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t);
  if (iso) [y, m, d] = [+iso[1]!, +iso[2]!, +iso[3]!];
  else if (dmy) {
    [d, m, y] = [+dmy[1]!, +dmy[2]!, +dmy[3]!];
    ambiguous = d <= 12 && m <= 12 && d !== m;
  } else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return { date: dt.toISOString().slice(0, 10), ambiguous };
}
