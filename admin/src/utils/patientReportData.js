import { apiFetch } from './apiFetch';
import { formatDateText } from './dateFormatting';
import { dateFilterValue, dateInRange } from './dateFilters';
import { hasAction } from './permissionUtils';

export const reportSections = [
  { key: 'profile', title: 'Patient and Owner Information' },
  { key: 'history', title: 'Medical History', permissions: ['View Medical History'] },
  { key: 'visits', title: 'Visits and Check-ups', shortTitle: 'Visits', permissions: ['View Appointments', 'View Own Schedule', 'Manage Follow-ups'] },
  { key: 'diagnoses', title: 'Diagnoses', permissions: ['View Diagnoses'] },
  { key: 'vaccinations', title: 'Vaccinations', permissions: ['View Vaccinations'] },
  { key: 'labs', title: 'Lab Results', permissions: ['View Laboratory Results'] },
  { key: 'medications', title: 'Medications', permissions: ['View Treatment Plans'] },
  { key: 'plans', title: 'Treatment Plans', permissions: ['View Treatment Plans'] },
  { key: 'documents', title: 'Files and Documents', permissions: ['View Medical History'] },
  { key: 'admissions', title: 'Admissions', permissions: ['View Inpatient Care'] },
];

export const reportRanges = [
  ['all', 'All Records'],
  ['30', 'Past 30 Days'],
  ['365', 'Past Year'],
];

const list = value => Array.isArray(value) ? value : [];
const fields = pairs => pairs.filter(([, value]) => value !== undefined && value !== null && String(value).trim());
const valueList = values => values.filter(Boolean).join(' · ');
export const reportDate = value => formatDateText(dateFilterValue(value), undefined, '');
const dateText = reportDate;
export const reportStatus = value => String(value || '').replace(/[-_]/g, ' ').replace(/\b[a-z]/g, char => char.toUpperCase());

function entry(id, title, date, subtitle, status, details = [], notes = []) {
  return { id: String(id), title, date, subtitle, status: reportStatus(status), details: fields(details), notes: fields(notes) };
}

function parseNotes(value) {
  if (typeof value !== 'string') return value || {};
  try { return JSON.parse(value) || {}; }
  catch { return { internal_notes: value }; }
}

function sortByDate(first, second) {
  return (Date.parse(second.date) || 0) - (Date.parse(first.date) || 0);
}

export function inReportRange(row, range, now = new Date()) {
  if (range === 'all' || row.undated) return true;
  const end = dateFilterValue(now);
  const start = new Date(end + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - Number(range));
  return dateInRange(row.date, start.toISOString().slice(0, 10), end);
}

