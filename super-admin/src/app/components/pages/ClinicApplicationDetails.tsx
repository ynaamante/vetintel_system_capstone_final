import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';

export type ApplicationReviewStatus = 'pending' | 'under_review' | 'needs_information' | 'approved' | 'rejected';

export const reviewStatusLabels: Record<ApplicationReviewStatus, string> = {
  pending: 'Pending', under_review: 'Under Review', needs_information: 'Needs Information', approved: 'Approved', rejected: 'Rejected',
};

export type ClinicApplication = {
  status?: ApplicationReviewStatus;
  clinicName?: string;
  clinicEmail?: string;
  clinicPhone?: string;
  clinicAddress?: string;
  ownerName?: string;
  ownerEmail?: string;
  ownerPhone?: string;
  applicantRole?: string | null;
  addressParts?: { street?: string; barangay?: string; municipality?: string; province?: string };
  staffCount?: number | null;
  notes?: string;
  reviewReason?: string;
  applicantResponse?: string;
  previousSelection?: { staffCount?: number | null };
  revisedAt?: string;
  revisionChanges?: { label: string; previous: string | number | null; current: string | number | null }[];
  administrator?: { name: string; email: string };
};

type ApplicationDetail = {
  id: number;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  status: string;
  applicationStatus: ApplicationReviewStatus;
  metadata: { application: ClinicApplication };
  accountDelivery?: { email: string; emailSent: boolean; temporaryPassword?: string; reason?: string };
  informationDelivery?: { email: string; sent: boolean; reason?: string };
};

export async function applicationRequest<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const token = localStorage.getItem('vetintel_token');
  const response = await fetch(path, {
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    signal,
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'Unable to load or update the application.');
  return data;
}

const inputClass = 'w-full rounded-lg border border-[#b9dcd6] bg-white px-3 py-2 text-sm text-[#173f40]';
const secondaryButton = 'rounded-lg border border-[#16837d] bg-white px-3 py-2 text-sm font-semibold text-[#126d66] hover:bg-[#edf7f5] disabled:opacity-50';
const primaryButton = 'rounded-lg bg-[#126d66] px-3 py-2 text-sm font-semibold text-white hover:bg-[#105f5a] disabled:opacity-50';

function Fields({ items }: { items: [string, string | number | null | undefined][] }) {
  return <dl className="mt-2 divide-y divide-[#e1efed]">
    {items.map(([label, value]) => <div key={label} className="grid grid-cols-[minmax(0,4fr)_minmax(0,5fr)] gap-3 py-1.5 text-sm">
      <dt className="text-[#526b62]">{label}</dt>
      <dd className="m-0 break-words font-medium text-[#173f40]">{value ?? '—'}</dd>
    </div>)}
  </dl>;
}

