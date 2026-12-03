import { usePageState } from '../utils/usePageState.js';
import { apiFetch as fetch } from '../utils/apiFetch.js';
import RolePermissionTree, { visibleActions, permissionValue } from '../components/RolePermissionTree';
import permissionCatalog from '../../../data/permissionCatalog.json';
import { permissionAvailable } from '../utils/permissionUtils';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Topbar from '../components/Topbar';
import StatusIndicator from '../components/StatusIndicator';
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
    <footer className="role-screen-footer"><p>{onSave?`Changes apply to all staff assigned to the ${roleName} role.`:'View the current permissions for this clinic role.'}</p><button type="button" disabled={saving} onClick={onClose}>{onSave?'Discard Changes':'Close'}</button>{onSave&&<button type="button" className="role-screen-save" disabled={saving||saveSuccess} onClick={savePermissions}>{saving?'Saving…':saveSuccess?'Permissions Saved':'Save Permissions'}</button>}</footer>
    </div>
  </section>;
}

function PermissionModal(props) { return <RolePermissionsView {...props} />; }
function RoleActionsDialog({ role, onClose, onView, onCustomize }) {
  const dialog = useRef(null);
  const roleName = role.displayName || staffRoleLabel(role.name);
  const initials = roleName.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current.showModal();
    return () => previous?.focus({ preventScroll: true });
  }, []);
  return createPortal(<dialog ref={dialog} className="role-actions-dialog" aria-labelledby="role-actions-title" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><h2 id="role-actions-title">Role Actions</h2><button type="button" aria-label="Close role actions" onClick={onClose}>{Icons.close}<span>Close</span></button></header>
    <p>Approved role · {roleName}</p>
    <div className="role-action-summary"><span className="role-action-avatar">{initials}</span><div><strong>{roleName}</strong><small>{permissionCount(role.permissions)} permissions enabled</small></div><span className="role-action-status"><i />Active</span></div>
    <div className="role-action-options">
      <button type="button" onClick={onView}><span className="role-action-icon">{Icons.users}</span><span className="role-action-copy"><strong>View Role Details</strong><small>Review role permissions and assigned staff count.</small></span>{Icons.chevronRight}</button>
      <button type="button" onClick={onCustomize}><span className="role-action-icon">{Icons.settings}</span><span className="role-action-copy"><strong>Customize Permissions</strong><small>Configure page access and actions for your clinic.</small></span>{Icons.chevronRight}</button>
    </div>
    <footer><button type="button" onClick={onClose}>Cancel</button></footer>
  </dialog>, document.body);
}

function RoleViewModal(props) { return <RolePermissionsView {...props} />; }

