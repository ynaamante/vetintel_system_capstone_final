import { useEffect, useState } from 'react';
import { apiFetch } from '../utils/apiFetch.js';

const apiBase = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
const blankProfile = {
  id: '', name: '', email: '', phone: '', address: '', timezone: '', owner: '', updated_at: '',
  municipality: '', province: '', zipCode: '', about: '', operatingDays: '', operatingHours: '', clinicType: '',
};
const profileFieldKeys = ['municipality', 'province', 'zipCode', 'about', 'operatingDays', 'operatingHours', 'clinicType'];

function toProfile(data) {
  const custom = data?.metadata?.clinicProfile || {};
  return { ...blankProfile, ...data, ...custom, id: String(data?.id ?? '') };
}

export default function ClinicProfilePanel({ user }) {
  const [profile, setProfile] = useState(blankProfile);
  const [draft, setDraft] = useState(blankProfile);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const normalizedRole = String(user?.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const canEdit = ['owner', 'clinic_owner'].includes(normalizedRole);

  useEffect(() => {
    if (!user?.clinic_id || !user?.token) {
      setError('This account is not linked to a clinic.');
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await apiFetch(`${apiBase}/clinics/${encodeURIComponent(user.clinic_id)}`, {
          headers: { Authorization: `Bearer ${user.token}` }, signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Unable to load clinic profile.');
        const next = toProfile(data);
        setProfile(next);
        setDraft(next);
        setError('');
      } catch (loadError) {
        if (loadError.name !== 'AbortError') setError(loadError.message || 'Unable to load clinic profile.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    load();
    return () => controller.abort();
  }, [user?.clinic_id, user?.token]);

  const update = (key, value) => setDraft(current => ({ ...current, [key]: value }));
  const save = async event => {
    event?.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const customProfile = Object.fromEntries(profileFieldKeys.map(key => [key, draft[key] || '']));
      const response = await apiFetch(`${apiBase}/clinics/${encodeURIComponent(user.clinic_id)}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: draft.name.trim(), email: draft.email.trim(), phone: draft.phone.trim(),
          address: draft.address.trim(), timezone: draft.timezone.trim(), clinicProfile: customProfile,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to save clinic profile.');
      const next = toProfile(data);
      setProfile(next);
      setDraft(next);
      setEditingDetails(false);
      setNotice('Clinic profile saved.');
    } catch (saveError) {
      setError(saveError.message || 'Unable to save clinic profile.');
    } finally {
      setSaving(false);
    }
  };

  const changed = ['name', 'email', 'phone', 'address', 'timezone', ...profileFieldKeys]
    .some(key => draft[key] !== profile[key]);

  return <div className="clinic-profile">
    <header className="clinic-profile-heading">
      <div><h2>Clinic Profile</h2><p>Update your clinic's information used across VetIntel and on clinic receipts.</p></div>
    </header>
    {error && <p className="clinic-profile-feedback is-error" role="alert">{error}</p>}
    {notice && <p className="clinic-profile-feedback is-success" role="status">{notice}</p>}
    {loading ? <p className="clinic-profile-feedback" role="status">Loading clinic profile...</p> : <form className="clinic-profile-grid" onSubmit={save}>
      <section className="clinic-profile-card clinic-profile-information">
        <h3>Clinic Information</h3>
        <label className="clinic-profile-field clinic-profile-field-wide">Clinic Name <span>*</span><input required maxLength={160} readOnly={!canEdit} value={draft.name || ''} onChange={event => update('name', event.target.value)} /></label>
        <label className="clinic-profile-field">Clinic Email <span>*</span><input type="email" required maxLength={254} readOnly={!canEdit} value={draft.email || ''} onChange={event => update('email', event.target.value)} /></label>
        <label className="clinic-profile-field">Clinic Phone <span>*</span><input required maxLength={60} readOnly={!canEdit} value={draft.phone || ''} onChange={event => update('phone', event.target.value)} /></label>
        <label className="clinic-profile-field clinic-profile-field-wide">Clinic Address <span>*</span><input required maxLength={500} readOnly={!canEdit} value={draft.address || ''} onChange={event => update('address', event.target.value)} /></label>
        <label className="clinic-profile-field">Municipality / City <span>*</span><input required maxLength={120} readOnly={!canEdit} value={draft.municipality || ''} onChange={event => update('municipality', event.target.value)} /></label>
        <label className="clinic-profile-field">Province <span>*</span><input required maxLength={120} readOnly={!canEdit} value={draft.province || ''} onChange={event => update('province', event.target.value)} /></label>
        <label className="clinic-profile-field clinic-profile-field-wide">ZIP Code<input maxLength={20} readOnly={!canEdit} value={draft.zipCode || ''} onChange={event => update('zipCode', event.target.value)} /></label>
        <label className="clinic-profile-field clinic-profile-field-wide">About the Clinic<textarea maxLength={250} readOnly={!canEdit} value={draft.about || ''} onChange={event => update('about', event.target.value)} rows={3} /></label>
        <div className="clinic-profile-form-meta"><span>{(draft.about || '').length} / 250</span></div>
        <div className="clinic-profile-form-footer"><button type="submit" disabled={saving || !changed || !canEdit}>{saving ? 'Saving...' : 'Save Changes'}</button></div>
      </section>
      <aside className="clinic-profile-aside">
        <section className="clinic-profile-card clinic-profile-details">
          <div className="clinic-profile-details-heading">
            <h3>Clinic Details</h3>
            {canEdit && <button type="button" className="clinic-profile-edit-button" onClick={() => {
              if (editingDetails) setDraft(current => ({ ...current, operatingDays: profile.operatingDays, operatingHours: profile.operatingHours, clinicType: profile.clinicType }));
              setEditingDetails(current => !current);
            }}>{editingDetails ? 'Cancel' : 'Edit'}</button>}
          </div>
          {editingDetails ? <div className="clinic-profile-detail-edit">
            <label>Operating Days<input maxLength={120} value={draft.operatingDays || ''} onChange={event => update('operatingDays', event.target.value)} placeholder="e.g. Monday - Saturday" /></label>
            <label>Operating Hours<input maxLength={120} value={draft.operatingHours || ''} onChange={event => update('operatingHours', event.target.value)} placeholder="e.g. 8:00 AM - 6:00 PM" /></label>
            <label>Clinic Type<input maxLength={120} value={draft.clinicType || ''} onChange={event => update('clinicType', event.target.value)} placeholder="e.g. Veterinary Clinic" /></label>
            <button type="button" className="clinic-profile-detail-save" onClick={() => save()} disabled={saving || !changed}>{saving ? 'Saving...' : 'Save Details'}</button>
          </div> : <dl>
            <div><dt>Operating Days</dt><dd>{draft.operatingDays || 'Not set'}</dd></div>
            <div><dt>Operating Hours</dt><dd>{draft.operatingHours || 'Not set'}</dd></div>
            <div><dt>Clinic Type</dt><dd>{draft.clinicType || 'Not set'}</dd></div>
          </dl>}
        </section>
      </aside>
    </form>}
  </div>;
}
