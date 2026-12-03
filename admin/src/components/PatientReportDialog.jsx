import { useEffect, useRef, useState } from 'react';
import { Icons } from '../icons';
import { inReportRange, loadPatientReport, reportDate, reportRanges, reportSections } from '../utils/patientReportData';
import { createPatientReportPdf, printPatientReport } from '../utils/patientReportOutput';
import { notifySuccess } from '../utils/notifications';
import './patientReportDialog.css';

const reportTypes = [
  { key: 'complete', title: 'Complete Medical Report', description: 'Include all records you are authorized to export.' },
  { key: 'custom', title: 'Custom Report', description: 'Choose record categories and individual entries.' },
];
const recordOrder = ['diagnoses', 'labs', 'visits', 'vaccinations', 'medications', 'plans', 'history', 'documents', 'admissions'];
const highlightedStatus = /^(confirmed|completed|finalized|verified|available)$/i;

function RecordMetadata({ row }) {
  return <>{[reportDate(row.date), row.subtitle].filter(Boolean).join(' · ')}</>;
}

function FieldList({ fields }) {
  if (!fields?.length) return null;
  return <dl className="patient-report-preview-fields">
    {fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

function ReportPreview({ report, headingRef }) {
  return <article className="patient-report-preview">
    <header>
      <h3 ref={headingRef} tabIndex={-1}>{report.patientName} · Patient Report</h3>
      <p>{report.type} · {report.range} · Generated {reportDate(report.generatedAt)}</p>
    </header>
    {report.sections.map(section => <section key={section.title}>
      <h4>{section.title}</h4>
      <FieldList fields={section.fields} />
      {section.rows?.map(row => <article key={row.id} className="patient-report-preview-record">
        <strong>{row.title}</strong>
        <p>{[reportDate(row.date), row.subtitle, row.status].filter(Boolean).join(' · ')}</p>
        <FieldList fields={row.details} />
      </article>)}
      {!section.fields?.length && !section.rows?.length && <p>No records included.</p>}
    </section>)}
  </article>;
}

export default function PatientReportDialog({ record, user, onClose }) {
  const dialogRef = useRef(null);
  const previewHeadingRef = useRef(null);
  const previewButtonRef = useRef(null);
  const selectAllRef = useRef(null);
  const [mode, setMode] = useState('custom');
  const [uncheckedSections, setUncheckedSections] = useState(['documents', 'admissions']);
  const [uncheckedRows, setUncheckedRows] = useState({});
  const [activeRecords, setActiveRecords] = useState('diagnoses');
  const [range, setRange] = useState('all');
  const [format, setFormat] = useState('PDF');
  const [includeNotes, setIncludeNotes] = useState(false);
  const [preview, setPreview] = useState(null);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [exportError, setExportError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    const viewport = window.visualViewport;
    const centerDialog = () => {
      if (!viewport) return;
      dialog.style.setProperty('--report-center-x', viewport.offsetLeft + viewport.width / 2 + 'px');
      dialog.style.setProperty('--report-center-y', viewport.offsetTop + viewport.height / 2 + 'px');
    };
    centerDialog();
    dialog.showModal();
    centerDialog();
    viewport?.addEventListener('resize', centerDialog);
    viewport?.addEventListener('scroll', centerDialog);
    return () => {
      viewport?.removeEventListener('resize', centerDialog);
      viewport?.removeEventListener('scroll', centerDialog);
      dialog.close();
    };
  }, []);

  useEffect(() => {
    const request = new AbortController();
    setData(null);
    setLoadError('');
    loadPatientReport(record, user, request.signal)
      .then(result => { if (!request.signal.aborted) setData(result); })
      .catch(error => { if (!request.signal.aborted) setLoadError(error.message || 'Unable to load the patient report.'); });
    return () => request.abort();
  }, [record, user, loadVersion]);

  const available = data?.available || [];
  const selected = available.filter(section => mode === 'complete' || !uncheckedSections.includes(section.key));
  const failedSections = selected.filter(section => data.errors[section.key]);
  const canGenerate = selected.length > 0 && !failedSections.length && !generating;
  const filteredRows = Object.fromEntries(Object.entries(data?.rows || {}).map(([key, rows]) => [
    key, rows.filter(row => inReportRange(row, range)),
  ]));
  const recordTabs = recordOrder.flatMap(key => selected.filter(section => section.key === key && filteredRows[key]?.length));
  const primaryTabs = recordTabs.slice(0, 4);
  const additionalTabs = recordTabs.slice(4);
  const visibleTab = recordTabs.find(section => section.key === activeRecords) || recordTabs[0];
  const visibleRows = filteredRows[visibleTab?.key] || [];
  const allSectionsSelected = Boolean(available.length && selected.length === available.length);

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selected.length > 0 && !allSectionsSelected;
  }, [selected.length, allSectionsSelected, mode]);

  useEffect(() => {
    if (preview) previewHeadingRef.current?.focus();
  }, [preview]);

  function toggleSection(key) {
    setUncheckedSections(previous => previous.includes(key) ? previous.filter(item => item !== key) : [...previous, key]);
  }

  function toggleRow(key, id) {
    setUncheckedRows(previous => {
      const unchecked = previous[key] || [];
      return { ...previous, [key]: unchecked.includes(id) ? unchecked.filter(item => item !== id) : [...unchecked, id] };
    });
  }

  function getReport() {
    const notesAllowed = data.canIncludeNotes && includeNotes;
    const sections = selected.map(section => section.key === 'profile'
      ? { title: section.title, fields: data.profileFields }
      : {
        title: section.title,
        rows: filteredRows[section.key]
          .filter(row => mode === 'complete' || !uncheckedRows[section.key]?.includes(row.id))
          .map(({ notes, ...row }) => ({ ...row, details: notesAllowed ? [...row.details, ...notes] : row.details })),
      });
    if (notesAllowed && data.patientNote && selected.some(section => ['profile', 'history'].includes(section.key))) {
      sections.push({ title: 'Internal Clinical Notes', fields: [['Patient notes', data.patientNote]] });
    }
    return {
      patientName: data.patientName,
      patientId: data.patientId,
      type: reportTypes.find(type => type.key === mode).title,
      range: reportRanges.find(([key]) => key === range)[1],
      generatedAt: new Date(),
      sections,
    };
  }

  function openPreview() {
    setExportError('');
    setPreview(getReport());
  }

  function closePreview() {
    setPreview(null);
    setExportError('');
    requestAnimationFrame(() => previewButtonRef.current?.focus());
  }

  function submit(event) {
    event.preventDefault();
    if (!canGenerate) return;
    setExportError('');
    setGenerating(true);
    const report = preview || getReport();
    try {
      if (format === 'Print') printPatientReport(report);
      else {
        const pdf = createPatientReportPdf(report);
        const name = report.patientName.replace(/[<>:"/\\|?*]+/g, '-').trim() || 'patient';
        pdf.save(name + '-patient-report.pdf');
        notifySuccess('Report generated', report.patientName + '’s patient report has been downloaded.');
      }
      onClose();
    } catch (error) {
      setExportError(error.message || 'Unable to generate the report.');
    } finally {
      setGenerating(false);
    }
  }

  const close = () => { if (!generating) onClose(); };
  const retry = () => setLoadVersion(version => version + 1);

  return <dialog ref={dialogRef} className="patient-report-dialog" aria-labelledby="patient-export-title"
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <form onSubmit={submit}>
      <header className="patient-report-header">
        <div>
          <h2 id="patient-export-title">{preview ? 'Preview Report' : 'Export Report'}</h2>
          <p>{preview ? 'Review the information included in this report.' : <>Choose the records to include in {record.name}’s report.</>}</p>
        </div>
        <button type="button" className="patient-report-close" aria-label="Close export report" autoFocus onClick={close} disabled={generating}>{Icons.close}</button>
      </header>

      <div className="patient-report-body">
        {preview ? <ReportPreview report={preview} headingRef={previewHeadingRef} /> : <>
          <section className="patient-report-section" aria-labelledby="patient-report-type">
            <h3 id="patient-report-type">Report Type</h3>
            <div className="patient-report-type-grid" role="radiogroup" aria-labelledby="patient-report-type">
              {reportTypes.map(type => <label key={type.key} className="patient-report-type-option">
                <input type="radio" name="report-type" checked={mode === type.key} onChange={() => setMode(type.key)} />
                <span><strong>{type.title}</strong><small>{type.description}</small></span>
              </label>)}
            </div>
          </section>

          {!data && !loadError && <p role="status" className="patient-report-message">Loading saved patient records…</p>}
          {loadError && <div role="alert" className="patient-report-error">{loadError} <button type="button" onClick={retry}>Retry</button></div>}

          {mode === 'custom' && <section className="patient-report-section" aria-labelledby="patient-report-sections">
            <div className="patient-report-section-header">
              <div><h3 id="patient-report-sections">Select Report Sections</h3><p>Choose the categories to include in the report.</p></div>
              <label className="patient-report-toggle">
                <input type="checkbox" ref={selectAllRef} checked={allSectionsSelected} disabled={!available.length}
                  onChange={() => setUncheckedSections(allSectionsSelected ? available.map(section => section.key) : [])} />
                Select all
              </label>
            </div>
            <div className="patient-report-section-grid">
              {reportSections.map(section => {
                const authorized = available.some(item => item.key === section.key);
                return <label key={section.key} className="patient-report-section-option">
                  <input type="checkbox" checked={authorized && !uncheckedSections.includes(section.key)} disabled={!authorized} onChange={() => toggleSection(section.key)} />
                  {section.title}
                </label>;
              })}
            </div>
          </section>}

          {mode === 'custom' && data && <section className="patient-report-section" aria-labelledby="patient-report-records">
            <h3 id="patient-report-records">Select Specific Records</h3>
            <p>Choose the exact records to include from the selected sections.</p>
            {visibleTab ? <>
              <div className="patient-report-record-tabs" role="group" aria-label="Record categories">
                {primaryTabs.map(section => <button key={section.key} type="button" aria-pressed={visibleTab.key === section.key} onClick={() => setActiveRecords(section.key)}>
                  {section.shortTitle || section.title} ({filteredRows[section.key].length})
                </button>)}
                {additionalTabs.length > 0 && <select aria-label="More record categories"
                  value={additionalTabs.some(section => section.key === visibleTab.key) ? visibleTab.key : ''}
                  onChange={event => setActiveRecords(event.target.value)}>
                  <option value="" disabled>More records</option>
                  {additionalTabs.map(section => <option key={section.key} value={section.key}>
                    {section.title} ({filteredRows[section.key].length})
                  </option>)}
                </select>}
              </div>
              <div className="patient-report-record-list" aria-label={visibleTab.title}>
                {visibleRows.map(row => <label className="patient-report-record-option" key={row.id}>
                  <input type="checkbox" checked={!uncheckedRows[visibleTab.key]?.includes(row.id)} onChange={() => toggleRow(visibleTab.key, row.id)} />
                  <span className="patient-report-record-name"><strong>{row.title}</strong><small><RecordMetadata row={row} /></small></span>
                  {row.status && <span className={'patient-report-status' + (highlightedStatus.test(row.status) ? ' is-highlighted' : '')}>{row.status}</span>}
                </label>)}
              </div>
            </> : <p className="patient-report-empty">No individual records match the selected sections and date range.</p>}
          </section>}

          <section className="patient-report-section" aria-labelledby="patient-report-options">
            <h3 id="patient-report-options">Report Options</h3>
            <div className="patient-report-options-grid">
              <label className="patient-report-option">
                Date Range
                <select value={range} onChange={event => setRange(event.target.value)}>
                  {reportRanges.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <div className="patient-report-option">
                <span id="patient-report-output-format">Output Format</span>
                <div className="patient-report-formats" role="group" aria-labelledby="patient-report-output-format">
                  {['PDF', 'Print'].map(item => <button key={item} type="button" aria-pressed={format === item} onClick={() => setFormat(item)}>{item}</button>)}
                </div>
              </div>
              <label className="patient-report-notes">
                <input type="checkbox" checked={includeNotes} disabled={!data?.canIncludeNotes} onChange={event => setIncludeNotes(event.target.checked)} />
                <span><strong>Include Internal Clinical Notes</strong><small>For clinic use only. May contain confidential information.</small></span>
              </label>
            </div>
          </section>
          {failedSections.length > 0 && <div className="patient-report-error" role="alert">
            {failedSections.map(section => <p key={section.key}><strong>{section.title}</strong> · {data.errors[section.key]}</p>)}
            <button type="button" onClick={retry}>Retry</button>
          </div>}
        </>}
        {exportError && <p className="patient-report-error" role="alert">{exportError}</p>}
      </div>

      <footer className="patient-report-footer">
        {preview ? <button type="button" onClick={closePreview} disabled={generating}>Back to Options</button> : <>
          <button type="button" onClick={close}>Cancel</button>
          <button type="button" className="patient-report-preview-button" ref={previewButtonRef} onClick={openPreview} disabled={!canGenerate}>Preview Report</button>
        </>}
        <button type="submit" disabled={!canGenerate}>{generating ? 'Generating…' : format === 'Print' ? 'Print Report' : 'Generate PDF'}</button>
      </footer>
    </form>
  </dialog>;
}

