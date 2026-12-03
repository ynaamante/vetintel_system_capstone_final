import { useEffect, useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';

type AuditEntry = {
  id: number;
  timestamp: string;
  user: string;
  action: string;
  clinic_name?: string | null;
  category: string | null;
  record_id: number | string | null;
  description: string;
  reason?: string | null;
};

const auditDate = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
const clinicName = (entry: AuditEntry) => entry.clinic_name || '—';
const targetName = (entry: AuditEntry) => [entry.category?.replace(/_/g, ' '), entry.record_id && '#' + entry.record_id].filter(Boolean).join(' ') || '—';
const pageSize = 10;

export function AuditTrail() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [exportError, setExportError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const token = localStorage.getItem('vetintel_token');
    fetch('/api/super-admin/audit-trail', { signal: controller.signal, headers: token ? { Authorization: 'Bearer ' + token } : {} })
      .then(response => {
        if (!response.ok) throw new Error('Could not load audit entries.');
        return response.json();
      }).then((records: AuditEntry[]) => {
        if (controller.signal.aborted) return;
        setEntries(records);
        setLoadState('ready');
      }).catch(() => { if (!controller.signal.aborted) setLoadState('error'); });
    return () => controller.abort();
  }, []);

  const filtered = useMemo(() => entries.filter(entry => [
    entry.user, entry.action, clinicName(entry), targetName(entry), entry.description, entry.reason,
  ].some(value => value?.toLowerCase().includes(search.trim().toLowerCase()))), [entries, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * pageSize;
  const visibleEntries = filtered.slice(pageStart, pageStart + pageSize);

  const exportLogs = async () => {
    setExportError('');

    try {
      const { default: ExcelJS } = await import('exceljs');
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'VetIntel Super Admin';
      workbook.created = new Date();

      const worksheet = workbook.addWorksheet('Audit Trail', {
        properties: { tabColor: { argb: 'FF16837D' } },
        views: [{ state: 'frozen', ySplit: 1 }],
      });
      worksheet.columns = [
        { header: 'Date & Time', key: 'date', width: 24 },
        { header: 'Actor', key: 'admin', width: 22 },
        { header: 'Action', key: 'action', width: 30 },
        { header: 'Clinic', key: 'clinic', width: 34 },
        { header: 'Target', key: 'target', width: 28 },
        { header: 'Description', key: 'description', width: 64 },
        { header: 'Reason', key: 'reason', width: 64 },
      ];
      worksheet.addRows(entries.map(entry => ({
        date: auditDate.format(new Date(entry.timestamp)),
        admin: entry.user,
        action: entry.action,
        clinic: clinicName(entry),
        target: targetName(entry),
        description: entry.description,
        reason: entry.reason || '',
      })));
      worksheet.autoFilter = { from: 'A1', to: `G${worksheet.rowCount}` };

      worksheet.eachRow((row, rowNumber) => {
        row.height = rowNumber === 1 ? 28 : 24;
        row.eachCell(cell => {
          cell.alignment = { vertical: 'middle', wrapText: true };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFC6E5E1' } },
            right: { style: 'thin', color: { argb: 'FFC6E5E1' } },
            bottom: { style: 'thin', color: { argb: 'FFC6E5E1' } },
            left: { style: 'thin', color: { argb: 'FFC6E5E1' } },
          };

          if (rowNumber === 1) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16837D' } };
            cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
          } else {
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: rowNumber % 2 === 0 ? 'FFF1FAF8' : 'FFFFFFFF' },
            };
            cell.font = { name: 'Aptos', size: 11, color: { argb: 'FF173F40' } };
          }
        });
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'audit-trail.xlsx';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      console.error('Failed to export audit trail:', error);
      setExportError('Unable to export the audit trail. Please try again.');
    }
  };

  return (
    <div className="min-h-full bg-[#f7fbfa] p-5 text-[#173f40]">
      <section className="overflow-hidden rounded-xl border border-[#c6e5e1] bg-white p-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] max-w-[600px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#16837d]" />
            <input value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder="Search actions..." className="w-full rounded-full border border-[#c6e5e1] bg-white py-2.5 pl-10 pr-3 text-sm text-[#173f40] outline-none transition focus:border-[#16837d] focus:ring-0" />
          </div>
          <button disabled={!entries.length} onClick={exportLogs} className="rounded-full bg-[#16837d] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#105f5a] disabled:opacity-50"><Download className="mr-1 inline h-4 w-4" />Export</button>
        </div>
        {exportError && <p className="mb-3 text-xs text-[#b42318]" role="alert">{exportError}</p>}
        <div className="overflow-x-auto rounded-xl border border-[#c6e5e1]">
          <table className="w-full min-w-[1000px] text-left">
            <thead className="bg-gradient-to-r from-[#105f5a] to-[#16837d] text-white">
              <tr>{['Date & Time', 'Actor', 'Action', 'Clinic', 'Target', 'Description'].map(heading => <th className="px-4 py-3 text-sm font-semibold" key={heading}>{heading}</th>)}</tr>
            </thead>
            <tbody>
              {visibleEntries.map(entry => (
                <tr className="h-[50px] border-t border-[#e1efed] transition-colors hover:bg-[#f1faf8]" key={entry.id}>
                  <td className="whitespace-nowrap px-4 py-3 text-sm text-[#527b79]">{auditDate.format(new Date(entry.timestamp))}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm font-semibold text-[#173f40]">{entry.user}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm"><span className="rounded-full bg-[#e5f4f1] px-2 py-1 text-[#105f5a]">{entry.action}</span></td>
                  <td className="px-4 py-3 text-sm text-[#527b79]">{clinicName(entry)}</td>
                  <td className="px-4 py-3 text-sm text-[#527b79]">{targetName(entry)}</td>
                  <td className="px-4 py-3 text-sm text-[#527b79]">{entry.description}{entry.reason && <p className="mt-1 whitespace-pre-wrap break-words"><strong>Reason</strong> {entry.reason}</p>}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#829e9b]"><span role={loadState === 'error' ? 'alert' : 'status'}>{loadState === 'loading' ? 'Loading audit entries…' : loadState === 'error' ? 'Could not load the Audit Trail.' : search.trim() ? 'No audit entries match your search.' : 'No Super Admin activity has been recorded yet.'}</span></td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > 0 && (
          <nav aria-label="Audit trail pagination" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-[#315f5e]">
            <p aria-live="polite">Showing {pageStart + 1}–{pageStart + visibleEntries.length} of {filtered.length} entries</p>
            <div className="flex items-center gap-2">
              <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className="rounded-lg border border-[#c6e5e1] px-3 py-2 font-semibold hover:bg-[#f1faf8] disabled:opacity-40">Previous</button>
              <span>Page {currentPage} of {pageCount}</span>
              <button type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)} className="rounded-lg border border-[#c6e5e1] px-3 py-2 font-semibold hover:bg-[#f1faf8] disabled:opacity-40">Next</button>
            </div>
          </nav>
        )}
      </section>
    </div>
  );
}
