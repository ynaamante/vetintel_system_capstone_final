import { apiFetch as fetch } from '../utils/apiFetch.js';
import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { formatDateText, formatDateTimeText } from '../utils/dateFormatting';

function AuditRecordSummary({ entries, createdBy, createdAt, updatedBy, subject, subjectLabel }) {
  const creation = entries.findLast(row => /^(create|created|register|registered|schedule|scheduled|insert)(?:\b|_)/i.test(row.action || ''));
  const values = [
    ['Created By', creation?.user || createdBy],
    ['Date Created', formatDateText(createdAt || creation?.timestamp, 'en-US', '')],
    ['Last Updated By', entries[0]?.user || updatedBy],
    [subjectLabel, subject],
  ];
  return <dl className="audit-record-summary">{values.map(([label, value]) => <div key={label}>
    <dt>{label}</dt><dd>{value || 'Not recorded'}</dd>
  </div>)}</dl>;
}

function AuditTimelineEntry({ date, dateTime, title, detail, actor, actorRole }) {
  return <li className="audit-timeline-entry">
    <time dateTime={dateTime || undefined}>{date}</time>
    <span className="audit-timeline-marker" aria-hidden="true" />
    <article className="audit-event-card">
      <header>
        <div><strong>{title}</strong>{detail && <p>{detail}</p>}</div>
        {actor && <span className="audit-event-actor"><span><b>{actor}</b>{actorRole && <small>{actorRole}</small>}</span></span>}
      </header>
    </article>
  </li>;
}

export default function ClinicRecordAuditEntries({ user, table, recordId, createdAt, createdBy, updatedBy, subject, showSummary = true, children }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!/^[1-9]\d*$/.test(String(recordId))) {
      setRows([]);
      setError('Audit history is available after this record is saved.');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setRows([]);
    setError('');
    const api = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
    fetch(`${api}/clinic-records/record-audit/${encodeURIComponent(table)}/${encodeURIComponent(recordId)}`, {
      headers: { Authorization: `Bearer ${user.token}` },
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async response => {
        const body = await response.json().catch(() => null);
        if (!response.ok) throw new Error(body?.error || 'Unable to load record history.');
        if (!Array.isArray(body)) throw new Error('The audit endpoint returned an invalid response.');
        if (!controller.signal.aborted) setRows(body);
      })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [user.token, user.clinic_id, table, recordId]);
  return <>
    {showSummary && <AuditRecordSummary entries={rows} createdAt={createdAt} createdBy={createdBy} updatedBy={updatedBy}
      subject={subject} subjectLabel={table === 'clients' ? 'Owner Profile' : 'Linked Patient'} />}
    {children}
    <section className="lab-audit-timeline">
      <h3>Activity Timeline</h3>
      {loading ? <p className="lab-audit-empty" role="status">Loading recorded history…</p>
        : error ? <p className="lab-clinical-history-error" role="alert">{error}</p>
        : rows.length ? <ol>{rows.map(row => <AuditTimelineEntry key={row.id} date={formatDateTimeText(row.timestamp, 'en-US', 'Date unavailable')}
          dateTime={row.timestamp} title={String(row.action || 'Activity').replace(/[_-]+/g, ' ').replace(/^./, letter => letter.toUpperCase())}
          detail={row.description} actor={row.user} actorRole={row.role?.replace(/[_-]+/g, ' ')} />)}</ol>
        : <p className="lab-audit-empty">No audit entries have been recorded.</p>}
    </section>
  </>;
}
ClinicRecordAuditEntries.propTypes = {
  user: PropTypes.object.isRequired,
  table: PropTypes.string.isRequired,
  recordId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  createdAt: PropTypes.string,
  createdBy: PropTypes.string,
  updatedBy: PropTypes.string,
  subject: PropTypes.string,
  showSummary: PropTypes.bool,
  children: PropTypes.node,
};
