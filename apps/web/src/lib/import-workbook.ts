/** File uploads enter the same preview, mapping and review pipeline as pasted CSV. */
export async function readImportFile(file: File) {
  if (file.size > 100 * 1024) throw new Error('Split the file into batches under 100 KB.');
  if (!/\.xlsx$/i.test(file.name)) return file.text();
  const { readSheet } = await import('read-excel-file/browser');
  const rows = await readSheet(file, 1);
  if (!rows.length) throw new Error('The first worksheet is empty.');
  return rows.map(row => row.map(value => {
    const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '');
    return '"' + text.replaceAll('"', '""') + '"';
  }).join(',')).join('\n');
}
