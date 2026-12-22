/**
 * A small RFC 4180 CSV parser: quoted fields may hold commas, quotes ("" inside quotes) and
 * line breaks; CRLF or LF line ends; a leading byte-order mark is dropped. Used by the Google
 * Sheets import, whose CSV export quotes any cell with a comma in it (a title such as
 * "Meissen Porcelain Manufactory, c. 1737" used to shift every later column).
 */
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const endField = () => { row.push(field); field = ''; };
  const endRow = () => { endField(); rows.push(row); row = []; };
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') endField();
    else if (c === '\n') endRow();
    else if (c === '\r') { if (text[i + 1] === '\n') i++; endRow(); }
    else field += c;
  }
  if (field !== '' || row.length) endRow();
  return rows;
};

/** CSV text to rows of objects keyed by the header row (trimmed); short rows are padded. */
export const csvToRecords = (text: string): { headers: string[]; records: Record<string, string>[] } => {
  const [head = [], ...body] = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ''));
  const headers = head.map((h) => h.trim());
  const records = body.map((r) => Object.fromEntries(headers.map((h, idx) => [h, (r[idx] ?? '').trim()])));
  return { headers, records };
};
