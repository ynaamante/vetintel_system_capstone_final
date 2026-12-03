import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { CalendarDays, Info, Phone } from 'lucide-react';

export const contactMethods = { phone: 'Phone Call', email: 'Email', video: 'Video Call', in_person: 'In Person' };
export const contactOutcomes = { reached: 'Reached Clinic', follow_up_needed: 'Follow-up Needed', no_response: 'No Response', not_interested: 'Not Interested' };

export type DemoContactRecord = {
  id: number;
  method: keyof typeof contactMethods;
  outcome: keyof typeof contactOutcomes;
  follow_up_date: string | null;
  notes: string | null;
  created_at: string;
};

export type DemoSchedule = {
  mode: 'online' | 'on_site';
  date: string;
  time: string;
  representative: string;
  meeting_link: string | null;
  notes: string | null;
  notification: 'sending' | 'sent' | 'failed';
  in_app_notified?: boolean;
};

type ClinicOwner = { id: number; clinic_id: number; clinic_name: string; name: string; email: string | null };

type Props = {
  mode: 'contact' | 'schedule';
  saving: boolean;
  error: string;
  apiFetch: (path: string, options?: RequestInit) => Promise<Response>;
  clinicId?: number | null;
  onBack: () => void;
  onSave: (fields: Record<string, string | number>) => void;
};

const labelClass = 'block text-sm font-semibold text-[#203b4c]';
const fieldClass = 'mt-1 block w-full min-w-0 rounded-md border border-[#91a5b7] bg-white px-3 py-2 text-sm font-normal text-[#172735] focus:border-[#00786f] focus:outline-none focus:ring-1 focus:ring-[#00786f]';
const actionClass = 'rounded-full border px-5 py-2 text-sm font-semibold disabled:opacity-50';
const required = <span aria-hidden="true" className="text-[#b51d26]">*</span>;

