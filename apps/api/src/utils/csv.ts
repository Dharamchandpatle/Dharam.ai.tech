type Cell = string | number | boolean | null | undefined;

/**
 * RFC 4180 CSV. Text that a spreadsheet would run as a formula (leading = + - @ or a tab) gets a leading apostrophe,
 * because job titles and company names come from employers and must not execute when an analyst opens the file.
 */
export function toCsv(headers: string[], rows: Cell[][]): string {
  const cell = (value: Cell): string => {
    if (value === null || value === undefined) return '';
    let text = String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
