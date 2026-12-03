import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import ClinicActivationForm from './ClinicActivationForm';
import { DemoWorkflowForm, contactMethods, contactOutcomes } from './DemoWorkflowForms';
import type { DemoContactRecord, DemoSchedule } from './DemoWorkflowForms';
import { useDemoRequestFeed } from '../../../utils/useDemoRequestFeed';
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  Mail,
  MapPin,
  Phone,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  Shield,
  UserPlus,
  Users,
  Video,
  X,
  XCircle,
} from 'lucide-react';

const shell = 'p-5 space-y-4 bg-[#fafbf8] min-h-full';
const card = 'bg-white rounded-lg border border-[#d4e3d7]';
const button = 'rounded-lg px-4 py-2 text-xs font-semibold';

const apiFetch = (path: string, options: RequestInit = {}) => {
  const token = localStorage.getItem('vetintel_token');
  return fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
};

type ClinicAccessStatus = 'active' | 'suspended' | 'pending_activation' | 'archived';
type ClinicAccessRecord = {
  id: number;
  name: string;
  owner: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  status: ClinicAccessStatus;
  registered_at: string | null;
  activated_at: string | null;
  active_staff_accounts: number;
};

const clinicAccessLabels: Record<ClinicAccessStatus, string> = {
  active: 'Active', suspended: 'Suspended', pending_activation: 'Pending Activation', archived: 'Archived',
};
const clinicAccessBadge = {
  active: 'bg-[#d8f7e9] text-[#076344]',
  suspended: 'bg-[#ffe0e0] text-[#a22d28]',
  pending_activation: 'bg-[#fff1c9] text-[#865200]',
  archived: 'bg-[#e9eef2] text-[#405569]',
};
const clinicDate = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'Asia/Manila' });
function displayClinicDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : clinicDate.format(date);
}

