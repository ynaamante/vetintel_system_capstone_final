import Topbar from '../components/Topbar';
import { formatDateTimeText } from '../utils/dateFormatting';
import { canViewFeature } from '../utils/permissionUtils';
import useOwnerMonitoring from '../utils/useOwnerMonitoring';
import './settingsPage.css';

const recordTypes = [
  ['Patients', 'patients', 'latest_patient'],
  ['Appointments', 'appointments', null],
  ['Invoices', 'invoices', 'latest_invoice'],
  ['Payments', 'payments', 'latest_payment'],
  ['Vaccinations', 'vaccinations', null],
];

export function DataSyncPage({ user, embedded = false }) {
  const canView = canViewFeature(user.permissions, user.role, 'Data Sync Status');
  const { data, error, loading, refresh } = useOwnerMonitoring(user, canView, 'data-status');
  if (!canView) return <div className="data-sync-main"><Topbar user={user} title="Data Sync Status" subtitle="Monitor clinic data availability" /><div className="data-sync-page">You do not have permission to view this feature.</div></div>;

  const connected = !error && Boolean(data);
  const rows = recordTypes.map(([label, countKey, dateKey]) => ({
    label,
    count: data?.[countKey] ?? '—',
    date: dateKey && data?.[dateKey] ? formatDateTimeText(data[dateKey]) : '—',
  }));
  const totalRecords = ['patients', 'appointments', 'invoices', 'payments', 'vaccinations']
    .reduce((sum, key) => sum + (Number(data?.[key]) || 0), 0);

  return <div className={embedded ? 'data-sync-embedded' : 'data-sync-main'}>
    {!embedded && <Topbar user={user} title="Data Sync Status" subtitle="Monitor the shared clinic data used by doctors, receptionists, and owners" />}
    <div className="data-sync-page">
      {error && <p className="data-sync-alert" role="alert">{error}</p>}

      <section className={`data-sync-status${connected ? ' is-connected' : ''}`} aria-label="Shared clinic connection status">
        <div><strong>{loading && !data ? 'Checking shared clinic connection' : connected ? 'Connected to Shared Clinic' : 'Connection status unavailable'}</strong>
          <p>{connected ? 'Clinic records are available to authorized users and disease monitoring.' : 'Refresh the status to check whether clinic records are available.'}</p>
        </div>
        <div className="data-sync-status-action">
          <button className="data-sync-button" type="button" disabled={loading} onClick={refresh}>{loading ? 'Checking…' : 'Refresh Status'}</button>
          <small>Clinic-scoped access</small>
        </div>
      </section>

      <section className="data-sync-stats" aria-label="Clinic data status summary">
        <article className="data-sync-stat"><span>Last checked</span><strong className="data-sync-stat-date">{data?.checked_at ? formatDateTimeText(data.checked_at) : '—'}</strong></article>
        <article className="data-sync-stat"><span>Connection status</span><strong><i className={`data-sync-status-pill${connected ? ' connected' : ''}`}>{loading && !data ? 'Checking' : connected ? 'Connected' : 'Unavailable'}</i></strong></article>
        <article className="data-sync-stat"><span>Patient records</span><strong>{data?.patients ?? '—'}</strong></article>
        <article className="data-sync-stat"><span>Appointments</span><strong>{data?.appointments ?? '—'}</strong></article>
        <article className="data-sync-stat"><span>Total records</span><strong>{data ? totalRecords : '—'}</strong></article>
      </section>

      <section className="data-sync-card">
        <header className="data-sync-card-heading"><h3>Recorded Clinic Data</h3></header>
        <p className="data-sync-card-description">Current record totals and latest recorded dates available in the shared clinic database.</p>
        <div className="data-sync-table-wrap"><table className="data-sync-table"><thead><tr><th>Record Type</th><th>Records</th><th>Latest Recorded Entry</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.label}><td>{row.label}</td><td>{row.count}</td><td>{row.date}</td></tr>)}</tbody>
          <tfoot><tr><th>Total</th><th>{data ? totalRecords : '—'}</th><td>Clinic records</td></tr></tfoot>
        </table></div>
      </section>

      <p className="data-sync-note">This page checks access to clinic records. It does not run a separate transfer or synchronization service.</p>
    </div>
  </div>;
}
