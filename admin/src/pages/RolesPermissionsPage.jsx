import { usePageState } from '../utils/usePageState.js';
import { apiFetch as fetch } from '../utils/apiFetch.js';
import RolePermissionTree, { visibleActions, permissionValue } from '../components/RolePermissionTree';
import permissionCatalog from '../../../data/permissionCatalog.json';
import { permissionAvailable } from '../utils/permissionUtils';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Topbar from '../components/Topbar';
import StatusIndicator from '../components/StatusIndicator';
import StaffAccountControls from '../components/StaffAccountControls';
import { Icons } from '../icons';
import './summaryStats.css';
import './rolesPermissions.css';

const PERMISSION_GROUPS = permissionCatalog.groups;
const staffRoleLabel = role => String(role || '').trim().split(/[\s_-]+/).map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ');
const roleGuidance = {
  Doctor: 'Clinical Records contains your scheduling and patient pages. Enable Operations only for doctors who cover reception.',
  'Assistant Doctor': 'Clinical Records contains scheduling, patient pages, and clinical support actions. Confirming diagnoses, prescribing, and verifying lab results require Doctor access.',
  Receptionist: 'Operations contains registration, appointments, queue, and billing. Disease Intelligence is read-only.',
};

const emptyPermissions = () => Object.fromEntries(
  PERMISSION_GROUPS.map(([group, items]) => [group, Object.fromEntries(items.map(item => [item, false]))])
);

const permissionCount = permissions => Object.values(permissions || {}).reduce(
  (total, group) => total + Object.values(group || {}).filter(Boolean).length, 0
);