export function ActiveClinics() {
  const [params] = useSearchParams();
  const [clinics, setClinics] = useState<ClinicAccessRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ClinicAccessStatus | 'all'>(params.get('status') === 'pending_activation' ? 'pending_activation' : 'all');
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refresh, setRefresh] = useState(0);
  const [confirmSuspend, setConfirmSuspend] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const suspendButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch('/api/clinics/access', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Could not load clinics.');
        return response.json();
      })
      .then((records: ClinicAccessRecord[]) => {
        if (controller.signal.aborted) return;
        setClinics(records);
        setLoadState('ready');
      })
      .catch(() => { if (!controller.signal.aborted) setLoadState('error'); });
    return () => controller.abort();
  }, [refresh]);

  const selected = clinics.find(clinic => clinic.id === selectedId);
  const reload = () => {
    setLoadState('loading');
    setRefresh(value => value + 1);
  };
  const closeDetails = () => {
    setSelectedId(null);
    setActionError('');
    setConfirmSuspend(false);
    setReason('');
  };
  async function updateStatus(status: 'active' | 'suspended') {
    if (!selected || saving || (status === 'suspended' && !reason.trim())) return;
    setSaving(true);
    setActionError('');
    try {
      const response = await apiFetch('/api/clinics/' + selected.id + '/access', {
        method: 'PATCH', body: JSON.stringify({ status, ...(status === 'suspended' ? { reason: reason.trim() } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update clinic access.');
      setClinics(current => current.map(clinic => clinic.id === selected.id ? { ...clinic, status: result.status } : clinic));
      setNotice(selected.name + (status === 'suspended' ? ' was suspended.' : ' was reactivated.'));
      setConfirmSuspend(false);
      setReason('');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not update clinic access.');
    } finally {
      setSaving(false);
    }
  }

  const tabs: Array<ClinicAccessStatus | 'all'> = ['all', 'active', 'pending_activation', 'suspended', 'archived'];
  const filteredClinics = clinics.filter(clinic => {
    const matchesStatus = statusFilter === 'all' || clinic.status === statusFilter;
    return matchesStatus && [clinic.name, clinic.owner].some(value => value?.toLowerCase().includes(search.trim().toLowerCase()));
  });
  const badge = (status: ClinicAccessStatus) => <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${clinicAccessBadge[status]}`}>{clinicAccessLabels[status]}</span>;
  const panelHeading = 'border-b border-[#c6e5e1] bg-[#e5f4f1] px-4 py-2.5 text-sm font-semibold text-[#174b4c]';
  const detailRow = (label: string, value: string | number | null) => (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
      <dt className="font-medium">{label}</dt><dd className="break-words text-[#40594f]">{value ?? '—'}</dd>
    </div>
  );

  return (
    <div className="min-h-full space-y-4 bg-[#f7fbfa] p-5">
      {notice && !selected && <p role="status" className="rounded-lg border border-[#a7dcc7] bg-[#eefaf4] px-4 py-2 text-sm text-[#076344]">{notice}</p>}
      <div className="rounded-xl border border-[#c6e5e1] bg-white">
        <div className="flex gap-2 overflow-x-auto px-3 py-2">
          {tabs.map(tab => (
            <button key={tab} type="button" aria-pressed={statusFilter === tab} onClick={() => setStatusFilter(tab)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${statusFilter === tab ? 'border-[#16837d] bg-[#16837d] text-white' : 'border-[#c6e5e1] bg-white text-[#315f5e] hover:bg-[#e8f6f3]'}`}>
              {tab === 'all' ? 'All' : clinicAccessLabels[tab]}
              <span className="tabular-nums">{loadState === 'ready' ? (tab === 'all' ? clinics.length : clinics.filter(clinic => clinic.status === tab).length) : '—'}</span>
            </button>
          ))}
        </div>
        <div className="border-t border-[#e1efed] px-3 py-2">
          <div className="relative max-w-lg">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#16837d]" />
            <input aria-label="Search clinics" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search clinics or owners" className="w-full rounded-full border border-[#c6e5e1] bg-white py-2 pl-9 pr-3 text-sm text-[#173f40]" />
          </div>
        </div>
      </div>

      <section aria-labelledby="active-clinics-title" className="overflow-hidden rounded-xl border border-[#c6e5e1] bg-white">
        <h2 id="active-clinics-title" className="bg-[#16837d] px-4 py-3 text-sm font-semibold text-white">Active Clinics</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left">
            <thead className="bg-[#e5f4f1]">
              <tr>{['Clinic Name', 'Owner Name', 'Staff Accounts', 'Status', 'Activated Date', 'Details'].map(heading =>
                <th key={heading} scope="col" className="px-4 py-2.5 text-xs font-semibold text-[#315f5e]">{heading === 'Details' ? <span className="sr-only">{heading}</span> : heading}</th>)}</tr>
            </thead>
            <tbody>
              {filteredClinics.map(clinic => (
                <tr key={clinic.id} className="cursor-pointer border-t border-[#e1efed] text-sm text-[#40594f] hover:bg-[#f4faf9] focus-within:bg-[#f4faf9]"
                  onClick={event => { triggerRef.current = event.currentTarget.querySelector('button'); setNotice(''); setSelectedId(clinic.id); }}>
                  <th scope="row" className="px-4 py-3 font-semibold text-[#173f40]">{clinic.name}</th>
                  <td className="px-4 py-3">{clinic.owner || '—'}</td>
                  <td className="px-4 py-3 tabular-nums">{clinic.active_staff_accounts}</td>
                  <td className="px-4 py-3">{badge(clinic.status)}</td>
                  <td className="whitespace-nowrap px-4 py-3">{displayClinicDate(clinic.activated_at)}</td>
                  <td className="px-4 py-2 text-right">
                    <button type="button" onClick={event => { event.stopPropagation(); triggerRef.current = event.currentTarget; setNotice(''); setSelectedId(clinic.id); }}
                      aria-label={`View details for ${clinic.name}`} className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[#126d66] hover:bg-[#e5f4f1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#16837d]">
                      <ChevronRight aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {(loadState !== 'ready' || !filteredClinics.length) && <tr><td colSpan={6} className="px-4 py-6 text-center text-sm text-[#40594f]">
                <p role={loadState === 'error' ? 'alert' : 'status'}>{loadState === 'loading' ? 'Loading clinics…' : loadState === 'error' ? 'Could not load clinics.' : 'No clinics match these filters.'}</p>
                {loadState === 'error' && <button type="button" onClick={reload} className="mt-2 font-semibold text-[#126d66] underline">Retry</button>}
              </td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <Dialog.Root open={Boolean(selected)} onOpenChange={open => { if (!open && !saving) closeDetails(); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-[#173f40]/60" />
          <Dialog.Content aria-describedby={undefined} onCloseAutoFocus={event => { event.preventDefault(); triggerRef.current?.focus({ preventScroll: true }); }}
            className="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
            {selected && <>
              <div className="flex shrink-0 items-center justify-between bg-[#16837d] px-5 py-3 text-white">
                <Dialog.Title className="text-lg font-semibold">Clinic Details</Dialog.Title>
                <Dialog.Close ref={closeButtonRef} disabled={saving} aria-label="Close clinic details" className="rounded-md p-1 hover:bg-white/15"><X className="h-5 w-5" /></Dialog.Close>
              </div>
              <div className="space-y-4 overflow-y-auto bg-[#f7fbfa] p-4 text-sm text-[#173f40]">
                <section className="overflow-hidden rounded-xl border border-[#c6e5e1] bg-white">
                  <h3 className={panelHeading}>Clinic Information</h3>
                  <dl className="space-y-2 px-4 py-3">
                    {detailRow('Clinic Name', selected.name)}
                    {detailRow('Owner Name', selected.owner)}
                    {detailRow('Address', selected.address)}
                    {detailRow('Email', selected.email)}
                    {detailRow('Phone', selected.phone)}
                    {detailRow('Registered', displayClinicDate(selected.registered_at))}
                    {detailRow('Activated', displayClinicDate(selected.activated_at))}
                    {detailRow('Active Staff Accounts', selected.active_staff_accounts)}
                  </dl>
                </section>
                <section className="overflow-hidden rounded-xl border border-[#c6e5e1] bg-white">
                  <h3 className={panelHeading}>Clinic Status</h3>
                  <div className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-3"><span className="font-medium">Current Status</span>{badge(selected.status)}</div>
                    {selected.status === 'pending_activation' && <ClinicActivationForm key={selected.id} clinicId={selected.id} onActivated={() => {
                      setNotice(selected.name + ' is now active.');
                      closeDetails();
                      reload();
                    }} />}
                    {selected.status === 'active' && <>
                      <p className="border-t border-[#e1efed] pt-3 text-[#40594f]">Suspending this clinic restricts its staff’s access to VetIntel and preserves existing records.</p>
                      <div className="flex justify-end"><button ref={suspendButtonRef} type="button" onClick={() => { setNotice(''); setActionError(''); setConfirmSuspend(true); }} className="rounded-full border border-[#b83232] px-4 py-2 font-semibold text-[#a22d28] hover:bg-[#fff2f2]">Suspend Clinic</button></div>
                    </>}
                    {selected.status === 'suspended' && <div className="flex justify-end"><button type="button" disabled={saving} onClick={() => void updateStatus('active')} className="rounded-full bg-[#126d66] px-4 py-2 font-semibold text-white disabled:opacity-50">{saving ? 'Reactivating…' : 'Reactivate Clinic'}</button></div>}
                    {!confirmSuspend && actionError && <p role="alert" className="text-[#a22d28]">{actionError}</p>}
                    {notice && <p role="status" className="text-[#076344]">{notice}</p>}
                  </div>
                </section>
              </div>
            </>}
            <Dialog.Root open={confirmSuspend} onOpenChange={open => { if (!saving) { setConfirmSuspend(open); if (!open) { setActionError(''); setReason(''); } } }}>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#173f40]/60" />
                <Dialog.Content onCloseAutoFocus={event => { event.preventDefault(); (suspendButtonRef.current || closeButtonRef.current)?.focus(); }}
                  className="fixed left-1/2 top-1/2 z-[60] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white p-5 text-[#173f40] shadow-2xl">
                  <Dialog.Title className="text-lg font-semibold">Suspend {selected?.name}?</Dialog.Title>
                  <Dialog.Description className="mt-2 text-sm text-[#40594f]">Clinic staff will lose access. Your reason will be saved in the Audit Trail.</Dialog.Description>
                  <form className="mt-4 space-y-4" onSubmit={event => { event.preventDefault(); void updateStatus('suspended'); }}>
                    <label className="block text-sm font-medium">Suspension reason
                      <textarea required rows={4} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} disabled={saving} className="mt-1 block w-full rounded-lg border border-[#a9cbc6] px-3 py-2" />
                    </label>
                    {actionError && <p role="alert" className="text-sm text-[#a22d28]">{actionError}</p>}
                    <div className="flex justify-end gap-2">
                      <Dialog.Close disabled={saving} className="rounded-full border border-[#a9cbc6] px-4 py-2 text-sm font-semibold">Cancel</Dialog.Close>
                      <button type="submit" disabled={saving || !reason.trim()} className="rounded-full bg-[#a22d28] px-4 py-2 text-sm font-semibold text-white hover:bg-[#852220] disabled:opacity-50">{saving ? 'Suspending…' : 'Confirm Suspension'}</button>
                    </div>
                  </form>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

type DemoStatus = 'New' | 'Contacted' | 'Scheduled' | 'Completed' | 'Cancelled';
type DemoRequest = {
  id: number;
  clinicId?: number | null;
  clinic: string; contact: string; phone: string; email: string;
  preferredDate: string; preferredTime: string; submitted: string; status: DemoStatus;
  address?: string; notes?: string; privacyAcknowledged?: boolean | null;
  contacts: DemoContactRecord[];
  schedule?: DemoSchedule | null;
};
type DemoRequestRecord = {
  id: number;
  clinic_id?: number | null;
  clinic_name?: string; clinic?: string;
  contact_name?: string; contact_person?: string; contact?: string;
  phone?: string; email?: string;
  preferred_date?: string; preferred_time?: string; submitted_at?: string; created_at?: string;
  address?: string; notes?: string;
  privacy_acknowledged?: boolean | null; status?: DemoStatus;
  contacts?: DemoContactRecord[];
  demo_schedule?: DemoSchedule | null;
};

const demoTimeLabel = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
const demoDetailCard = 'min-w-0 overflow-hidden rounded-xl border border-[#c6e5e1] bg-white';
const demoDetailHeading = 'border-b border-[#c6e5e1] bg-[#e0f0ee] px-4 py-2 text-sm font-bold text-[#104b4a]';
const demoDetailList = 'space-y-2 px-4 py-3 text-sm';
const demoActionButton = 'inline-flex min-h-10 items-center gap-2 rounded-full border px-5 py-2 text-sm font-semibold transition-colors disabled:opacity-50';
const demoActionPrimary = ' border-[#00786f] bg-[#00786f] text-white hover:bg-[#00645c]';
const demoActionOutline = ' border-[#146f68] text-[#0b5652] hover:bg-[#eff9f7]';

function displayDemoTime(value: string) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? demoTimeLabel.format(new Date('2000-01-01T' + value + ':00Z'))
    : value;
}

function DemoDetailField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid items-baseline gap-x-3 gap-y-0.5 sm:grid-cols-[minmax(8rem,var(--demo-label-width,40%))_minmax(0,1fr)]">
      <dt className="text-[#32495a]">{label}</dt>
      <dd className="min-w-0 break-words font-semibold text-[#172735]">{children}</dd>
    </div>
  );
}

function toDemoRequest(item: DemoRequestRecord): DemoRequest {
  const submittedAt = item.submitted_at || item.created_at;
  const preferredDate = item.preferred_date?.slice(0, 10);
  return {
    id: item.id,
    clinicId: item.clinic_id,
    clinic: item.clinic_name || item.clinic || 'Not provided',
    contact: item.contact_name || item.contact_person || item.contact || 'Not provided',
    phone: item.phone || 'Not provided',
    email: item.email || 'Not provided',
    preferredDate: preferredDate ? displayClinicDate(preferredDate) : 'Not provided',
    preferredTime: item.preferred_time ? displayDemoTime(item.preferred_time) : 'Not provided',
    submitted: submittedAt ? displayClinicDate(submittedAt) : 'Not provided',
    status: item.status || 'New',
    address: item.address,
    notes: item.notes,
    privacyAcknowledged: item.privacy_acknowledged,
    contacts: item.contacts || [],
    schedule: item.demo_schedule,
  };
}

export function DemoRequests() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestId = searchParams.get('request');
  const [selected, setSelected] = useState<DemoRequest | null>(null);
  const requestTriggerRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [detailError, setDetailError] = useState('');
  const [mode, setMode] = useState<'view' | 'contact' | 'schedule'>('view');
  const [notice, setNotice] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);
  const [savingAction, setSavingAction] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All Statuses');
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [editingStatus, setEditingStatus] = useState(false);
  const [statusDraft, setStatusDraft] = useState<DemoStatus>('New');
  const { data: records, setData: setRecords, error: listError } =
    useDemoRequestFeed<DemoRequestRecord[]>('/api/demo-requests', !savingAction);
  const requests = records?.map(toDemoRequest) ?? [];
  const pageSize = 5;

  const showNotice = (message: string, kind: 'success' | 'error' = 'success') => {
    setNotice({ message, kind });
    window.setTimeout(() => setNotice(null), 3500);
  };
  useEffect(() => {
    setSelected(null);
    setDetailError('');
    setMode('view');
    setEditingStatus(false);
    setActionError('');
    setActionMessage('');
    if (requestId === null) return;
    const controller = new AbortController();
    apiFetch(`/api/demo-requests/${encodeURIComponent(requestId)}`, { signal: controller.signal }).then(async response => {
      if (response.status === 404) throw new Error('Demo request not found.');
      if (!response.ok) throw new Error('Demo request details could not be loaded.');
      return response.json();
    }).then((data: DemoRequestRecord) => {
      if (controller.signal.aborted) return;
      const request = toDemoRequest(data);
      setSelected(request);
      setStatusDraft(request.status);
    }).catch(error => {
      if (!controller.signal.aborted) setDetailError(error.message);
    });
    return () => controller.abort();
  }, [requestId]);

  const openRequest = (request: DemoRequest, trigger: HTMLButtonElement | null) => {
    requestTriggerRef.current = trigger;
    setSearchParams({ request: String(request.id) }, { replace: true });
  };
  const closeRequest = () => setSearchParams({}, { replace: true });
  function changeMode(next: typeof mode) {
    setActionError('');
    setActionMessage('');
    setMode(next);
  }
  async function saveWorkflow(action: 'contacts' | 'schedule' | 'schedule/notification', fields?: Record<string, string | number>) {
    if (!selected || savingAction) return;
    setSavingAction(true);
    setActionError('');
    setActionMessage('');
    try {
      const response = await apiFetch(`/api/demo-requests/${selected.id}/${action}`, {
        method: 'POST', ...(fields ? { body: JSON.stringify(fields) } : {}),
      });
      const result = await response.json();
      if (!response.ok || !result) throw new Error(result?.error || 'The update could not be confirmed. Reopen the request to check its status.');
      const { status, contact, schedule } = result as { status: DemoStatus; contact?: DemoContactRecord; schedule?: DemoSchedule };
      setRecords(current => current?.map(request => request.id === selected.id ? { ...request, status } : request) ?? null);
      setSelected(current => current?.id === selected.id ? {
        ...current, status, contacts: contact ? [contact, ...current.contacts] : current.contacts,
        schedule: schedule || current.schedule,
      } : current);
      setMode('view');
      setActionMessage(contact ? 'Contact record saved.'
        : [
          schedule?.notification === 'sent' ? 'Notification email sent.' : 'The demo is scheduled. The email notification could not be sent.',
          action === 'schedule' && schedule?.in_app_notified != null
            && (schedule.in_app_notified ? 'Clinic owner notified in the portal.' : 'No clinic owner account matched for the popup.'),
        ].filter(Boolean).join(' '));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to save the request update.');
    } finally {
      setSavingAction(false);
    }
  }
  const updateStatus = (status: DemoStatus, message: string, kind: 'success' | 'error' = 'success', closeAfterUpdate = true) => {
    if (!selected || savingAction) return;
    setSavingAction(true);
    apiFetch(`/api/demo-requests/${selected.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })
      .then(async response => { if (!response.ok) throw new Error('Failed to update demo request'); })
      .then(() => {
        setRecords(current => current?.map(request => request.id === selected.id ? { ...request, status } : request) ?? null);
        if (closeAfterUpdate) {
          closeRequest();
        } else {
          setSelected(current => current ? { ...current, status } : current);
          setStatusDraft(status);
          setEditingStatus(false);
        }
        showNotice(message, kind);
      }).catch(error => showNotice(error instanceof Error ? error.message : 'Failed to update demo request', 'error'))
      .finally(() => setSavingAction(false));
  };
  const statusGroup = (status: string) => {
    const normalizedStatus = status.toLowerCase();
    if (['new', 'pending', 'contacted', 'under review'].includes(normalizedStatus)) return 'Pending';
    if (['scheduled', 'completed', 'approved'].includes(normalizedStatus)) return 'Approved';
    if (['cancelled', 'canceled', 'declined', 'rejected'].includes(normalizedStatus)) return 'Declined';
    return 'Pending';
  };
  const statusClass = (status: DemoStatus) => statusGroup(status) === 'Approved'
    ? 'bg-[#e1f3ed] text-[#105f5a]'
    : statusGroup(status) === 'Declined'
      ? 'bg-[#e9eef2] text-[#526579]'
      : 'bg-[#fff3d4] text-[#c98200]';
  const demoStatuses: DemoStatus[] = ['New', 'Contacted', 'Scheduled', 'Completed', 'Cancelled'];
  const totalPending = requests.filter(request => statusGroup(request.status) === 'Pending').length;
  const totalApproved = requests.filter(request => statusGroup(request.status) === 'Approved').length;
  const totalDeclined = requests.filter(request => statusGroup(request.status) === 'Declined').length;
  const filteredRequests = requests.filter(request => {
    const matchesSearch = `${request.clinic} ${request.contact} ${request.email}`.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'All Statuses' || statusGroup(request.status) === statusFilter;
    return matchesSearch && matchesStatus;
  });
  const pageCount = Math.max(1, Math.ceil(filteredRequests.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRequests = filteredRequests.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="min-h-full space-y-4 bg-[#f7fbfa] p-5">
      <main className="min-w-0 space-y-4">
      {notice && <div className={`fixed right-6 top-6 z-[100] flex items-center gap-3 rounded-xl border px-5 py-3 text-sm shadow-lg ${notice.kind === 'success' ? 'border-[#8ebfb4] bg-[#f1faf8] text-[#105f5a]' : 'border-[#efb4b4] bg-[#fff8f8] text-[#9f3030]'}`}><span className="text-lg" aria-hidden="true">{notice.kind === 'success' ? 'OK' : '!' }</span>{notice.message}</div>}
      <section className="relative isolate grid grid-cols-1 overflow-hidden rounded-xl border border-[#c6e5e1] bg-gradient-to-br from-white via-[#f5fbfa] to-[#e2f4f1] sm:grid-cols-2 xl:grid-cols-4">
        <div aria-hidden="true" className="pointer-events-none absolute bottom-0 right-0 z-0 h-[70%] w-[22%] rounded-tl-[100%] bg-[#c9ebe5]" />
        {[
          { label: 'Total Requests', value: requests.length, detail: 'All demo requests' },
          { label: 'Pending', value: totalPending, detail: 'New, contacted, or under review' },
          { label: 'Approved', value: totalApproved, detail: 'Scheduled or completed' },
          { label: 'Declined', value: totalDeclined, detail: 'Cancelled or declined' },
        ].map(({ label, value, detail }, index) => (
          <div key={label} className="relative z-10 min-w-0 border-b border-[#c6e5e1] px-4 py-4 last:border-b-0 sm:px-5 xl:border-b-0">
            <p className="truncate text-sm text-[#527b79]">{label}</p>
            <p className="mt-1 text-3xl font-semibold leading-tight text-[#173f40]">{value}</p>
            <p className="mt-1 text-xs text-[#16837d]">{detail}</p>
            {index < 3 && <span aria-hidden="true" className="absolute bottom-6 right-0 top-6 hidden w-px bg-[#c6e5e1] xl:block" />}
          </div>
        ))}
      </section>
      <section className="overflow-hidden rounded-xl border border-[#c6e5e1] bg-white p-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] max-w-[600px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#16837d]" />
            <input ref={searchRef} aria-label="Search demo requests" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} className="w-full rounded-full border border-[#c6e5e1] bg-white py-2.5 pl-10 pr-3 text-sm text-[#173f40] outline-none transition focus:border-[#16837d] focus:ring-0" placeholder="Search by clinic name or contact..." />
          </div>
          <div className="relative">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={statusMenuOpen}
              onClick={() => setStatusMenuOpen(open => !open)}
              className={`inline-flex min-w-[150px] items-center justify-between gap-5 rounded-full border bg-white py-2.5 pl-4 pr-3 text-sm text-[#315f5e] outline-none transition hover:border-[#8ebfb4] hover:bg-[#f1faf8] focus:border-[#16837d] focus:ring-0 ${statusMenuOpen ? 'border-[#16837d]' : 'border-[#c6e5e1]'}`}
            >
              {statusFilter}
              <ChevronDown className={`h-4 w-4 text-[#16837d] transition-transform ${statusMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            {statusMenuOpen && (
              <div role="listbox" aria-label="Filter by status" className="absolute right-0 top-full z-30 mt-1 min-w-full overflow-hidden rounded-xl border border-[#c6e5e1] bg-white p-1 shadow-lg">
                {['All Statuses', 'Pending', 'Approved', 'Declined'].map(status => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={statusFilter === status}
                    key={status}
                    onClick={() => {
                      setStatusFilter(status);
                      setPage(1);
                      setStatusMenuOpen(false);
                    }}
                    className={`block w-full rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                      statusFilter === status
                        ? 'bg-[#e5f4f1] font-medium text-[#105f5a]'
                        : 'text-[#315f5e] hover:bg-[#f1faf8] hover:text-[#105f5a]'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-[#c6e5e1]">
          <table className="w-full min-w-[760px] table-fixed text-left text-sm">
            <thead className="bg-gradient-to-r from-[#105f5a] to-[#16837d] text-white">
              <tr>{['Clinic Name', 'Contact Person', 'Email', 'Request Date', 'Status', ''].map(heading => <th className="px-4 py-3 text-sm font-semibold" key={heading}>{heading}</th>)}</tr>
            </thead>
            <tbody>
              {pageRequests.map(request => (
                <tr
                  className="h-[50px] cursor-pointer border-t border-[#e1efed] hover:bg-[#f1faf8] focus-within:bg-[#f1faf8]"
                  key={request.id}
                  onClick={event => openRequest(request, event.currentTarget.querySelector('button'))}
                >
                  <td className="truncate px-4 py-3 text-sm font-semibold text-[#173f40]" title={request.clinic}>{request.clinic}</td>
                  <td className="truncate px-4 py-3 text-sm text-[#315f5e]" title={request.contact}>{request.contact}</td>
                  <td className="truncate px-4 py-3 text-sm text-[#315f5e]" title={request.email}>{request.email}</td>
                  <td className="px-4 py-3 text-sm text-[#315f5e]">{request.submitted}</td>
                  <td className="px-4 py-3"><span className={`inline-flex rounded-full px-3 py-1 text-sm font-semibold ${statusClass(request.status)}`}>{request.status}</span></td>
                  <td className="px-4 py-3 text-right"><button type="button" onClick={event => { event.stopPropagation(); openRequest(request, event.currentTarget); }} aria-label={`View ${request.clinic} demo request`} className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#16837d] transition-colors hover:bg-[#e5f4f1] hover:text-[#105f5a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16837d]"><ChevronRight className="h-4 w-4" /></button></td>
                </tr>
              ))}
              {Array.from({ length: pageSize - pageRequests.length }, (_, index) => (
                <tr className="h-[50px] border-t border-[#e1efed]" key={`empty-demo-row-${index}`}>
                  <td colSpan={6} className="px-4 py-3 text-center text-sm text-[#527b79]">
                    {pageRequests.length === 0 && index === 0 && <span role="status">{
                      listError ? 'Demo requests could not be loaded.'
                        : !records ? 'Loading demo requests…'
                          : requests.length === 0 ? 'No demo requests yet.' : 'No requests match these filters.'
                    }</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-[#315f5e]">
          <p>Showing {filteredRequests.length ? (currentPage - 1) * pageSize + 1 : 0}&ndash;{Math.min(currentPage * pageSize, filteredRequests.length)} of {filteredRequests.length} requests</p>
          <div className="flex items-center gap-1">
            <button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} aria-label="Previous page" className="min-w-9 rounded-lg border border-[#c6e5e1] bg-white px-3 py-2 text-sm text-[#315f5e] hover:bg-[#f1faf8] disabled:opacity-40">&lsaquo;</button>
            {Array.from({ length: pageCount }, (_, index) => index + 1).map(pageNumber => (
              <button key={pageNumber} onClick={() => setPage(pageNumber)} className={`min-w-9 rounded-lg border px-3 py-2 text-sm ${pageNumber === currentPage ? 'border-[#16837d] bg-[#16837d] text-white' : 'border-[#c6e5e1] bg-white text-[#315f5e] hover:bg-[#f1faf8]'}`}>{pageNumber}</button>
            ))}
            <button disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)} aria-label="Next page" className="min-w-9 rounded-lg border border-[#c6e5e1] bg-white px-3 py-2 text-sm text-[#315f5e] hover:bg-[#f1faf8] disabled:opacity-40">&rsaquo;</button>
          </div>
        </div>
      </section>
      </main>
      <Dialog.Root open={requestId !== null} onOpenChange={open => { if (!open && !savingAction) closeRequest(); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content
            aria-describedby={undefined}
            onCloseAutoFocus={event => {
              event.preventDefault();
              const trigger = requestTriggerRef.current;
              (trigger?.isConnected ? trigger : searchRef.current)?.focus({ preventScroll: true });
              requestTriggerRef.current = null;
            }}
            className="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[850px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between bg-gradient-to-r from-[#117c72] to-[#05685f] px-5 py-3 text-white">
              <Dialog.Title className="text-[19px] font-semibold">Demo Request Details</Dialog.Title>
              <Dialog.Close disabled={savingAction} aria-label="Close demo request details" className="rounded-md p-1 text-white/90 transition hover:bg-white/15 hover:text-white"><X className="h-5 w-5" /></Dialog.Close>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto bg-white p-4 sm:p-5">
              {selected && String(selected.id) === requestId ? <div className="grid gap-4 sm:grid-cols-2">
                <section className={demoDetailCard}>
                  <h3 className={demoDetailHeading}>Clinic Information</h3>
                  <dl className={demoDetailList}>
                    <DemoDetailField label="Clinic Name">{selected.clinic}</DemoDetailField>
                    <DemoDetailField label="Contact Person">{selected.contact}</DemoDetailField>
                    <DemoDetailField label="Email">{selected.email}</DemoDetailField>
                    <DemoDetailField label="Phone Number">{selected.phone}</DemoDetailField>
                    {selected.address && <DemoDetailField label="Address">{selected.address}</DemoDetailField>}
                  </dl>
                </section>
                <section className={demoDetailCard}>
                  <h3 className={demoDetailHeading}>Demo Preferences</h3>
                  <dl className={demoDetailList}>
                    <DemoDetailField label="Preferred Date">{selected.preferredDate}</DemoDetailField>
                    <DemoDetailField label="Preferred Time (PHT)">{selected.preferredTime}</DemoDetailField>
                  </dl>
                </section>
                <section className={demoDetailCard + ' sm:col-span-2'}>
                  <h3 className={demoDetailHeading}>Request Information</h3>
                  <dl className={demoDetailList + ' [--demo-label-width:13rem]'}>
                    <DemoDetailField label="Submission Date">{selected.submitted}</DemoDetailField>
                    <DemoDetailField label="Questions / Specific Features"><span className="whitespace-pre-wrap">{selected.notes || 'No message provided.'}</span></DemoDetailField>
                    <DemoDetailField label="Privacy Acknowledgment">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${selected.privacyAcknowledged === true ? 'bg-[#e1f3ed] text-[#105f5a]' : 'bg-[#e8edf0] text-[#405569]'}`}>
                          {selected.privacyAcknowledged == null ? 'Not Recorded' : selected.privacyAcknowledged ? 'Acknowledged' : 'Declined'}
                        </span>
                        {selected.privacyAcknowledged == null && <span className="flex items-center gap-2 text-xs font-normal italic text-[#405569]">
                          <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
                          No privacy acknowledgment was captured for this request.
                        </span>}
                      </div>
                    </DemoDetailField>
                    <DemoDetailField label="Current Status"><span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${statusClass(selected.status)}`}>{selected.status}</span></DemoDetailField>
                  </dl>
                </section>
                <section className={demoDetailCard + ' sm:col-span-2'}>
                  <h3 className={demoDetailHeading}>Admin Actions</h3>
                  <div className="space-y-3 px-4 py-4">
                    <div className="flex flex-wrap gap-3">
                      {['New', 'Contacted', 'Scheduled'].includes(selected.status) && (
                        <button type="button" disabled={savingAction} aria-pressed={mode === 'contact'} onClick={() => changeMode('contact')}
                          className={demoActionButton + (mode === 'contact' ? demoActionPrimary : demoActionOutline)}>
                          <Phone aria-hidden="true" className="h-4 w-4" />Record Contact
                        </button>
                      )}
                      {['New', 'Contacted'].includes(selected.status) && (
                        <button type="button" disabled={savingAction} aria-pressed={mode === 'schedule'} onClick={() => changeMode('schedule')}
                          className={demoActionButton + (mode === 'contact' ? demoActionOutline : demoActionPrimary)}>
                          <CalendarDays aria-hidden="true" className="h-5 w-5" />Schedule Demo
                        </button>
                      )}
                      {mode === 'view' && ['Contacted', 'Scheduled'].includes(selected.status) && (
                        <button type="button" disabled={savingAction} onClick={() => updateStatus('Completed', selected.clinic + ' demo marked as Completed.')}
                          className={demoActionButton + demoActionOutline}>
                          <CheckCircle2 aria-hidden="true" className="h-4 w-4" />Mark Completed
                        </button>
                      )}
                      {['New', 'Contacted', 'Scheduled'].includes(selected.status) && (
                        <button type="button" disabled={savingAction} onClick={() => updateStatus('Cancelled', selected.clinic + ' demo request cancelled.')}
                          className={demoActionButton + ' border-[#cd202b] text-[#b51d26] hover:bg-[#fff1f1]'}>
                          <XCircle aria-hidden="true" className="h-4 w-4" />Cancel Request
                        </button>
                      )}
                    </div>
                    {mode !== 'view' && <DemoWorkflowForm mode={mode} key={mode} saving={savingAction} error={actionError} apiFetch={apiFetch} clinicId={selected.clinicId}
                      onBack={() => changeMode('view')} onSave={fields => void saveWorkflow(mode === 'contact' ? 'contacts' : 'schedule', fields)} />}
                    {mode === 'view' && actionError && <p role="alert" className="text-sm text-[#a22d28]">{actionError}</p>}
                    {mode === 'view' && actionMessage && <p role="status" className="text-sm text-[#174b75]">{actionMessage}</p>}
              {mode === 'view' && ['Completed', 'Cancelled'].includes(selected.status) && (
                editingStatus ? (
                  <div className="space-y-3 rounded-xl border border-[#d4e3d7] bg-[#f7fbf8] p-3">
                    <label className="block text-[15px] font-medium text-[#526B62]">
                      Request Status
                      <select
                        value={statusDraft}
                        onChange={event => setStatusDraft(event.target.value as DemoStatus)}
                        className="mt-1.5 w-full rounded-lg border border-[#d4e3d7] bg-white px-3 py-2.5 text-[13px] text-[#172b24] outline-none focus:border-[#087a59] focus:ring-2 focus:ring-[#087a59]/20"
                      >
                        {demoStatuses.map(status => <option key={status} value={status}>{status}</option>)}
                      </select>
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button disabled={savingAction} onClick={() => updateStatus(statusDraft, `Demo request status changed to ${statusDraft}.`, 'success', false)} className="rounded-full bg-[#087a59] px-4 py-2 text-[15px] font-semibold text-white transition hover:bg-[#065c44] disabled:opacity-50">Save Status</button>
                      <button onClick={() => { setStatusDraft(selected.status); setEditingStatus(false); }} className="rounded-full border border-[#078c63] bg-white px-4 py-2 text-[15px] font-semibold text-[#087a59] transition hover:bg-[#eff9f3]">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f3f8f5] px-3 py-2.5">
                    <p className="text-[15px] text-[#526B62]">
                      {selected.status === 'Cancelled'
                        ? 'This request was cancelled.'
                        : 'This request is completed.'}
                    </p>
                    <button onClick={() => { setStatusDraft(selected.status); setEditingStatus(true); }} className="rounded-full border border-[#078c63] bg-white px-4 py-2 text-[15px] font-semibold text-[#087a59] transition hover:bg-[#eff9f3]">Edit Status</button>
                  </div>
                )
              )}
                  </div>
                </section>
                {mode === 'view' && selected.schedule && (
                  <section className={demoDetailCard + ' sm:col-span-2'}>
                    <h3 className={demoDetailHeading}>Saved Demo Schedule</h3>
                    <dl className={demoDetailList}>
                      <DemoDetailField label="Mode">{selected.schedule.mode === 'online' ? 'Online (via video call)' : 'On-site (at clinic)'}</DemoDetailField>
                      <DemoDetailField label="Date and Time (PHT)">{displayClinicDate(selected.schedule.date)} · {displayDemoTime(selected.schedule.time)}</DemoDetailField>
                      <DemoDetailField label="Assigned Representative">{selected.schedule.representative}</DemoDetailField>
                      {selected.schedule.meeting_link && <DemoDetailField label="Meeting Link">{selected.schedule.meeting_link}</DemoDetailField>}
                      {selected.schedule.notes && <DemoDetailField label="Internal Notes"><span className="whitespace-pre-wrap">{selected.schedule.notes}</span></DemoDetailField>}
                      <DemoDetailField label="Notification Email">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{selected.schedule.notification === 'sent' ? 'Sent' : selected.schedule.notification === 'failed' ? 'Failed to send' : 'Sending'}</span>
                          {selected.status === 'Scheduled' && selected.schedule.notification === 'failed' && (
                            <button type="button" disabled={savingAction} className="text-[#0b5652] underline disabled:opacity-50"
                              onClick={() => void saveWorkflow('schedule/notification')}>Retry email</button>
                          )}
                        </div>
                      </DemoDetailField>
                      {selected.schedule.in_app_notified != null && <DemoDetailField label="In-App Notification">
                        {selected.schedule.in_app_notified ? 'Sent to clinic owner' : 'No clinic owner account matched'}
                      </DemoDetailField>}
                    </dl>
                  </section>
                )}
                {mode === 'view' && selected.contacts.length > 0 && (
                  <section className={demoDetailCard + ' sm:col-span-2'}>
                    <h3 className={demoDetailHeading}>Contact History</h3>
                    <ul className="divide-y divide-[#c6e5e1] px-4 text-sm">
                      {selected.contacts.map(contact => (
                        <li key={contact.id} className="space-y-1 py-3 text-[#32495a]">
                          <div className="flex flex-wrap justify-between gap-x-3">
                            <strong className="text-[#172735]">{contactMethods[contact.method]} · {contactOutcomes[contact.outcome]}</strong>
                            <span>{displayClinicDate(contact.created_at)}</span>
                          </div>
                          {contact.follow_up_date && <p>Follow up on {displayClinicDate(contact.follow_up_date)}</p>}
                          {contact.notes && <p className="whitespace-pre-wrap break-words">{contact.notes}</p>}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {mode === 'view' && ['New', 'Contacted', 'Scheduled'].includes(selected.status) && (
                  <aside className="mt-1 flex items-start gap-4 rounded-xl bg-gradient-to-r from-[#edf5fa] to-[#dfe9f8] px-4 py-3.5 text-[#173f50] sm:col-span-2">
                    <Info className="mt-1 h-5 w-5 shrink-0 text-[#0b5798]" aria-hidden="true" />
                    <div>
                      <h3 className="text-sm font-bold text-[#103a47]">Next Steps</h3>
                      <p className="text-sm">{selected.status === 'Scheduled'
                        ? 'Mark the request as completed after the demonstration.'
                        : 'Contact the clinic to discuss their needs and confirm a suitable demonstration schedule.'}</p>
                    </div>
                  </aside>
                )}
              </div> : <p role={detailError ? 'alert' : 'status'} className="px-1 py-4 text-sm text-[#315f5e]">{detailError || 'Loading demo request details…'}</p>}
            </div>
            <div className="flex shrink-0 justify-end border-t border-[#e1efed] bg-white px-5 py-3">
              <Dialog.Close disabled={savingAction} className="rounded-full border border-[#146f68] px-6 py-2 text-sm font-semibold text-[#105f5a] hover:bg-[#f1faf8]">Close</Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

export function Inbox() {
  type InboxMessage = {
    id: string;
    senderName: string;
    senderEmail: string;
    subject: string;
    audience: 'Pet Owner' | 'Veterinary Clinic' | 'Landing Page Visitor';
    body: string;
    createdAt: string;
    isRead: boolean;
  };
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState<'All' | 'Unread' | 'Clinics' | 'Pet Owners' | 'Visitors'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [reply, setReply] = useState('');
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [loadError, setLoadError] = useState('');
  const [replyError, setReplyError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    const loadMessages = async () => {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const response = await apiFetch('/api/messages', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Failed to load messages');
        const data = await response.json();
        if (controller.signal.aborted) return;
        const loadedMessages: InboxMessage[] = data.map((item: any) => ({
          id: String(item.id),
          senderName: item.sender_name || item.sender || 'Unknown',
          senderEmail: item.sender_email || item.email || '',
          subject: item.subject || 'Message',
          audience: item.audience === 'Landing Page Visitor' ? 'Landing Page Visitor'
            : item.audience === 'Pet Owner' || item.audience === 'pet_owner' ? 'Pet Owner' : 'Veterinary Clinic',
          body: item.body || item.message || '',
          createdAt: item.created_at || '',
          isRead: Boolean(item.is_read),
        }));
        setMessages(loadedMessages);
        setSelected(current => current || loadedMessages[0]?.id || '');
        setLoadError('');
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : 'Failed to load messages');
      } finally {
        loading = false;
      }
    };
    void loadMessages();
    const poll = window.setInterval(() => { void loadMessages(); }, 15000);
    return () => { controller.abort(); window.clearInterval(poll); };
  }, []);
  const visibleMessages = messages.filter(message => {
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch = !query || `${message.senderName} ${message.senderEmail} ${message.subject} ${message.body}`.toLowerCase().includes(query);
    const matchesFilter = filter === 'All'
      || (filter === 'Unread' && !message.isRead)
      || (filter === 'Clinics' && message.audience === 'Veterinary Clinic')
      || (filter === 'Pet Owners' && message.audience === 'Pet Owner')
      || (filter === 'Visitors' && message.audience === 'Landing Page Visitor');
    return matchesSearch && matchesFilter;
  });
  const activeMessage = visibleMessages.find(message => message.id === selected) || visibleMessages[0] || null;
  const formatMessageDate = (value: string, includeTime = false) => {
    if (!value) return 'Not provided';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString(undefined, includeTime
      ? { month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }
      : { month: 'numeric', day: 'numeric', year: 'numeric' });
  };
  const getInitials = (name: string) => name.split(/\s+/).map(word => word[0]).join('').slice(0, 2).toUpperCase() || 'UN';
  const sendReply = async () => {
    if (!reply.trim() || !activeMessage) return;
    setReplyError('');
    try {
      const response = await apiFetch(`/api/messages/${activeMessage.id}/replies`, {
        method: 'POST',
        body: JSON.stringify({ body: reply.trim() }),
      });
      if (!response.ok) throw new Error('Failed to send reply');
      setReply('');
    } catch (error) {
      setReplyError(error instanceof Error ? error.message : 'Failed to send reply');
    }
  };
  return (
    <div className="flex h-[calc(100vh-3.5rem)] min-h-[480px] flex-col overflow-hidden bg-gradient-to-br from-[#e5f4f1] via-[#f7fbfa] to-[#d7eee9] p-2 text-sm sm:p-3 lg:p-4">
      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(220px,38%)_minmax(0,1fr)] overflow-hidden rounded-2xl border border-[#c6e5e1] bg-white/95 shadow-[0_8px_28px_rgba(16,95,90,0.1)] backdrop-blur lg:grid-cols-[295px_minmax(0,1fr)] lg:grid-rows-1">
        <aside className="flex min-h-0 flex-col border-b border-[#c6e5e1] bg-white lg:border-b-0 lg:border-r">
          <div className="shrink-0 border-b border-[#e1efed] p-3">
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#16837d]" />
                <input
                  value={searchQuery}
                  onChange={event => setSearchQuery(event.target.value)}
                  className="h-10 w-full rounded-full border border-[#c6e5e1] bg-white px-9 text-xs text-[#173f40] outline-none placeholder:text-[#829e9b] focus:border-[#16837d] focus:ring-0"
                  placeholder="Search messages..."
                  aria-label="Search messages"
                />
              </div>
              <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e5f4f1] text-[#16837d]">
                <SlidersHorizontal className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 flex gap-1.5 overflow-x-auto pb-0.5">
              {(['All', 'Unread', 'Clinics', 'Pet Owners', 'Visitors'] as const).map(item => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setFilter(item)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-medium transition ${filter === item ? 'bg-[#16837d] text-white' : 'bg-[#e5f4f1] text-[#315f5e] hover:bg-[#d8eeea]'}`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {loadError ? (
              <p role="alert" className="px-3 py-6 text-center text-xs text-[#b42318]">{loadError}</p>
            ) : visibleMessages.length === 0 ? (
              <p className="px-3 py-8 text-center text-xs text-[#829e9b]">{messages.length ? 'No messages match your filters.' : 'No messages yet.'}</p>
            ) : visibleMessages.map(message => (
              <button
                key={message.id}
                type="button"
                onClick={() => setSelected(message.id)}
                className={`mb-1.5 flex w-full gap-3 rounded-xl p-3 text-left transition ${activeMessage?.id === message.id ? 'bg-[#e5f4f1]' : 'bg-white hover:bg-[#f1faf8]'}`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#36a99f] to-[#105f5a] text-[11px] font-semibold text-white">
                  {getInitials(message.senderName)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-[#173f40]">{message.senderName}</span>
                    <span className="shrink-0 text-[10px] text-[#16837d]">{formatMessageDate(message.createdAt)}</span>
                  </span>
                  <span className="mt-1 block truncate text-[11px] text-[#527b79]">{message.body || message.subject}</span>
                </span>
                {!message.isRead && <span className="mt-5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#16837d]" aria-label="Unread" />}
              </button>
            ))}
          </div>
        </aside>
        <section className="flex min-h-0 min-w-0 flex-col">
          {activeMessage ? (
            <>
              <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#c6e5e1] bg-white px-4 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#36a99f] to-[#105f5a] text-xs font-semibold text-white">
                    {getInitials(activeMessage.senderName)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#173f40]">{activeMessage.senderName}</p>
                    {activeMessage.senderEmail && <p className="truncate text-xs text-[#16837d]">{activeMessage.senderEmail}</p>}
                    <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#105f5a]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#8ebfb4]" />
                      {activeMessage.audience}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="max-w-[200px] truncate text-xs font-semibold text-[#173f40] sm:max-w-xs">{activeMessage.subject}</p>
                  <p className={`mt-1 text-[11px] ${activeMessage.isRead ? 'text-[#527b79]' : 'text-[#a16a08]'}`}>{activeMessage.isRead ? 'Read' : 'Unread'}</p>
                </div>
              </header>
              <div className="relative min-h-0 flex-1 overflow-y-auto bg-[radial-gradient(ellipse_at_9%_100%,rgba(229,244,241,0.8),transparent_36%),radial-gradient(ellipse_at_100%_82%,rgba(198,229,225,0.55),transparent_34%),linear-gradient(135deg,#ffffff_24%,#f7fbfa_100%)] p-4 sm:p-6">
                <div className="flex items-start gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#36a99f] to-[#105f5a] text-[10px] font-semibold text-white">
                    {getInitials(activeMessage.senderName)}
                  </span>
                  <div className="min-w-0">
                    <p className="mb-1.5 text-[11px] font-medium text-[#16837d]">
                      {formatMessageDate(activeMessage.createdAt, true)}
                    </p>
                    <div className="max-w-3xl rounded-2xl rounded-tl-md border border-[#c6e5e1] bg-[#e5f4f1] px-4 py-3 text-sm leading-6 text-[#173f40]">
                      {activeMessage.body}
                    </div>
                  </div>
                </div>
              </div>
              <form
                onSubmit={event => { event.preventDefault(); void sendReply(); }}
                className="shrink-0 border-t border-[#c6e5e1] bg-white p-3 sm:px-4 sm:py-3"
              >
                {replyError && <p role="alert" className="mb-2 text-xs text-[#b42318]">{replyError}</p>}
                <div className="flex items-center gap-2">
                  <input
                    value={reply}
                    onChange={event => setReply(event.target.value)}
                    className="h-12 min-w-0 flex-1 rounded-2xl border border-[#c6e5e1] bg-white px-4 text-xs text-[#173f40] outline-none placeholder:text-[#829e9b] focus:border-[#16837d] focus:ring-0"
                    placeholder={`Reply to ${activeMessage.senderName}...`}
                    aria-label={`Reply to ${activeMessage.senderName}`}
                  />
                  <button
                    type="submit"
                    disabled={!reply.trim()}
                    aria-label="Send message"
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#16837d] text-white transition hover:bg-[#105f5a] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Send className="h-5 w-5" />
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="flex min-h-0 flex-1 items-center justify-center bg-[radial-gradient(ellipse_at_9%_100%,rgba(229,244,241,0.8),transparent_36%),linear-gradient(135deg,#ffffff_24%,#f7fbfa_100%)] px-6 text-center text-sm text-[#829e9b]">
              Select a message to view the conversation.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) { return <div><p className="text-[11px] text-[#a9d6b7]">{label}</p><p className="text-xs font-semibold text-[#172b24] mt-1">{value}</p></div>; }
function ReferenceTablePage({ title: _title, columns, rows, stats = [] }: { title: string; columns: string[]; rows: string[][]; stats?: string[] }) { return <div className={shell}>{stats.length > 0 && <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{stats.map((stat) => <div className={`${card} p-4 text-sm font-semibold text-[#172b24]`} key={stat}>{stat}</div>)}</div>}<div className={`${card} overflow-x-auto`}><div className="flex items-center justify-between border-b border-[#d4e3d7] p-3"><div className="relative"><Search className="absolute left-2 top-2 h-3 w-3 text-[#a9d6b7]" /><input className="w-64 rounded-lg border border-[#d4e3d7] bg-[#fafbf8] py-1.5 pl-7 text-xs" placeholder="Search..." /></div><button className={`${button} bg-[#086b50] text-white`}><Plus className="mr-1 inline h-3 w-3" />New Application</button></div><table className="w-full text-left"><thead className="bg-[#e7f4ec]"> <tr>{columns.map((column) => <th className="px-3 py-2 text-[10px] font-semibold text-[#526B62]" key={column}>{column}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr className="border-t border-[#e3ecfb]" key={rowIndex}>{row.map((cell, cellIndex) => <td className="px-3 py-3 text-[11px] text-[#526B62]" key={cellIndex}>{cellIndex === row.length - 1 ? <span className="rounded-full bg-[#e7f4ec] px-2 py-1 text-[#086b50]">{cell}</span> : cell}</td>)}</tr>)}</tbody></table></div></div>; }