export async function loadPatientReport(record, user, signal) {
  const petId = String(record.databasePetId);
  const clinicQuery = new URLSearchParams({ clinic_id: user.clinic_id });
  const scopedQuery = new URLSearchParams(clinicQuery);
  scopedQuery.set('pet_id', petId);
  const root = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '') + '/clinic-records';
  const pathForPet = '/pets/' + encodeURIComponent(petId);
  const available = reportSections.filter(section => !section.permissions || section.permissions.some(permission => hasAction(user.permissions, user.role, permission)));
  const allowed = new Set(available.map(section => section.key));

  async function get(path, query, label) {
    const response = await apiFetch(root + path + '?' + query, {
      headers: { Authorization: 'Bearer ' + user.token },
      cache: 'no-store',
      signal,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error || 'Unable to load ' + label + '.');
    return payload;
  }

  const profile = await get(pathForPet + '/report-profile', clinicQuery, 'patient information');
  if (String(profile?.patient?.id) !== petId) throw new Error('The patient information returned by the server did not match this record.');
  const patient = profile.patient;
  const endpoints = [
    ['visits', '/appointments'],
    ['diagnoses', pathForPet + '/diagnoses', clinicQuery],
    ['vaccinations', '/vaccinations'],
    ['labs', '/lab-tests'],
    ['medications', '/treatments'],
    ['plans', '/treatment-plans'],
    ['procedures', '/treatment-records'],
    ['documents', pathForPet + '/documents', clinicQuery],
    ['admissions', '/inpatient-stays'],
  ].filter(([key]) => allowed.has(key === 'procedures' ? 'plans' : key));
  const requests = await Promise.allSettled(endpoints.map(async ([key, path, query = scopedQuery]) => {
    const payload = await get(path, query, key);
    if (!Array.isArray(payload)) throw new Error('The server returned an invalid record list.');
    return payload.filter(row => {
      const linkedPet = row.pet_id ?? row.patientId;
      return !row.archived && (linkedPet == null || String(linkedPet) === petId);
    });
  }));
  if (signal.aborted) throw signal.reason;

  const records = {};
  const errors = {};
  requests.forEach((result, index) => {
    const key = endpoints[index][0];
    if (result.status === 'fulfilled') records[key] = result.value;
    else errors[key === 'procedures' ? 'plans' : key] = result.reason?.message || 'Unable to load these records.';
  });

  const profileFields = [
    ['Patient', patient.name], ['Patient ID', patient.id], ['Species', patient.species], ['Breed', patient.breed],
    ['Sex', patient.sex], ['Age', patient.age], ['Date of birth', dateText(patient.birth_date)], ['Color', patient.color],
    ['Weight', patient.weight ? patient.weight + ' kg' : ''], ['Microchip', patient.microchip],
    ['Status', patient.archived ? 'Archived' : 'Active'], ['Owner', patient.owner], ['Phone', patient.owner_phone],
    ['Email', patient.owner_email], ['Address', patient.owner_address],
  ];
  const historyRows = list(profile.history).map(row => entry(row.id, row.title, row.date, row.veterinarian, row.status, [['Clinical summary', row.detail]]));
  const alerts = new Set([
    ...String(patient.allergies || '').split(',').map(value => value.trim()),
    ...list(patient.medical_alerts).map(alert => typeof alert === 'string' ? alert : alert?.trigger),
  ].filter(value => value && !/^(not recorded|none|none reported)$/i.test(value)));
  const historyAlerts = [...alerts].map((alert, index) => ({
    ...entry('alert-' + index, alert, null, 'Medical alert', 'On file'), undated: true,
  }));

  const visits = list(records.visits).map(row => {
    const notes = parseNotes(row.notes);
    return entry(row.id, row.reason || 'Clinic appointment', row.consultation_completed_at || row.start_time, row.appointment_type || 'Appointment',
      row.consultation_status === 'completed' ? 'completed' : row.status,
      [['Veterinarian', row.practitioner], ['Presenting complaint', notes.chiefComplaint || notes.chief_complaint]],
      [['Internal notes', notes.internal_notes]]);
  });
  const procedures = list(records.procedures).map(row => entry(
    'procedure-' + row.id, row.procedure || 'Treatment', row.performed_at, 'Treatment record', row.status,
    [['Diagnosis', row.diagnosis], ['Outcome', row.outcome], ['Veterinarian', row.veterinarian],
      ['Treatment plan', row.treatment_plan], ['Follow-up instructions', row.follow_up_instructions]],
    [['Treatment notes', row.notes]],
  ));

  const admissions = list(records.admissions).map(row => entry(
    row.id, row.admission_reason || 'Inpatient admission', row.admitted_at || row.admitted_on, row.ward, row.status === 'active' ? 'Admitted' : row.status,
    [['Ward', row.ward], ['Veterinarian', row.veterinarian], ['Presenting complaint', row.presenting_complaint], ['Provisional diagnosis', row.provisional_diagnosis],
      ['Treatment plan', row.treatment_plan_title], ['Discharged', dateText(row.discharged_at)], ['Outcome', row.discharge_assessment],
      ['Home instructions', row.home_instructions], ['Follow-up', row.follow_up_recommendations]],
    [['Initial assessment', row.initial_assessment], ['Physical notes', row.physical_notes], ['Consent notes', row.consent_notes]],
  ));

  const vaccinations = list(records.vaccinations).map(row => entry(
    row.id, row.vaccine_name || 'Vaccination', row.date_given || row.created_at, row.administered_by, row.status,
    [['Administered by', row.administered_by], ['Manufacturer', row.manufacturer], ['Batch', row.batch_number],
      ['Dose', row.dose], ['Expiry', dateText(row.expiry_date)], ['Next due', dateText(row.next_due)], ['Verification', row.verified ? 'Verified' : 'Unverified']],
    [['Vaccination notes', row.notes], ['Verification notes', row.verification_reason]],
  ));

  const rows = {
    history: [...historyAlerts, ...historyRows],
    visits,
    diagnoses: list(records.diagnoses).map(row => entry(
      row.id, row.diagnosis || 'Diagnosis', row.recorded_at, row.source,
      row.record_status === 'draft' ? 'Draft' : row.case_classification || row.status,
      [['Veterinarian', row.veterinarian], ['Classification', reportStatus(row.case_classification)],
        ['Clinical status', reportStatus(row.clinical_status)], ['Assessment', row.clinical_assessment?.assessment],
        ['Follow-up', row.clinical_assessment?.follow_up]],
      [['Diagnosis notes', row.notes], ['Diagnosis remarks', row.clinical_assessment?.diagnosis_remarks]],
    )),
    vaccinations,
    labs: list(records.labs).map(row => entry(
      row.id, row.testType || 'Lab test', row.resultDate || row.date, row.laboratory, row.status,
      [['Laboratory', row.laboratory], ['Ordered by', row.requestedBy], ['Specimen', row.specimenType], ['Finding', row.testResult],
        ['Result', /^(ordered|pending|in-progress)$/i.test(row.status) ? '' : row.summary], ['Interpretation', row.interpretation],
        ['Measurements', list(row.measurements).filter(item => item?.name).map(item => item.name + ': ' + [item.value, item.unit].filter(value => value != null).join(' ') + (item.referenceRange ? ' (reference ' + item.referenceRange + ')' : '')).join('\n')],
        ['Report file', row.fileName]],
      [['Laboratory notes', row.notes]],
    )),
    medications: list(records.medications).map(row => entry(
      row.id, row.medication || 'Prescription', row.start_date || row.issued_at, row.dosage, row.status,
      [['Prescribed by', row.issued_by], ['Dosage', row.dosage], ['Route', row.route], ['Frequency', row.frequency], ['Quantity', row.quantity],
        ['End date', dateText(row.end_date)], ['Treatment plan', row.treatment_plan], ['Instructions', row.instructions]],
    )),
    plans: [...list(records.plans).map(row => entry(
      'plan-' + row.id, row.title || 'Treatment plan', row.created_at, row.veterinarian, row.status,
      [['Veterinarian', row.veterinarian], ['Diagnosis', row.diagnosis], ['Severity', row.severity], ['Follow-up', dateText(row.follow_up)],
        ['Steps', list(row.steps).map(step => typeof step === 'string' ? step : valueList([step?.title, step?.due && dateText(step.due), step?.done && 'Completed'])).filter(Boolean).join('\n')]],
      [['Plan notes', list(row.notes).map(note => valueList([dateText(note?.date), note?.author, note?.text])).filter(Boolean).join('\n')]],
    )), ...procedures],
    documents: [...list(records.documents), ...list(record.files)].map(row => entry(
      row.id, row.title || row.fileName || 'Document', row.date, row.fileType, row.status,
      [['File name', row.fileName], ['Type', row.fileType], ['Linked record', row.linkedTo], ['Uploaded by', row.doctor]],
    )),
    admissions,
  };
  for (const items of Object.values(rows)) items.sort(sortByDate);
  return {
    available,
    errors,
    profileFields: fields(profileFields),
    rows,
    patientName: patient.name,
    patientId: patient.id,
    canIncludeNotes: Boolean(profile.canIncludeNotes),
    patientNote: patient.internal_note || '',
  };
}