export default function ClinicApplicationDetails({ id, name, submitted, onClose, onUpdated }: {
  id: number; name: string; submitted: string; onClose: () => void; onUpdated: (status: ApplicationReviewStatus, application: ClinicApplication, clinicStatus: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<ApplicationDetail | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<'request_information' | 'reject' | 'approve' | null>(null);
  const [reason, setReason] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [authorityConfirmed, setAuthorityConfirmed] = useState(false);
  const [notice, setNotice] = useState('');
  const [delivery, setDelivery] = useState<ApplicationDetail['accountDelivery']>();

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const request = new AbortController();
    applicationRequest<ApplicationDetail>('/api/clinic-applications/' + id, undefined, request.signal)
      .then(result => {
        if (!request.signal.aborted) {
          setDetail(result);
          onUpdated(result.applicationStatus, result.metadata.application, result.status);
        }
      }).catch(error => { if (!request.signal.aborted) setError(error.message); });
    return () => request.abort();
  }, [id]);

  const application = detail?.metadata.application;
  const status = detail?.applicationStatus;
  const pending = status === 'pending';
  const canReview = pending || status === 'under_review' || status === 'needs_information';

  function pickAction(action: NonNullable<typeof mode>) {
    if (action === 'approve' && application?.applicantRole === 'Clinic Owner') {
      setAdminName(application.ownerName || '');
      setAdminEmail(application.ownerEmail || '');
    } else {
      setAdminName('');
      setAdminEmail('');
    }
    setAuthorityConfirmed(false);
    setMode(action);
    setReason('');
    setError('');
    setNotice('');
  }

  async function update(action: 'start_review' | NonNullable<typeof mode>, event?: FormEvent) {
    event?.preventDefault();
    if (saving || !detail) return;
    setSaving(true);
    setError('');
    try {
      const base = '/api/clinic-applications/' + id;
      const result = await applicationRequest<ApplicationDetail>(
        base + (action === 'approve' ? '/approve' : '/review'),
        action === 'approve'
          ? { administratorName: adminName, administratorEmail: adminEmail, authorityConfirmed }
          : { action, reason },
      );
      setDetail({ ...detail, ...result });
      onUpdated(result.applicationStatus, result.metadata.application, result.status);
      setMode(null);
      setDelivery(result.accountDelivery);
      if (action === 'request_information') {
        const information = result.informationDelivery;
        if (!information) {
          setNotice('The request was saved, but the server returned no email status. Restart the backend with the latest code before retrying.');
        } else if (information.sent) {
          setNotice(`The information request and secure edit link were sent to ${information.email}.`);
        } else {
          setNotice(`The information request was saved, but the email could not be sent. ${information.reason || 'The mail provider did not confirm acceptance.'}`);
        }
      } else if (action === 'approve') {
        setNotice('Application approved. The clinic is now under Active Clinics → Pending Activation.');
      } else {
        setNotice(action === 'reject' ? 'Application rejected and the reason recorded.' : 'Application moved to Under Review.');
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to update the application.');
    } finally {
      setSaving(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="clinic-application-title"
    className="m-auto max-h-[calc(100dvh_-_2rem)] w-[min(760px,calc(100%_-_2rem))] max-w-none overflow-auto rounded-xl border border-[#c6e5e1] bg-white p-0 text-[#173f40] shadow-xl backdrop:bg-[#173f40]/60"
    onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
    <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[#c6e5e1] bg-[#e5f4f1] px-5 py-4">
      <div><h2 id="clinic-application-title" className="text-xl font-bold">Application Details</h2>
        <p className="mt-1 text-sm text-[#526b62]">{application?.clinicName || name} · Submitted {submitted}</p></div>
      <div className="flex items-center gap-3">
        {status && <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold">{reviewStatusLabels[status]}</span>}
        <button type="button" aria-label="Close application details" disabled={saving} onClick={onClose} className="rounded-md p-1.5 hover:bg-white"><X className="h-5 w-5" /></button>
      </div>
    </header>

    <div className="divide-y divide-[#d9e9e7] px-5">
      {!detail && !error && <p role="status" className="py-6 text-sm">Loading application details…</p>}
      {detail && application && <>
        <section className="py-3">
          <h3 className="font-bold">Clinic Information</h3>
          <Fields items={[
            ['Clinic Name', application.clinicName || detail.name],
            ['Clinic Email', application.clinicEmail || detail.email],
            ['Clinic Contact Number', application.clinicPhone || detail.phone],
            ...(application.addressParts ? [
              ['Street / Building', application.addressParts.street],
              ['Barangay', application.addressParts.barangay],
              ['Municipality / City', application.addressParts.municipality],
              ['Province', application.addressParts.province],
            ] as [string, string | undefined][] : [['Address on File', application.clinicAddress || detail.address]] as [string, string | undefined][]),
            ['Estimated Staff Accounts', application.staffCount],
          ]} />
        </section>
        <section className="py-3">
          <h3 className="font-bold">Applicant Information</h3>
          <Fields items={[
            ['Full Name', application.ownerName], ['Email Address', application.ownerEmail],
            ['Contact Number', application.ownerPhone], ['Position / Role', application.applicantRole],
          ]} />
        </section>
        <section className="space-y-3 py-3">
          <h3 className="font-bold">Application Review</h3>
          {canReview && !application.applicantRole && <p className="text-sm text-[#705000]">The applicant position is missing. Request information to confirm their role.</p>}
          {application.notes && <p className="whitespace-pre-wrap break-words text-sm">{application.notes}</p>}
          {application.reviewReason && <p className="whitespace-pre-wrap break-words text-sm"><strong>{status === 'rejected' ? 'Rejection reason' : 'Information requested'}</strong><br />{application.reviewReason}</p>}
          {application.applicantResponse && <p className="whitespace-pre-wrap break-words text-sm"><strong>Applicant response</strong><br />{application.applicantResponse}</p>}
          {application.previousSelection && <p className="text-sm text-[#526b62]">Previous staff estimate: {application.previousSelection.staffCount ?? '—'}</p>}
          {application.revisedAt && <div className="rounded-lg bg-[#edf7f5] p-2.5 text-sm">
            <strong>Applicant revision received</strong>
            {application.revisionChanges?.length ? <ul className="mt-1 list-disc space-y-1 break-words pl-5">
              {application.revisionChanges.map(change => <li key={change.label}>
                <strong>{change.label}</strong> {change.previous ?? '—'} → {change.current ?? '—'}
              </li>)}
            </ul> : application.revisionChanges && <p>No application fields changed.</p>}
          </div>}
          {application.administrator && <p className="break-words text-sm">Designated administrator: {application.administrator.name} · {application.administrator.email}</p>}
          {detail.status === 'pending_activation' && <Link to="/active-clinics?status=pending_activation" className="text-sm font-semibold text-[#126d66] underline">Open Pending Activation</Link>}
          {notice && <p role="status" className="rounded-lg bg-[#edf7f5] p-2.5 text-sm">{notice}</p>}
          {delivery && <div className="space-y-1 rounded-lg bg-[#edf7f5] p-2.5 text-sm">
            <p>{delivery.emailSent ? 'Setup credentials were sent to ' : 'Setup email could not be delivered to '}{delivery.email}.</p>
            {!delivery.emailSent && delivery.reason && <p>{delivery.reason}</p>}
            {delivery.temporaryPassword && <p>Temporary password for secure delivery: <code>{delivery.temporaryPassword}</code></p>}
          </div>}
          {mode && <form className="space-y-3 rounded-lg border border-[#c6e5e1] p-3" onSubmit={event => void update(mode, event)}>
            <h4 className="font-semibold">{mode === 'approve' ? 'Review Approval' : mode === 'reject' ? 'Reject Application' : 'Request Information'}</h4>
            {mode === 'approve' ? <>
              <p className="text-sm text-[#526b62]">Confirm who is authorized to administer the clinic account. Approval moves the clinic to Pending Activation.</p>
              <label className="block text-sm font-medium">Administrator Full Name<input className={inputClass} value={adminName} maxLength={160} required onChange={event => setAdminName(event.target.value)} /></label>
              <label className="block text-sm font-medium">Administrator Email<input className={inputClass} type="email" value={adminEmail} maxLength={254} required onChange={event => setAdminEmail(event.target.value)} /></label>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={authorityConfirmed} onChange={event => setAuthorityConfirmed(event.target.checked)} /> I reviewed the applicant’s position and confirmed this administrator is authorized by the clinic.</label>
            </> : <label className="block text-sm font-medium">{mode === 'reject' ? 'Reason for rejection' : 'Information needed from the applicant'}
              <textarea className={inputClass} rows={3} value={reason} maxLength={2000} required onChange={event => setReason(event.target.value)} /></label>}
            {mode === 'request_information' && <p className="break-words text-sm text-[#526b62]">These instructions and a secure edit link will be emailed to {application.ownerEmail}.</p>}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={primaryButton} disabled={saving}>{saving ? 'Saving…' : mode === 'approve' ? 'Approve and Create Setup Account' : mode === 'reject' ? 'Record Rejection' : 'Send Information Request'}</button>
              <button type="button" className={secondaryButton} disabled={saving} onClick={() => setMode(null)}>Cancel</button>
            </div>
          </form>}
          {canReview && !mode && <div className="flex flex-wrap gap-2">
            {(pending || status === 'needs_information') && <button type="button" className={secondaryButton} disabled={saving} onClick={() => void update('start_review')}>{pending ? 'Start Review' : 'Resume Review'}</button>}
            <button type="button" className={secondaryButton} disabled={saving} onClick={() => pickAction('request_information')}>Request Information</button>
            <button type="button" className={secondaryButton} disabled={saving} onClick={() => pickAction('reject')}>Reject Application</button>
            <button type="button" className={primaryButton} disabled={saving || status === 'needs_information' || !application.applicantRole} onClick={() => pickAction('approve')}>Review Approval</button>
          </div>}
        </section>
      </>}
      {error && <p role="alert" className="py-3 text-sm text-[#a22d28]">{error}</p>}
    </div>
  </dialog>;
}

