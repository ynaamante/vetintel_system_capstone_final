import { useState } from 'react';
import Topbar from '../components/Topbar';
import { canViewFeature } from '../utils/permissionUtils';
import { DataSyncPage } from './DataSyncPage';
import ClinicProfilePanel from './ClinicProfilePanel';
import { Icons } from '../icons';
import './settingsPage.css';

const sections = [
  { id: 'profile', label: 'Clinic Profile' },
  { id: 'security', label: 'Account & Security' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'sync', label: 'Data Sync Status' },
  { id: 'system', label: 'System' },
];

export default function SettingsPage({ user, onUserChange }) {
  const canViewSync = canViewFeature(user.permissions, user.role, 'Data Sync Status');
  const [activeSection, setActiveSection] = useState('profile');
  const activeLabel = sections.find(section => section.id === activeSection)?.label || 'Data Sync Status';

  return <main className="settings-page" style={{ flex: 1, minWidth: 0, overflowY: 'auto', background: '#f1f6ef' }}>
    <Topbar user={user} title="Settings" subtitle="Manage your clinic and account" />
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">
        {sections.map(section => <button
          key={section.id}
          type="button"
          className={`settings-nav-item${activeSection === section.id ? ' is-active' : ''}`}
          aria-current={activeSection === section.id ? 'page' : undefined}
          onClick={() => setActiveSection(section.id)}
        >{section.label}</button>)}
      </nav>
      <section className="settings-panel" aria-label={activeLabel}>
        {activeSection === 'profile' ? <ClinicProfilePanel user={user} />
          : activeSection === 'security' ? <AccountSecurity user={user} onUserChange={onUserChange} />
          : activeSection === 'notifications' ? <NotificationSettings user={user} />
          : activeSection === 'sync' ? (canViewSync
          ? <>
            <header className="settings-panel-heading">
              <div><h2>Data Sync Status</h2><p>Monitor shared clinic data availability for disease monitoring and clinic operations.</p></div>
            </header>
            <DataSyncPage user={user} embedded />
          </>
          : <p className="settings-empty" role="status">You do not have permission to view Data Sync Status.</p>)
          : activeSection === 'system' ? <SystemInformation />
          : <div className="settings-placeholder"><h2>{activeLabel}</h2><p>This settings section is not available yet.</p></div>}
      </section>
    </div>
  </main>;
}

const notificationGroups = [
  { id: 'appointments', title: 'Appointment Updates', icon: 'calendar', items: [
    ['appointmentRequests', 'Appointment Requests', 'Get notified when a pet owner submits an appointment request.'],
    ['appointmentChanges', 'Appointment Changes', 'Receive updates for approved, rescheduled, or canceled appointments.'],
  ] },
  { id: 'clinic', title: 'Clinic & System Updates', icon: 'activity', items: [
    ['clinicMessages', 'Clinic Messages', 'Receive important messages from the system (e.g., new features, maintenance).'],
    ['dataSyncAlerts', 'Data Sync Alerts', 'Get notified if there are issues with data availability or database connection.'],
  ] },
  { id: 'disease', title: 'Disease Monitoring Alerts', icon: 'shield', items: [
    ['diseaseRiskAlerts', 'Disease Risk Alerts', 'Receive alerts about detected disease trends or increased cases in your area.'],
  ] },
];
const defaultNotificationPreferences = Object.fromEntries(notificationGroups.flatMap(group => group.items.map(([id]) => [id, true])));
const notificationStorageKey = user => `vetintel_notification_preferences:${user?.clinic_id || 'clinic'}:${user?.id || user?.email || 'owner'}`;