export default function RolesPermissionsPage({ user }) {
  const [roles, setRoles] = usePageState(user, "pages/RolesPermissionsPage.jsx:roles", []);
  const [staff, setStaff] = usePageState(user, "pages/RolesPermissionsPage.jsx:staff", []);
  const [selected, setSelected] = useState(null);
  const [viewed, setViewed] = useState(null);
  const [actionRole, setActionRole] = useState(null);
  const [notification, setNotification] = useState('');
  const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
  useEffect(() => {
    const headers = user.token ? { Authorization: `Bearer ${user.token}` } : {};
    Promise.all([
      fetch(`${apiUrl}/roles`, { headers }).then(response => response.ok ? response.json() : Promise.reject(new Error('Failed to load roles'))),
      fetch(`${apiUrl}/users`, { headers }).then(response => response.ok ? response.json() : Promise.reject(new Error('Failed to load staff'))),
    ]).then(([roleRows, staffRows]) => {
      setRoles(roleRows);
      setStaff(staffRows.filter(member => {
        const role = String(member.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
        return role !== 'owner' && role !== 'clinic_owner';
      }));
    }).catch(error => {
      console.error('Failed to load roles and staff', error);
      setNotification('Unable to load current roles and staff.');
    });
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
  const approvedRoleCount = visibleRoles.length;
  const activeRoleCount = visibleRoles.length;
  const staffByRole = staff.reduce((counts, member) => {
    const role = String(member.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    counts[role] = (counts[role] || 0) + 1;
    return counts;
  }, {});
  const save = async permissions => {
    const response=await fetch(`${apiUrl}/roles/${selected.id}/permissions`,{method:'PATCH',headers:{'Content-Type':'application/json',Authorization:`Bearer ${user.token}`},body:JSON.stringify({permissions})});
    const saved=await response.json();
    if(!response.ok)throw new Error(saved.error||'Unable to save role permissions.');
    setRoles(prev=>prev.map(role=>String(role.id)===String(saved.id)?{...role,...saved}:role));
    setSelected(saved);
    setNotification(`Permissions for ${selected.name} saved for your clinic.`);
    window.dispatchEvent(new Event('vetintel:permissions-updated'));
    try {
      const refreshed=await fetch(`${apiUrl}/roles`,{headers:{Authorization:`Bearer ${user.token}`},cache:'no-store'});
      if(!refreshed.ok)throw new Error('Unable to refresh roles');
      setRoles(await refreshed.json());
    } catch(error) {
      console.error('Could not refresh role permissions after saving',error);
    }
    return saved;
  };
  if (selected || viewed) {
    const activeRole = selected || viewed;
    return <><RolePermissionsView key={`${activeRole.id}:${selected ? 'edit' : 'view'}`} role={activeRole} user={user}
      staffCount={staffByRole[String(activeRole.name).trim().toLowerCase().replace(/[\s-]+/g, '_')] || 0}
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
        <div style={s.noticeBlue}><span style={{ ...s.noticeIcon, color: 'var(--ink)' }}>{Icons.settings}</span><div style={s.noticeContent}><strong>Permission Configuration</strong><span>Clinic Owners <b>can customize permissions</b> for approved roles according to their clinic's workflow. Configurations are clinic-specific.</span></div></div>
      </div>
      <div className="overview-stats-band" style={s.stats}>{[
        ['Approved Roles', approvedRoleCount, 'Provisioned for this clinic'],
        ['Active Roles', activeRoleCount, 'Available to staff'],
        ['Total Staff', staff.length, 'Across this clinic'],
      ].map(([label, value, note], index) => <article className="overview-stats-cell" style={index ? s.statDivider : undefined} key={label}>
        <div className="overview-stats-label">{label}</div>
        <strong className="overview-stats-value">{value}</strong>
        <small className="overview-stats-note">{note}</small>
      </article>)}</div>
      <section className="roles-table-card" style={s.card}><div style={s.cardHeader}><div style={s.cardHeading}><strong>Approved Role Types</strong><small>Role types provisioned for your clinic</small></div></div><div className="roles-table-wrap"><table className="roles-table" style={s.table}><colgroup><col style={{ width: '21%' }} /><col style={{ width: '25%' }} /><col style={{ width: '8%' }} /><col style={{ width: '10%' }} /><col style={{ width: '10%' }} /><col style={{ width: '12%' }} /><col style={{ width: '14%' }} /></colgroup><thead><tr>{['Role Name', 'Description', 'Staff', 'Permissions', 'Status', 'Provisioned', 'Details'].map(label => <th style={s.th} key={label}>{label}</th>)}</tr></thead><tbody>{visibleRoles.length ? visibleRoles.map(role => <tr key={role.id} className="approved-role-row" onClick={() => setActionRole(role)}><td style={s.td}><strong>{role.displayName}</strong></td><td style={s.td}>{role.description || 'Approved clinic role and permissions'}</td><td style={s.td}>{staffByRole[String(role.name).trim().toLowerCase().replace(/[\s-]+/g, '_')] || 0}</td><td style={s.td}><span style={s.count}>{permissionCount(role.permissions)}</span></td><td style={s.td}><StatusIndicator status="Active" /></td><td style={s.td}>—</td><td style={s.td}><button type="button" className="approved-role-chevron" aria-label={`Open actions for ${role.displayName}`} aria-haspopup="dialog" onClick={event => { event.stopPropagation(); setActionRole(role); }}>{Icons.chevronRight}</button></td></tr>) : <tr><td colSpan={7} className="roles-table-empty">No approved roles have been provisioned for this clinic yet.</td></tr>}</tbody></table></div></section>
    </div>
    {actionRole && <RoleActionsDialog role={actionRole} onClose={() => setActionRole(null)} onView={() => { setViewed(actionRole); setActionRole(null); }} onCustomize={() => { setSelected(actionRole); setActionRole(null); }} />}
    {viewed && <RoleViewModal role={viewed} staffCount={staffByRole[String(viewed.name).trim().toLowerCase().replace(/[\s-]+/g, '_')] || 0} onClose={() => setViewed(null)} />}
    {selected && <PermissionModal role={selected} onClose={() => setSelected(null)} onSave={save} />}
  </div>;
}

const s = {
  main: { flex: 1, minWidth: 0, overflowY: 'auto', background: 'var(--hover-row, #f8fafc)' },
  page: { padding: '30px 24px', width: '100%', maxWidth: 'none', margin: '0 auto' },
  noticeGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 18 },
  notice: { background: '#fff', border: '1px solid var(--border, #dbe4ee)', borderRadius: 12, padding: '14px 16px', display: 'flex', gap: 10, color: 'var(--text, #374151)', fontSize: '.7rem' },
  noticeBlue: { background: 'var(--primary-soft)', border: '1px solid var(--primary-soft, #b7e4d7)', borderRadius: 12, padding: '14px 16px', display: 'flex', gap: 10, color: 'var(--ink)', fontSize: '.7rem' },
  noticeIcon: { width: 16, height: 16, display: 'flex', flexShrink: 0 },
  noticeContent: { display: 'flex', flexDirection: 'column', gap: 4, lineHeight: 1.3 },
  stats: { display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 0, marginBottom: 18 },
  statDivider: { borderLeft: '1px solid var(--border, #c5d8cb)' },
  card: { background: '#fff', border: '1px solid var(--border, #e2e8f0)', borderRadius: 12, overflow: 'hidden', marginBottom: 18 },
  cardHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '17px 20px' },
  cardHeading: { display: 'flex', flexDirection: 'column', gap: 3, fontSize: '.8rem' },
  table: { width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: '.74rem' },
  th: { textAlign: 'left', color: 'var(--text-muted, #64748b)', background: 'var(--hover-row, #f8fafc)', padding: '10px 20px', borderTop: '1px solid var(--hover-row, #f1f5f9)', borderBottom: '1px solid var(--hover-row, #f1f5f9)', fontWeight: 600, fontSize: '.7rem' },
  td: { padding: '12px 20px', borderBottom: '1px solid var(--hover-row, #f1f5f9)', color: 'var(--text, #374151)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  count: { color: 'var(--ink)', background: 'var(--primary-soft)', border: '1px solid var(--primary-soft, #b7e4d7)', borderRadius: 7, padding: '2px 7px' },
  active: { color: 'var(--success)', background: '#dcfce7', borderRadius: 8, padding: '2px 7px', display: 'inline-flex', alignItems: 'center', gap: 3 },
  provisioned: { display: 'inline-block', marginLeft: 7, color: 'var(--text, #374151)', background: 'var(--hover-row, #f1f5f9)', borderRadius: 4, padding: '2px 5px', fontSize: '.58rem' },
  actions: { display: 'flex', alignItems: 'center' },
  darkSmall: { background: 'var(--primary, #0f0b22)', color: '#fff', borderRadius: 6, padding: '6px 9px', marginLeft: 5, fontSize: '.68rem', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 4 },
  view: { background: '#fff', border: '1px solid var(--border, #dbe4ee)', borderRadius: 6, padding: '6px 9px', fontSize: '.68rem' },
  notification: { position: 'fixed', top: 22, right: 24, zIndex: 200, display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: '#fff', border: '1px solid var(--border, #e2e8f0)', borderRadius: 8, color: 'var(--ink, #111827)', fontSize: '.76rem', boxShadow: '0 8px 24px rgba(15, 23, 42, .14)' },
  notificationIcon: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 17, height: 17, borderRadius: '50%', background: 'var(--ink, #111827)', color: '#fff', fontSize: '.65rem' },
};
