// Preserve numeric precision and protect spreadsheet readers from formula injection.
export function exportCsv(filename, headers, rows) {
  const cell = value => {
    let s = String(value ?? '');
    if (typeof value !== 'number' && /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  const csv = [headers, ...rows].map(row => row.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], {type:'text/csv;charset=utf-8'}));
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