function NotificationSettings({ user }) {
  const [preferences, setPreferences] = useState(() => {
    try { return { ...defaultNotificationPreferences, ...JSON.parse(localStorage.getItem(notificationStorageKey(user)) || '{}') }; }
    catch { return defaultNotificationPreferences; }
  });
  const [notice, setNotice] = useState('');
  const updatePreference = (id, value) => setPreferences(current => ({ ...current, [id]: value }));
  const savePreferences = event => {
    event.preventDefault();
    try {
      localStorage.setItem(notificationStorageKey(user), JSON.stringify(preferences));
      setNotice('Notification preferences saved in this browser.');
    } catch { setNotice('Unable to save preferences in this browser.'); }
  };

  return <div className="notification-page">
    <header className="notification-heading"><div><h2>Notifications</h2><p>Choose which updates appear in your Vetintel notification bell.</p></div></header>
    {notice && <p className="security-notice" role="status">{notice}</p>}
    <form onSubmit={savePreferences}>
      <div className="notification-groups">{notificationGroups.map(group => <section className="notification-card" key={group.id}>
        <header className="notification-card-heading"><span aria-hidden="true">{Icons[group.icon]}</span><h3>{group.title}</h3></header>
        <div className="notification-options">{group.items.map(([id, title, description]) => <label className="notification-option" key={id}>
          <span><strong>{title}</strong><small>{description}</small></span>
          <span className="security-switch"><input type="checkbox" role="switch" checked={Boolean(preferences[id])} onChange={event => updatePreference(id, event.target.checked)} /><span className="security-switch-track" aria-hidden="true"><span className="security-switch-thumb" /></span></span>
        </label>)}</div>
      </section>)}</div>
      <button className="security-primary notification-save" type="submit">{Icons.check}<span>Save Preferences</span></button>
    </form>
  </div>;
}

function SystemInformation() {
  return <div className="system-info-page">
    <header className="system-info-heading"><h2>System Information</h2><p>View system details, version, and related information about VetIntel.</p></header>
    <section className="system-brand-banner"><strong>VetIntel</strong><p>A Multi-Clinic Veterinary Disease Surveillance and Pet Risk Monitoring System.</p></section>
    <div className="system-info-grid">
      <section className="system-info-card">
        <h3>Application Details</h3>
        <dl className="system-detail-list">
          <div><dt>System Name</dt><dd>VetIntel</dd></div>
          <div><dt>Version</dt><dd>v1.0.0</dd></div>
          <div><dt>Release Date</dt><dd>Dec 4, 2026</dd></div>
          <div><dt>System Type</dt><dd>Web Dashboard (Veterinary Clinic)</dd></div>
        </dl>
      </section>
      <section className="system-info-card">
        <h3>System Overview</h3>
        <h4>About the System</h4>
        <p>VetIntel is a multi-clinic veterinary disease surveillance and pet risk monitoring system that integrates clinical data from participating veterinary clinics and pet health reports from pet owners. It supports disease monitoring, trend analysis, and early risk alerts to promote pet health and One Health in Santa Maria, Bulacan.</p>
      </section>
      <section className="system-info-card">
        <h3>Legal &amp; Policy</h3>
        <div className="system-policy-item"><h4>Privacy Policy</h4><p>View how VetIntel collects, uses, and protects data.</p></div>
        <div className="system-policy-item"><h4>Terms of Use</h4><p>Review the guidelines for using the system.</p></div>
      </section>
      <section className="system-info-card">
        <h3>Support</h3>
        <h4>System Support</h4>
        <p>For technical concerns or assistance, contact the VetIntel support team.</p>
        <div className="system-support-item"><h4>Email</h4><a href="mailto:vetintel.support@gmail.com">vetintel.support@gmail.com</a></div>
        <div className="system-support-item"><h4>Contact Number</h4><a href="tel:09628403620">0962 840 3620</a></div>
      </section>
    </div>
  </div>;
}