function RolePermissionsView({ role, user, onClose, onSave, staffCount }) {
  const [permissions, setPermissions] = useState(() => {
    const next = emptyPermissions();
    for (const [group, items] of PERMISSION_GROUPS) {
      for (const item of items) next[group][item] = permissionAvailable(role.name, item) && role.permissions?.[group]?.[item] === true;
    }
    return next;
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const roleName = role.displayName || staffRoleLabel(role.name);
  const actions = visibleActions(role.name);
  const enabled = actions.filter(item => permissionValue(permissions, item)).length;
  const savePermissions = async () => {
    setSaving(true);
    try { await onSave(permissions); setSaveSuccess(true); setSaveError(''); }
    catch (error) { setSaveError(error.message || 'Unable to save permissions.'); }
    finally { setSaving(false); }
  };
  return <section className="role-permissions-screen" aria-labelledby="role-permissions-title">
    <Topbar user={user} className="role-screen-topbar" headerContent={<><button className="records-back" type="button" aria-label="Back to roles" disabled={saving} onClick={onClose}>← Back</button><div><h2 id="role-permissions-title">{onSave?'Role Permissions':'Role Details'}</h2><p>{onSave?'Manage':'View'} access for {roleName}</p></div></>} />
    <div className="role-screen-content">
    <div className="role-screen-summary"><span className="role-screen-avatar">{roleName.split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase()}</span><div className="role-screen-description"><h3>{roleName}</h3><p>{role.description || roleGuidance[staffRoleLabel(role.name)] || 'Approved clinic role and permissions.'}</p>{staffCount!=null&&<small>{staffCount} staff assigned</small>}</div><div><small>Total Permissions</small><strong>{actions.length}</strong></div><div><small>Enabled</small><strong className="role-enabled-total">{enabled}</strong></div><div><small>Disabled</small><strong>{actions.length-enabled}</strong></div></div>
    <div className="role-screen-body"><RolePermissionTree workspace role={role.name} permissions={permissions} onChange={onSave&&!saving?value=>{setPermissions(value);setSaveSuccess(false);setSaveError('');}:undefined} /></div>
    {saveError&&<p className="role-screen-save-message is-error" role="alert">{saveError}</p>}
    {saveSuccess&&<p className="role-screen-save-message is-success" role="status" aria-live="polite">Permissions for {roleName} have been saved for your clinic.</p>}
    <footer className="role-screen-footer"><p>{onSave ? 'Changes apply to this staff account.' : 'View the current permissions for this clinic role.'}</p><button type="button" disabled={saving} onClick={onClose}>{onSave?'Discard Changes':'Close'}</button>{onSave&&<button type="button" className="role-screen-save" disabled={saving||saveSuccess} onClick={savePermissions}>{saving?'Saving…':saveSuccess?'Permissions Saved':'Save Permissions'}</button>}</footer>
    </div>
  </section>;
}

const roleKey = value => String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');

function StaffActionsDialog({ row, canCustomize, loading, error, onClose, onView, onCustomize }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  const initials = row.member.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  return createPortal(<dialog ref={dialog} className="role-actions-dialog" aria-labelledby="staff-actions-title"
    onCancel={event => { event.preventDefault(); if (!loading) onClose(); }}>
    <header><h2 id="staff-actions-title">Staff Actions</h2></header>
    <p>Manage permissions for this staff account.</p>
    <div className="role-action-summary">
      <span className="role-action-avatar" aria-hidden="true">{initials}</span>
      <div><strong>{row.member.name}</strong><small>{row.title}</small></div>
      <span className="role-action-status">{row.role ? 'Active' : 'Access not set'}</span>
    </div>
    <div className="role-action-options">
      <button type="button" disabled={loading} onClick={onView}>
        <span className="role-action-icon">{Icons.users}</span>
        <span className="role-action-copy"><strong>View Permissions</strong><small>See what this staff member can access.</small></span>
        {Icons.chevronRight}
      </button>
      {canCustomize && <button type="button" disabled={loading} onClick={onCustomize}>
        <span className="role-action-icon">{Icons.settings}</span>
        <span className="role-action-copy"><strong>Customize Permissions</strong><small>Choose what this staff member can see and do.</small></span>
        {Icons.chevronRight}
      </button>}
    </div>
    {loading && <p role="status">Loading permissions…</p>}
    {error && <p className="role-screen-save-message is-error" role="alert">{error}</p>}
    <footer><button type="button" disabled={loading} onClick={onClose}>Close</button></footer>
  </dialog>, document.body);
}

export default function RolesPermissionsPage({ user }) {
  const [roles, setRoles] = usePageState(user, "pages/RolesPermissionsPage.jsx:roles", []);
  const [staff, setStaff] = usePageState(user, "pages/RolesPermissionsPage.jsx:staff", []);
  const [selected, setSelected] = useState(null);
  const [viewed, setViewed] = useState(null);
  const [notification, setNotification] = useState('');
  const [opening, setOpening] = useState(null);
  const [actionRow, setActionRow] = useState(null);
  const [actionError, setActionError] = useState('');
  const isOwner = ['owner', 'clinic_owner'].includes(String(user.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
  useEffect(() => {
    const headers = user.token ? { Authorization: `Bearer ${user.token}` } : {};
    const controller = new AbortController();
    Promise.all([
      fetch(`${apiUrl}/roles`, { headers, signal: controller.signal }).then(response => response.ok ? response.json() : Promise.reject(new Error('Failed to load roles'))),
      fetch(`${apiUrl}/users`, { headers, signal: controller.signal }).then(response => response.ok ? response.json() : Promise.reject(new Error('Failed to load staff'))),
    ]).then(([roleRows, staffRows]) => {
      if (controller.signal.aborted) return;
      setRoles(roleRows);
      setStaff(staffRows.filter(member => {
        const role = String(member.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
        return role !== 'owner' && role !== 'clinic_owner';
      }));
    }).catch(error => {
      if (controller.signal.aborted) return;
      console.error('Failed to load roles and staff', error);
      setNotification('Unable to load current roles and staff.');
    });
    return () => controller.abort();
  }, [apiUrl, user.token]);
  useEffect(() => {
    if (!notification) return undefined;
    const timer = window.setTimeout(() => setNotification(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notification]);
  const visibleRoles = roles
    .filter(role => ['doctor','assistant_doctor','veterinarian','receptionist'].includes(String(role.name).trim().toLowerCase().replace(/[\s-]+/g,'_')))
    .map(role => ({
      ...role,
      displayName: staffRoleLabel(role.name),
    }));
  const staffByRole = staff.reduce((counts, member) => {
    const role = String(member.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    counts[role] = (counts[role] || 0) + 1;
    return counts;
  }, {});
  const staffRows = staff.flatMap(member => {
    const role = visibleRoles.find(candidate => roleKey(candidate.name) === roleKey(member.role));
    if (!role && (!isOwner || member.role)) return [];
    return [{ title: member.position?.trim() || role?.displayName || 'Staff Account', role, member }];
  });

  async function openStaffPermissions({ member, title, role }, edit) {
    if (opening != null) return;
    if (!isOwner && role) {
      setActionRow(null);
      setViewed({ ...role, displayName: title });
      return;
    }
    setActionError('');
    setOpening(member.id);
    try {
      const response = await fetch(apiUrl + '/users/' + member.id + '/permissions', {
        headers: { Authorization: 'Bearer ' + user.token }, cache: 'no-store',
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => ({}));
        throw new Error(failure.error || 'Could not load staff permissions. Check that the backend is running the latest version.');
      }
      const account = await response.json();
      const detail = { id: account.id, name: account.role, displayName: title, description: account.name,
        permissions: account.permissions, account: true };
      setActionRow(null);
      if (edit) setSelected(detail);
      else setViewed(detail);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setOpening(null);
    }
  }

  async function save(permissions) {
    const response = await fetch(apiUrl + '/users/' + selected.id + '/permissions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + user.token },
      body: JSON.stringify({ permissions }),
    });
    const account = await response.json();
    if (!response.ok) throw new Error(account.error || 'Unable to save staff permissions.');
    setStaff(previous => previous.map(member => member.id === account.id
      ? { ...member, role: account.role, has_custom_permissions: true } : member));
    setSelected(previous => ({ ...previous, permissions: account.permissions }));
    setNotification('Permissions saved for ' + account.name + '.');
    return account;
  }
  if (selected || viewed) {
    const activeRole = selected || viewed;
    return <><RolePermissionsView key={`${activeRole.id}:${selected ? 'edit' : 'view'}`} role={activeRole} user={user}
      staffCount={activeRole.account ? 1 : staffByRole[roleKey(activeRole.name)] || 0}
      onClose={() => { setSelected(null); setViewed(null); }} onSave={selected ? save : undefined} />
      {notification&&<div className="role-save-toast" role="status" aria-live="polite"><span aria-hidden="true">✓</span>{notification}</div>}
    </>;
  }
  return <div style={s.main}>
    <Topbar user={user} title="Roles & Permissions" subtitle="Manage approved role types and configure permissions for your clinic" />
    {notification && <div style={s.notification}><span style={s.notificationIcon}>✓</span><strong>{notification}</strong></div>}
    <div style={s.page}>
      <div style={s.noticeGrid}>
        <div style={s.notice}><span style={s.noticeIcon}>{Icons.lock}</span><div style={s.noticeContent}><strong>Role Availability</strong><span>Role types are approved and provisioned by <b>VetIntel Super Admin</b>. Your clinic can only use roles that have been granted by the platform administrator.</span></div></div>
        <div style={{ ...s.notice, background: 'var(--primary-soft)' }}><span style={s.noticeIcon}>{Icons.settings}</span><div style={s.noticeContent}><strong>Permission Configuration</strong><span>Clinic Owners <b>can customize permissions</b> for approved roles according to their clinic's workflow. Configurations are clinic-specific.</span></div></div>
      </div>
      <div className="overview-stats-band" style={s.stats}>{[
        ['Approved Roles', visibleRoles.length, 'Provisioned for this clinic'],
        ['Active Roles', new Set(staffRows.flatMap(row => row.role ? [row.role.id] : [])).size, 'Assigned to staff'],
        ['Total Staff', staff.length, 'Across this clinic'],
      ].map(([label, value, note], index) => <article className="overview-stats-cell" style={index ? s.statDivider : undefined} key={label}>
        <div className="overview-stats-label">{label}</div>
        <strong className="overview-stats-value">{value}</strong>
        <small className="overview-stats-note">{note}</small>
      </article>)}</div>
      <section className="roles-table-card" style={s.card}>
        <div style={s.cardHeader}>
          <div style={s.cardHeading}><strong>Approved Role Types</strong><small>Role types provisioned for your clinic</small></div>
          {isOwner &&
            <StaffAccountControls user={user} onCreated={account => {
              setStaff(previous => [account, ...previous.filter(member => member.id !== account.id)]);
              setNotification(account.role ? `Staff account created for ${account.name}.`
                : `Staff account created for ${account.name}. Open Details to configure permissions.`);
            }} />}
        </div>
        <div className="roles-table-wrap"><table className="roles-table" style={s.table}>
          <colgroup>{['21%', '25%', '8%', '10%', '10%', '12%', '14%'].map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
          <thead><tr>{['Role Name', 'Staff Member', 'Staff', 'Permissions', 'Status', 'Provisioned', 'Details'].map(label => <th style={s.th} key={label}>{label}</th>)}</tr></thead>
          <tbody>{staffRows.length ? staffRows.map(({ title, role, member }) => {
            const openDetails = () => {
              setActionError('');
              setActionRow({ member, title, role });
            };
            return <tr key={member.id} className="approved-role-row" onClick={openDetails}>
              <td style={s.td}><strong>{title}</strong></td>
              <td style={s.td} title={member.name}>{member.name}</td>
              <td style={s.td}>1</td>
              <td style={s.td}><span style={s.count}>{member.has_custom_permissions ? 'Custom' : role ? permissionCount(role.permissions) : 0}</span></td>
              <td style={s.td}>{role ? <StatusIndicator status="Active" /> : 'Access not set'}</td>
              <td style={s.td}>—</td>
              <td style={s.td}><button type="button" className="approved-role-chevron" aria-label={`Open details for ${title}`}
                aria-haspopup="dialog" disabled={opening != null} onClick={event => { event.stopPropagation(); openDetails(); }}>{Icons.chevronRight}</button></td>
            </tr>;
          }) : <tr><td colSpan={7} className="roles-table-empty">No staff accounts have been added yet.</td></tr>}</tbody>
        </table></div>
      </section>
    </div>
    {actionRow && <StaffActionsDialog row={actionRow} canCustomize={isOwner} loading={opening != null} error={actionError}
      onClose={() => setActionRow(null)} onView={() => void openStaffPermissions(actionRow, false)}
      onCustomize={() => void openStaffPermissions(actionRow, true)} />}
  </div>;
}

const s = {
  main: { flex: 1, minWidth: 0, overflowY: 'auto', background: 'var(--hover-row, #f8fafc)' },
  page: { padding: '30px 24px', width: '100%', maxWidth: 'none', margin: '0 auto' },
  noticeGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 18 },
  notice: { background: '#fff', border: '1px solid var(--border, #dbe4ee)', borderRadius: 12, padding: '14px 16px', display: 'flex', gap: 10, color: 'var(--text, #374151)', fontSize: '.7rem' },
  noticeIcon: { width: 16, height: 16, display: 'flex', flexShrink: 0 },
  noticeContent: { display: 'flex', flexDirection: 'column', gap: 4, lineHeight: 1.3 },
  stats: { display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 0, marginBottom: 18 },
  statDivider: { borderLeft: '1px solid var(--border, #c5d8cb)' },
  card: { background: '#fff', border: '1px solid var(--border, #e2e8f0)', borderRadius: 12, overflow: 'hidden', marginBottom: 18 },
  cardHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '17px 20px' },
  cardHeading: { display: 'flex', flexDirection: 'column', gap: 3, fontSize: '.8rem' },
  table: { width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: '.74rem' },
  th: { textAlign: 'left', color: 'var(--text-muted, #64748b)', background: 'var(--hover-row, #f8fafc)', padding: '10px 20px', borderTop: '1px solid var(--hover-row, #f1f5f9)', borderBottom: '1px solid var(--hover-row, #f1f5f9)', fontWeight: 600, fontSize: '.7rem' },
  td: { padding: '12px 20px', borderBottom: '1px solid var(--hover-row, #f1f5f9)', color: 'var(--text, #374151)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  count: { color: 'var(--ink)', background: 'var(--primary-soft)', border: '1px solid var(--primary-soft, #b7e4d7)', borderRadius: 7, padding: '2px 7px' },
  notification: { position: 'fixed', top: 22, right: 24, zIndex: 200, display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: '#fff', border: '1px solid var(--border, #e2e8f0)', borderRadius: 8, color: 'var(--ink, #111827)', fontSize: '.76rem', boxShadow: '0 8px 24px rgba(15, 23, 42, .14)' },
  notificationIcon: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 17, height: 17, borderRadius: '50%', background: 'var(--ink, #111827)', color: '#fff', fontSize: '.65rem' },
};
