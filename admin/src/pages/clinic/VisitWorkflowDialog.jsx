import { apiFetch as fetch } from '../../utils/apiFetch.js';
import ServiceInventorySummary from '../../components/ServiceInventorySummary';
import { useEffect, useRef, useState } from 'react';
import StatusIndicator from '../../components/StatusIndicator';
import RecordDetailSection from '../../components/RecordDetailSection';
import { formatDateTimeText } from '../../utils/dateFormatting';
import { Icons } from '../../icons';
import '../receptionist/appointmentWorkflow.css';
const api=(import.meta.env.VITE_API_URL||'http://localhost:3000/api').replace(/\/+$/,'');
export async function visitRequest(user,id,body){
  const response=await fetch(`${api}/clinic-records/appointments/${id}/visit-workflow`,{
    method:body?'POST':'GET',headers:{Authorization:`Bearer ${user.token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),
  });
  const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Unable to update the visit.');return result;
}
export default function VisitWorkflowDialog({user,appointmentId,onClose,onChanged,onVaccinations,onPatient,onBilling}){
  const dialog=useRef(null), requestVersion=useRef(0);
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[catalogId,setCatalogId]=useState('');
  const load=async()=>{const version=++requestVersion.current;try{const result=await visitRequest(user,appointmentId);if(requestVersion.current!==version)return;setData(result);setCatalogId(current=>current||String(result.visit.notes?.service_catalog_item_id||''));setError('');}catch(error){if(requestVersion.current===version)setError(error.message);}};
  useEffect(()=>{const previous=document.activeElement;dialog.current?.showModal();load();const refresh=()=>{if(!document.hidden)load();};const timer=window.setInterval(refresh,15000);window.addEventListener('focus',refresh);return()=>{requestVersion.current++;window.clearInterval(timer);window.removeEventListener('focus',refresh);previous?.focus();};},[appointmentId,user.token]);
  const act=async action=>{setBusy(true);setError('');try{await visitRequest(user,appointmentId,{action,catalog_item_id:catalogId});window.dispatchEvent(new Event('vetintel:appointment-updated'));window.dispatchEvent(new Event('vetintel:billing-updated'));onChanged?.();await load();}catch(error){setError(error.message);}finally{setBusy(false);}};
  const visit=data?.visit,active=visit?.consultation_status==='in_progress',ended=visit?.consultation_status==='completed';
  const service=data?.catalog.find(item=>String(item.id)===catalogId);
  const invoice=data?.invoices[0];
  const vaccinesReady=!!data?.vaccinations.length&&data.vaccinations.every(v=>v.status!=='scheduled'&&v.verified);
  const vaccinationVisit=/vaccin|rabies/i.test(visit?.reason||'')||service?.item_type==='vaccination';
  const assigned=visit&&!visit.practitioner_id||Number(visit?.practitioner_id)===Number(user.id);
  const status = active ? 'in_consultation' : ended ? 'completed' : visit?.status;
  const duration = visit?.started_at
    ? Math.max(0, Math.floor((new Date(visit.completed_at || Date.now()) - new Date(visit.started_at)) / 60000))
    : null;

  return <dialog ref={dialog}
    className="clinic-record-details-modal clinic-appointment-details clinic-visit-workflow-dialog"
    aria-labelledby="clinic-visit-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <button type="button" className="clinic-visit-details-close" aria-label="Close visit details" disabled={busy} onClick={onClose}>{Icons.close}</button>
    <header className="clinic-record-details-header">
      <div className="clinic-appointment-details-heading"><h2 id="clinic-visit-title">Visit &amp; Check-up Details</h2></div>
    </header>
    <div className="record-details-content">
      {error && <p role="alert" className="reception-action-error">{error}</p>}
      {!data && !error && <p role="status">Loading visit...</p>}
      {visit && <>
        <div className="record-details-profile record-details-owner-profile">
          <div className="record-details-avatar" aria-hidden="true">{visit.pet?.trim().charAt(0).toUpperCase() || '?'}</div>
          <div>
            <h3>{visit.pet || 'Patient not recorded'}</h3>
            <p>{visit.reason || 'Check-up'} &middot; {visit.owner || 'Owner not recorded'}</p>
            <span>{formatDateTimeText(visit.start_time, 'en-US', 'Date not recorded')} &middot; {visit.veterinarian || 'No veterinarian assigned'}</span>
          </div>
        </div>
        <RecordDetailSection title="Visit Details" items={[
          ['Appointment ID', visit.id],
          ['Appointment type', visit.reason],
          ['Date & time', formatDateTimeText(visit.start_time, 'en-US', 'Not recorded')],
          ['Status', <StatusIndicator status={status} />],
          ['Veterinarian', visit.veterinarian || 'Unassigned'],
        ]} />
        <RecordDetailSection title="Service & Pricing" items={[
          ['Service', service?.name || visit.reason],
          ['Clinic price', service ? '₱' + Number(service.unit_price).toFixed(2) : 'Select the clinic service when completing the visit.'],
        ]} />
        <RecordDetailSection title="Related Records">
          <div className="clinic-visit-section-actions">
            <button type="button" onClick={() => onVaccinations(visit)}>Vaccinations ({data.vaccinations.length})</button>
            <button type="button" onClick={() => onPatient(visit)}>View Patient Records</button>
          </div>
          {data.vaccinations.length > 0 && <div className="lab-results-table-wrap">
            <table className="lab-results-table">
              <thead><tr><th>Vaccine</th><th>Administration</th><th>Verification</th></tr></thead>
              <tbody>{data.vaccinations.map(vaccine => <tr key={vaccine.id}>
                <td>{vaccine.vaccine_name}</td>
                <td><StatusIndicator status={vaccine.status} /></td>
                <td><StatusIndicator status={vaccine.verified ? 'verified' : 'pending'} label={vaccine.verified ? 'Verified' : 'Not verified'} /></td>
              </tr>)}</tbody>
            </table>
          </div>}
        </RecordDetailSection>
        <RecordDetailSection title="Consultation Status" items={[
          ['Started at', formatDateTimeText(visit.started_at, 'en-US', 'Not started')],
          ['Duration', duration === null ? null : duration + ' min'],
          ['Ended at', formatDateTimeText(visit.completed_at, 'en-US', 'Not ended')],
        ]}>
          {active && vaccinationVisit && !vaccinesReady && <p className="clinic-visit-section-note">Administer and verify the vaccinations before ending consultation.</p>}
          <div className="clinic-visit-section-actions">
            <button type="button" className="is-save" disabled={busy || !assigned || active || ended || !['scheduled','checked_in','in_consultation'].includes(visit.status)} onClick={() => act('start')}>Start Consultation</button>
            <button type="button" className="is-save" disabled={busy || !assigned || !active || (vaccinationVisit && !vaccinesReady)} onClick={() => act('end')}>End Consultation</button>
          </div>
        </RecordDetailSection>
        {ended && <RecordDetailSection title="Complete Service">
          <div className="clinic-visit-completion">
            {invoice ? <>
              <p>Invoice #{invoice.id} &middot; ₱{Number(invoice.total).toFixed(2)}{invoice.metadata?.sent_to_reception ? ' (Sent to reception)' : ''}</p>
              <button type="button" className="is-save" onClick={() => onBilling(invoice.id)}>View Billing</button>
            </> : <>
              <p>Confirm the service was performed and send its charge to reception for payment.</p>
              {vaccinationVisit && !vaccinesReady && <p role="status">All vaccinations for this visit must be administered and verified before billing.</p>}
              <label>Service to bill
                <select value={catalogId} onChange={event => setCatalogId(event.target.value)}>
                  <option value="">Select clinic service</option>
                  {data.catalog.map(item => <option key={item.id} value={item.id}>{item.name} &middot; ₱{Number(item.unit_price).toFixed(2)}</option>)}
                </select>
              </label>
              {service && <div><strong>Linked inventory</strong><ServiceInventorySummary service={service} /></div>}
              <button type="button" className="is-save" disabled={busy || !assigned || !service || (vaccinationVisit && !vaccinesReady)} onClick={() => act('complete_service')}>{busy ? 'Saving...' : 'Confirm Service Completed'}</button>
            </>}
          </div>
        </RecordDetailSection>}
      </>}
    </div>
    <div className="clinic-appointment-details-footer">
      <button type="button" className="lab-audit-close-button" disabled={busy} onClick={onClose}>Close</button>
    </div>
  </dialog>;
}
