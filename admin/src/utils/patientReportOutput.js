import { jsPDF } from 'jspdf';
import { reportDate as displayDate } from './patientReportData';
const rowMeta = row => [displayDate(row.date), row.subtitle, row.status].filter(Boolean).join(' · ');

export function createPatientReportPdf(report) {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const margin = 16;
  const textWidth = width - margin * 2;
  let y = 18;

  function write(text, { size = 10, bold = false, color = [30, 47, 44], after = 0 } = {}) {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    pdf.setTextColor(...color);
    const lineHeight = size * 0.43;
    const lines = pdf.splitTextToSize(String(text), textWidth);
    for (const line of lines) {
      if (y + lineHeight > height - 15) {
        pdf.addPage();
        y = 18;
      }
      pdf.text(line, margin, y);
      y += lineHeight;
    }
    y += after;
  }

  pdf.setProperties({ title: report.patientName + ' - Patient Report' });
  write(report.patientName + ' - Patient Report', { size: 20, bold: true, color: [13, 73, 65], after: 2 });
  write(report.type + '  |  ' + report.range + '  |  Generated ' + displayDate(report.generatedAt), { size: 9, color: [72, 94, 90], after: 6 });
  for (const section of report.sections) {
    if (y > height - 39) {
      pdf.addPage();
      y = 18;
    }
    write(section.title, { size: 13, bold: true, color: [13, 100, 80], after: 2 });
    for (const [label, value] of (section.fields || [])) write(label + ': ' + value, { after: 0.7 });
    for (const row of (section.rows || [])) {
      if (y > height - 31) {
        pdf.addPage();
        y = 18;
      }
      write(row.title, { size: 10.5, bold: true });
      if (rowMeta(row)) write(rowMeta(row), { size: 9, color: [72, 94, 90], after: 1 });
      for (const [label, value] of row.details) write(label + ': ' + value);
      y += 3;
    }
    if (!section.fields?.length && !section.rows?.length) write('No records included.', { size: 9 });
    y += 5;
  }

  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    pdf.setPage(page);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(72, 94, 90);
    pdf.setDrawColor(217, 229, 226);
    pdf.line(margin, height - 13, width - margin, height - 13);
    pdf.text('Patient ID: ' + report.patientId, margin, height - 8);
    pdf.text(page + ' / ' + pageCount, width - margin, height - 8, { align: 'right' });
  }
  return pdf;
}

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

export function printPatientReport(report) {
  const printWindow = window.open('', '_blank');
  if (!printWindow) throw new Error('Allow pop-ups for this site, then try printing again.');
  printWindow.opener = null;
  const fieldList = fields => fields?.length ? '<dl>' + fields.map(([label, value]) => (
    '<div><dt>' + escape(label) + '</dt><dd>' + escape(value) + '</dd></div>'
  )).join('') + '</dl>' : '';
  const sections = report.sections.map(section => {
    const rows = section.rows?.map(row => (
      '<article><h3>' + escape(row.title) + '</h3><p>' + escape(rowMeta(row)) + '</p>' + fieldList(row.details) + '</article>'
    )).join('');
    return '<section><h2>' + escape(section.title) + '</h2>' + (fieldList(section.fields) || rows || '<p>No records included.</p>') + '</section>';
  });
  printWindow.document.write('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + escape(report.patientName) + ' - Patient Report</title>' +
    '<style>body{font:14px/1.5 Arial,sans-serif;color:#21332f;margin:24px auto;max-width:800px;padding:0 16px}' +
    'h1,h2,h3{margin:0;color:#0d4941;overflow-wrap:anywhere;break-after:avoid}h1{font-size:25px}h2{font-size:18px;border-bottom:1px solid #ccdeda;padding-bottom:5px}h3{font-size:14px}' +
    'p{margin:4px 0;color:#495e58}section{margin:20px 0}article{margin:9px 0;padding:7px 0;border-bottom:1px solid #e1e9e7}dl{margin:4px 0}' +
    'dl>div{display:grid;grid-template-columns:minmax(100px,24%) minmax(0,1fr);gap:8px;padding:2px 0}dt{font-weight:bold}dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}' +
    '@page{size:A4;margin:15mm}@media print{body{margin:0;padding:0;max-width:none}h2,h3{break-after:avoid}}</style>' +
    '<body><h1>' + escape(report.patientName) + ' - Patient Report</h1><p>' +
    escape([report.type, report.range, 'Generated ' + displayDate(report.generatedAt)].join(' · ')) + '</p>' +
    sections.join('') + '</body></html>');
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}

