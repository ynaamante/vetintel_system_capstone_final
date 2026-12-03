import { useEffect, useState } from 'react';
import { applicationRequest } from './ClinicApplicationDetails';

type ActivationDetails = {
  setupReady: boolean;
  metadata: { application: { administrator?: { name: string; email: string } } };
};

export default function ClinicActivationForm({ clinicId, onActivated }: { clinicId: number; onActivated: () => void }) {
  const [detail, setDetail] = useState<ActivationDetails>();
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const path = '/api/clinic-applications/' + clinicId;

  useEffect(() => {
    const request = new AbortController();
    setError('');
    setDetail(undefined);
    applicationRequest<ActivationDetails>(path, undefined, request.signal).then(setDetail)
      .catch(error => { if (!request.signal.aborted) setError(error.message); });
    return () => request.abort();
  }, [path, refresh]);

  return <section className="space-y-3 rounded-xl border border-[#c6e5e1] bg-white p-4 text-sm text-[#173f40]">
    <h3 className="font-bold">Clinic Activation</h3>
    {!detail && !error && <p role="status">Checking the clinic’s setup status…</p>}
    {detail && <>
      <p><strong>Designated administrator:</strong> {detail.metadata.application.administrator?.name || '—'} · {detail.metadata.application.administrator?.email || '—'}</p>
      <p><strong>Account setup:</strong> {detail.setupReady ? 'Complete' : 'Waiting for the administrator to set their password.'}</p>
      {detail.setupReady && <form className="space-y-3" onSubmit={async event => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        setError('');
        try {
          await applicationRequest(path + '/activate', {});
          onActivated();
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Unable to activate the clinic.');
        } finally {
          setSaving(false);
        }
      }}>
        <button disabled={saving} className="rounded-lg bg-[#126d66] px-4 py-2 font-semibold text-white disabled:opacity-50">{saving ? 'Activating…' : 'Activate Clinic'}</button>
      </form>}
    </>}
    {error && <p role="alert" className="text-[#a22d28]">{error}</p>}
    {(!detail?.setupReady || error) && <button type="button" onClick={() => setRefresh(value => value + 1)} className="rounded-lg border border-[#16837d] px-3 py-2 font-semibold text-[#126d66]">Refresh Setup Status</button>}
  </section>;
}