export function DemoWorkflowForm({ mode, saving, error, apiFetch, clinicId, onBack, onSave }: Props) {
  const scheduling = mode === 'schedule';
  const [outcome, setOutcome] = useState('follow_up_needed');
  const [demoMode, setDemoMode] = useState<'online' | 'on_site'>('online');
  const [representatives, setRepresentatives] = useState<{ id: number; name: string }[] | null>(null);
  const [representativesError, setRepresentativesError] = useState(false);
  const [clinicOwners, setClinicOwners] = useState<ClinicOwner[]>([]);
  const [clinicOwnersError, setClinicOwnersError] = useState(false);

  useEffect(() => {
    if (!scheduling) return;
    const controller = new AbortController();
    apiFetch('/api/demo-requests/representatives', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Could not load representatives.');
        return response.json();
      })
      .then(data => { if (!controller.signal.aborted) setRepresentatives(data); })
      .catch(() => { if (!controller.signal.aborted) setRepresentativesError(true); });
    apiFetch('/api/demo-requests/clinic-owners', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Could not load clinic owners.');
        return response.json();
      })
      .then(data => { if (!controller.signal.aborted) setClinicOwners(data); })
      .catch(() => { if (!controller.signal.aborted) setClinicOwnersError(true); });
    return () => controller.abort();
  }, [scheduling, apiFetch]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const { clinic_owner_id, ...values } = Object.fromEntries([...fields].map(([key, value]) => [key, String(value)]));
    onSave(scheduling ? {
      ...values, representative_id: Number(values.representative_id),
      ...(clinic_owner_id ? { clinic_owner_id: Number(clinic_owner_id) } : {}),
    } : values);
  }

  return (
    <form onSubmit={submit} className="overflow-hidden rounded-xl border border-[#c6e5e1] bg-white">
      <h4 className="flex items-center gap-2.5 border-b border-[#c6e5e1] bg-[#e0f0ee] px-4 py-2 text-sm font-bold text-[#103a47]">
        {scheduling ? <CalendarDays aria-hidden="true" className="h-4 w-4" /> : <Phone aria-hidden="true" className="h-4 w-4" />}
        {scheduling ? 'Schedule Demo' : 'Record Contact'}
      </h4>
      <fieldset disabled={saving} className="grid gap-x-6 gap-y-3 px-4 py-3 sm:grid-cols-2">
        {scheduling ? <>
          <fieldset className="sm:col-span-2">
            <legend className={labelClass}>Demo Mode {required}</legend>
            <div className="mt-1 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#172735]">
              <label className="flex items-center gap-2"><input type="radio" name="mode" value="online" checked={demoMode === 'online'} onChange={() => setDemoMode('online')} required />Online (via video call)</label>
              <label className="flex items-center gap-2"><input type="radio" name="mode" value="on_site" checked={demoMode === 'on_site'} onChange={() => setDemoMode('on_site')} />On-site (at clinic)</label>
            </div>
          </fieldset>
          <label className={labelClass}>Demo Date {required}<input className={fieldClass} type="date" name="date" required /></label>
          <label className={labelClass}>Demo Time (PHT) {required}<input className={fieldClass} type="time" name="time" required /></label>
          <label className={labelClass}>Assigned Representative {required}
            <select className={fieldClass} name="representative_id" defaultValue="" required disabled={!representatives?.length}>
              <option value="">{representativesError ? 'Could not load representatives' : !representatives ? 'Loading representatives…' : representatives.length ? 'Select a representative' : 'No representatives available'}</option>
              {representatives?.map(representative => <option key={representative.id} value={representative.id}>{representative.name}</option>)}
            </select>
          </label>
          {demoMode === 'online' && <label className={labelClass}>Meeting Link {required}
            <input className={fieldClass} type="url" name="meeting_link" placeholder="https://meet.google.com/…" maxLength={2048} required />
          </label>}
          <label className={labelClass + ' sm:col-span-2'}>Clinic Owner for In-App Notification
            <select className={fieldClass} name="clinic_owner_id" defaultValue="" aria-describedby="demo-recipient-help">
              <option value="">Match the request email to a clinic owner account</option>
              {clinicOwners.filter(owner => clinicId == null || owner.clinic_id === clinicId).map(owner => (
                <option key={owner.id} value={owner.id}>
                  {owner.clinic_name} · {owner.name}{owner.email ? ' · ' + owner.email : ''}
                </option>
              ))}
            </select>
            <span id="demo-recipient-help" className="mt-1 block text-xs font-normal text-[#526B62]">
              {clinicOwnersError ? 'Could not load clinic owner accounts. Email matching is still available.'
                : 'Select the owner account if it uses a different email. Guests receive the schedule by email.'}
            </span>
          </label>
        </> : <>
          <label className={labelClass}>Contact Method {required}
            <select className={fieldClass} name="method" defaultValue="" required>
              <option value="">Select a method</option>
              {Object.entries(contactMethods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className={labelClass}>Contact Outcome {required}
            <select className={fieldClass} name="outcome" value={outcome} onChange={event => setOutcome(event.target.value)} required>
              {Object.entries(contactOutcomes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className={labelClass}>Follow-up Date {outcome === 'follow_up_needed' ? required : '(Optional)'}
            <input className={fieldClass} type="date" name="follow_up_date" required={outcome === 'follow_up_needed'} />
          </label>
        </>}
        <label className={labelClass + ' sm:col-span-2'}>{scheduling ? 'Internal Notes (Optional)' : 'Contact Notes (Optional)'}
          <textarea className={fieldClass} name="notes" maxLength={2000} rows={2}
            placeholder={scheduling ? 'Add preparation details or an agenda for the demo…' : 'Summarize the conversation, key points, and next steps…'} />
        </label>
      </fieldset>
      <div className="space-y-3 px-4 pb-3">
        <p className="flex items-start gap-2 rounded-lg bg-[#e5effc] px-3 py-2 text-xs text-[#174b75]">
          <Info aria-hidden="true" className="h-4 w-4 shrink-0" />
          {scheduling
            ? 'The clinic will be emailed the confirmed date, time, and meeting details.'
            : 'This updates the request’s contact history. Scheduling is handled separately.'}
        </p>
        {error && <p role="alert" className="text-sm text-[#a22d28]">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={saving} onClick={onBack} className={actionClass + ' border-[#146f68] text-[#0b5652]'}>Back</button>
          <button type="submit" disabled={saving || (scheduling && !representatives?.length)} className={actionClass + ' border-[#00786f] bg-[#00786f] text-white'}>
            {saving ? (scheduling ? 'Scheduling…' : 'Saving…') : scheduling ? 'Confirm & Notify Clinic' : 'Save Contact Record'}
          </button>
        </div>
      </div>
    </form>
  );
}
