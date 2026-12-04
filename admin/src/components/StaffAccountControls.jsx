import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiFetch as fetch } from '../utils/apiFetch.js';

function AddStaffAccountDialog({ remaining, onClose, onCreate }) {
  const dialog = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (saving || remaining === 0) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setSaving(true);
    setError('');
    try {
      await onCreate(values);
    } catch (failure) {
      setError(failure.message || 'Could not create the staff account.');
      setSaving(false);
    }
  }

  return createPortal(<dialog ref={dialog} className="role-actions-dialog staff-account-dialog" aria-labelledby="staff-account-title"
    onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
    <header><h2 id="staff-account-title">Add Staff Account</h2></header>
    {remaining != null && <p>{remaining} staff account{remaining === 1 ? '' : 's'} available.</p>}
    <form onSubmit={submit}>
      <label>Full name<input name="name" autoComplete="off" maxLength={160} required /></label>
      <label>Email address<input name="email" type="email" autoComplete="off" maxLength={254} required /></label>
      <label>Staff title<input name="position" maxLength={120} placeholder="e.g. Lead Veterinarian" required /></label>
      <label>Password<input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></label>
      <small>Share this sign-in password securely with the staff member.</small>
      {error && <p className="role-screen-save-message is-error" role="alert">{error}</p>}
      <footer className="role-screen-footer">
        <button type="button" disabled={saving} onClick={onClose}>Cancel</button>
        <button type="submit" className="role-screen-save" disabled={saving || remaining === 0}>{saving ? 'Creating…' : 'Create Account'}</button>
      </footer>
    </form>
  </dialog>, document.body);
}

export default function StaffAccountControls({ user, onCreated }) {
  const [capacity, setCapacity] = useState(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
  const remaining = capacity?.limit == null ? null : Math.max(0, capacity.limit - capacity.used);

  useEffect(() => {
    const controller = new AbortController();
    const headers = { Authorization: `Bearer ${user.token}` };
    setCapacity(null);
    setError('');
    const read = async path => {
      const response = await fetch(`${apiUrl}/${path}`, { headers, cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error('Could not load staff accounts. Check that the backend is running the latest version.');
      return response.json();
    };
    read('users/staff-capacity')
      .then(limits => {
        if (controller.signal.aborted) return;
        setCapacity(limits);
      })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [apiUrl, user.token]);

  async function createAccount(values) {
    const response = await fetch(`${apiUrl}/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
      body: JSON.stringify(values),
    });
    const account = await response.json();
    if (account.capacity) setCapacity(account.capacity);
    if (!response.ok) {
      if (account.error === 'role_id or role_name is required') {
        throw new Error('The running backend uses the older staff form. Restart it before saving a staff title.');
      }
      throw new Error(account.error || 'Could not create the staff account.');
    }
    setAdding(false);
    onCreated(account);
  }

  return <div className="staff-account-controls">
    <small role="status">{error || (capacity ? (capacity.limit == null ? `${capacity.used} accounts allocated`
      : `${capacity.used} of ${capacity.limit} accounts allocated · ${remaining} available`) : 'Loading account capacity…')}</small>
    <button type="button" className="staff-account-add" aria-haspopup="dialog"
      disabled={!capacity || remaining === 0} onClick={() => setAdding(true)}>Add Staff</button>
    {adding && <AddStaffAccountDialog remaining={remaining} onClose={() => setAdding(false)} onCreate={createAccount} />}
  </div>;
}