const securityKey = user => `vetintel_account_security:${user?.clinic_id || 'clinic'}:${user?.id || user?.email || 'owner'}`;
function AccountSecurity({ user, onUserChange }) {
  const initialProfile = (() => {
    try { return { name: user?.name || '', email: user?.email || '', phone: user?.phone || '', ...JSON.parse(localStorage.getItem(`${securityKey(user)}:profile`) || '{}') }; }
    catch { return { name: user?.name || '', email: user?.email || '', phone: user?.phone || '' }; }
  })();
  const [profile, setProfile] = useState(initialProfile);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });
  const [twoFactor, setTwoFactor] = useState(() => localStorage.getItem(`${securityKey(user)}:2fa`) === 'true');
  const title = user?.role === 'owner' || user?.role === 'clinic_owner' ? 'Clinic Owner' : (user?.role || 'Owner').replace(/[_-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

  const saveProfile = event => {
    event.preventDefault();
    try { localStorage.setItem(`${securityKey(user)}:profile`, JSON.stringify(profile)); } catch { setNotice('Unable to save in this browser.'); return; }
    onUserChange?.({ ...user, name: profile.name, email: profile.email, phone: profile.phone });
    [localStorage, sessionStorage].forEach(storage => {
      try {
        const saved = JSON.parse(storage.getItem('vetintel_user') || 'null');
        if (saved) storage.setItem('vetintel_user', JSON.stringify({ ...saved, name: profile.name, email: profile.email, phone: profile.phone }));
      } catch { /* Keep the editable settings usable if browser storage is unavailable. */ }
    });
    setEditing(false);
    setNotice('Account information saved in this browser.');
  };
  const updatePassword = event => {
    event.preventDefault();
    if (!passwords.current || passwords.next.length < 8 || passwords.next !== passwords.confirm) {
      setNotice(passwords.next.length < 8 ? 'Use at least 8 characters for the new password.' : 'Check the current password and make sure the new passwords match.'); return;
    }
    setPasswords({ current: '', next: '', confirm: '' });
    setNotice('Password form completed. Sign-in credentials are unchanged because this page uses browser-only settings.');
  };
  const toggle2fa = event => { const value = event.target.checked; setTwoFactor(value); localStorage.setItem(`${securityKey(user)}:2fa`, String(value)); setNotice(`Two-factor ${value ? 'enabled' : 'disabled'} for this browser demo.`); };

  return <div className="security-page">
    <header className="security-heading"><div><h2>Account &amp; Security</h2><p>Manage your account information and security settings.</p></div></header>
    {notice && <p className="security-notice" role="status">{notice}</p>}
    <div className="security-grid">
      <div className="security-column">
      <section className="security-card">
        <header className="security-card-heading"><div><h3>Account Information</h3><p>Update your personal account details.</p></div><button type="button" className="security-edit" onClick={() => { setEditing(value => !value); setNotice(''); }}>{editing ? 'Cancel' : 'Edit'}</button></header>
        {editing ? <form className="security-profile-form" onSubmit={saveProfile}>
          <label>Full Name<input required value={profile.name} onChange={e => setProfile({ ...profile, name: e.target.value })} /></label>
          <label>Email<input type="email" required value={profile.email} onChange={e => setProfile({ ...profile, email: e.target.value })} /></label>
          <label>Phone Number<input value={profile.phone} onChange={e => setProfile({ ...profile, phone: e.target.value })} /></label>
          <button className="security-primary" type="submit">Save Account Information</button>
        </form> : <dl className="security-details">
          <div><dt>Full Name</dt><dd>{profile.name || '—'}</dd></div><div><dt>Role</dt><dd>{title}</dd></div><div><dt>Email</dt><dd>{profile.email || '—'}</dd></div><div><dt>Phone Number</dt><dd>{profile.phone || '—'}</dd></div>
        </dl>}
      </section>
      <section className="security-card">
        <header className="security-card-heading"><div><h3>Two-Factor Authentication</h3><p>Add an extra layer of security to your account.</p></div></header>
        <label className="security-toggle-row"><span><strong>Enable Two-Factor Authentication (2FA)</strong><small>Require a verification code when logging in from a new device.</small></span><span className="security-switch"><input type="checkbox" role="switch" checked={twoFactor} onChange={toggle2fa} /><span className="security-switch-track" aria-hidden="true"><span className="security-switch-thumb" /></span></span></label>
      </section>
      </div>
      <div className="security-column">
      <section className="security-card">
        <header className="security-card-heading"><div><h3>Change Password</h3><p>Update your password to keep your account secure.</p></div></header>
        <form className="security-password-form" onSubmit={updatePassword}>
          {[['current','Current Password','Enter current password'],['next','New Password','Enter new password'],['confirm','Confirm New Password','Re-enter new password']].map(([key,label,placeholder]) => <label key={key}>{label}<span className="security-password-input"><input required type="password" autoComplete={key === 'current' ? 'current-password' : 'new-password'} placeholder={placeholder} value={passwords[key]} onChange={e => setPasswords({ ...passwords, [key]: e.target.value })} /></span></label>)}
          <button className="security-primary" type="submit">Update Password</button>
        </form>
      </section>
      <section className="security-card">
        <header className="security-card-heading"><div><h3>Session Management</h3><p>Monitor and manage your active login session.</p></div></header>
        <div className="security-session"><div><strong>Current Session</strong><small>{navigator.platform || 'This device'} · {navigator.userAgent.match(/(Chrome|Firefox|Safari|Edg)\/?[\d.]*/)?.[0] || 'Browser'}</small><small>This browser</small></div><b>Active</b></div>
      </section>
      </div>
    </div>
  </div>;
}

