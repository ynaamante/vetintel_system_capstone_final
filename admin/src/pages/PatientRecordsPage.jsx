import { usePageState } from '../utils/usePageState.js';
import { apiFetch as fetch } from '../utils/apiFetch.js';
import '../components/patientOverview.css';
import './summaryStats.css';
import PatientIntakeSummary from '../components/PatientIntakeSummary';
import PatientDiagnosisPanel from '../components/PatientDiagnosisPanel';
import { dateFilterValue } from '../utils/dateFilters';
import { hasAction } from '../utils/permissionUtils';
import { useEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import Topbar from '../components/Topbar';
import PetHistoryQr from '../components/PetHistoryQr';
import StatusIndicator from '../components/StatusIndicator';
import ClinicAttachmentImage from '../components/ClinicAttachmentImage';
import VaccinationRecordDrawer, { VaccinationVerificationDialog } from '../components/VaccinationRecordDrawer';
import PatientBillingHistoryDrawer from '../components/PatientBillingHistoryDrawer';
import { invoiceNumber, invoiceType } from '../utils/billingView';
import FilterSelect from '../components/FilterSelect';
import LabDateTimePicker from '../components/LabDateTimePicker';
import DateRangePopoverFields from '../components/DateRangePopoverFields';
import { LabResultsTab, TreatmentPlansTab } from './clinic/ClinicLayout';
import { PatientMedicationsPanel, PatientTreatmentRecordsPanel } from './clinic/TreatmentsAndPlans';
import { Icons } from '../icons';
import { notifySuccess } from '../utils/notifications';
import { formatDateText, formatDateTimeText } from '../utils/dateFormatting';

function calculateAge(value) {
  if (!value) return 'Not recorded';
  const birthDate = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(birthDate.getTime())) return 'Not recorded';
  const today = new Date();
  let years = today.getFullYear() - birthDate.getFullYear();
  let months = today.getMonth() - birthDate.getMonth();
  if (today.getDate() < birthDate.getDate()) months -= 1;
  if (months < 0) { years -= 1; months += 12; }
  if (years < 0) return 'Not recorded';
  return years ? `${years} yr${months ? ` ${months} mo` : ''}` : `${months} mo`;
}

const toDateInput = dateFilterValue;

function formatBirthDate(value) {
  return formatDateText(value, 'en-GB', value || '');
}

function getVaccinationDueDate(value) {
  if (!value || value === 'Not recorded' || value === '—') return null;
  const dateText = String(value).slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateText)
    ? new Date(`${dateText}T00:00:00`)
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const medicalAlertCategories = {
  medication: 'Medication reaction',
  vaccine: 'Vaccine reaction',
  anesthesia: 'Sedation or anesthesia reaction',
  food: 'Food allergy',
  precaution: 'Clinical precaution',
};
const medicalAlertSources = {
  unspecified: 'Source unspecified',
  owner_reported: 'Owner reported',
  clinic_documented: 'Clinic documented',
};
const newMedicalAlert = { category: 'precaution', priority: 'warning', source: 'unspecified', trigger: '', details: '' };

function getPatientMedicalAlerts(record) {
  const saved = record.clinicalAlerts || [];
  const allergyNames = record.medicalAlerts || String(record.alert || '').split(',');
  const allergies = allergyNames.map(value => value.trim()).filter(value =>
    value && !/^(none( reported| known)?|no known allergies|not recorded|n\/?a|unknown|[-—])$/i.test(value)
    && !saved.some(alert => ['food', 'medication'].includes(alert.category)
      && alert.trigger.toLowerCase() === value.toLowerCase())
  );
  return [
    ...saved,
    ...allergies.map(trigger => ({ trigger, category: 'allergy', priority: 'warning', source: 'unspecified' })),
  ];
}

function getVaccinationFamily(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (/rabies/.test(normalized)) return 'rabies';
  if (/dhpp|dapp|distemper|parvo/.test(normalized)) return 'dhpp';
  if (/bordetella|kennel cough/.test(normalized)) return 'bordetella';
  if (/lepto/.test(normalized)) return 'leptospirosis';
  if (/fvrcp|fvr-cp|feline distemper/.test(normalized)) return 'fvrcp';
  return normalized;
}

function getAppointmentVisitType(value) {
  const appointment = value && typeof value === 'object' ? value : { reason: value };
  let notes = appointment.notes || {};
  if (typeof notes === 'string') {
    try { notes = JSON.parse(notes); } catch { notes = {}; }
  }
  const reason = [
    appointment.reason,
    appointment.type,
    appointment.workflow_type,
    notes.service_category,
    notes.service_name,
    notes.vaccination_type,
  ].filter(Boolean).join(' ').toLowerCase();
  if (/vaccin|rabies/.test(reason)) return 'Vaccination';
  if (/lab|blood|test|culture|radiograph|x-ray|ultrasound|histopathology/.test(reason)) return 'Laboratory';
  if (/dental|tooth|oral/.test(reason)) return 'Dental';
  if (/surgery|surgical|spay|neuter|sacculectomy|hernia|mastectomy|gastrotomy|colopexy/.test(reason)) return 'Surgery';
  if (/confinement|inpatient|hospitali[sz]ation/.test(reason)) return 'Confinement';
  if (/groom|bath|trimming/.test(reason)) return 'Grooming';
  if (/treatment|procedure|wound|injection|catheter|cleaning|deworm|oxygen|monitoring/.test(reason)) return 'Treatment';
  if (/follow[- ]?up/.test(reason)) return 'Follow-up';
  if (/check[- ]?up|wellness|consultation/.test(reason)) return 'Check-up';
  return 'Check-up';
}

function getAppointmentNotes(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    return { internal_notes: value };
  }
  return { internal_notes: value };
}

function formatVaccinationTableDate(value) {
  if (!value || value === 'Not recorded') return 'Not recorded';
  return formatDateText(value, undefined, String(value));
}

const styles = `
  .admin-content:has(> .patient-records-page) { scrollbar-gutter: stable; }
  .patient-records-page { min-height: 100%; background: #f5f9fa; color: #174253; font-family: 'DM Sans', sans-serif; }
  .patient-records-page * { box-sizing: border-box; }
  .patient-records-page .records-topbar { min-height: 58px; padding: 7px 18px; background: #fff; }
  .patient-records-page .records-topbar h2 { margin: 0 !important; color: #064b50 !important; font-size: 24px !important; font-weight: 750 !important; line-height: 1.15 !important; }
  .patient-records-page .records-topbar p { margin: 4px 0 0 !important; color: #263238 !important; font-size: 14px !important; line-height: 1.3 !important; }
  .patient-records-page .records-topbar > div:last-child { gap: 10px; }
  :where(.admin-content:not(.themed-page-headers)) .patient-records-page .records-topbar .page-topbar-account { background: #f3f8fa; border: 0 !important; }
  .patient-records-page .records-topbar h2 { font-size: 22px !important; }
  .patient-records-page .records-topbar p { font-size: 13px !important; }
  .patient-records-page .records-content { padding: 12px 13px 10px; }
  .patient-records-page .records-add { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 34px; padding: 0 14px; border: 0; border-radius: 7px; background: var(--primary, #137a76); color: #fff; font: inherit; font-size: 12px; font-weight: 650; cursor: pointer; white-space: nowrap; box-shadow: 0 2px 5px color-mix(in srgb, var(--primary, #137a76) 13.3%, transparent); }
  .patient-records-page .records-add svg { width: 13px; height: 13px; }
  .patient-records-page .records-stats.overview-stats-band { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 0; margin-bottom: 10px; }
  .patient-records-page .records-stat.overview-stats-cell { min-height: 88px; padding: 0 18px; }
  .patient-records-page .records-stat + .records-stat { border-left: 1px solid var(--border, #d4e9e6); }
  .patient-records-page .records-stat .overview-stats-value { color: var(--ink, #0d4a48); }
  .patient-records-page .records-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; margin-bottom: 13px; padding: 5px; border: 1px solid #e2edf1; border-radius: 9px; background: #fff; box-shadow: 0 2px 7px #173f4b06; }
  .patient-records-page .records-search { display: flex; align-items: center; gap: 8px; height: 36px; min-width: min(280px, 100%); flex: 2 1 320px; padding: 0 12px; border: 1px solid #e3edf1; border-radius: 7px; color: #536571; }
  .patient-records-page .records-search svg { flex: 0 0 16px; width: 16px; height: 16px; }
  .patient-records-page .records-search input { width: 100%; min-width: 0; border: 0; outline: 0; background: transparent; color: #171d21; font: inherit; font-size: 13px; }
  .patient-records-page .records-search input::placeholder { color: #3f4b52; opacity: 1; }
  .patient-records-page .records-select { width: 148px; min-width: 0; flex: 0 1 148px; }
  .patient-records-page .records-sort { width: 180px; flex-basis: 180px; }
  .patient-records-page .patient-archive-tabs { display: flex; align-items: center; gap: 20px; margin: 0 0 11px; border-bottom: 1px solid #e2edf1; }
  .patient-records-page .patient-archive-tabs > button { display: inline-flex; align-items: center; gap: 7px; min-height: 39px; padding: 0 2px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: #526571; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
  .patient-records-page .patient-archive-tabs > button.active { border-bottom-color: var(--primary, #137a76); color: var(--primary-hover, #0f6764); }
  .patient-records-page .patient-archive-tabs > button span { padding: 2px 7px; border-radius: 999px; background: #edf3f1; color: #526762; font-size: 11px; }
  .patient-records-page .patient-archive-tabs > button.active span { background: var(--hover-band, #e6f5f2); color: var(--primary-hover, #0f6764); }
  .patient-records-page .patient-records-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
  .patient-records-page .records-view-toggle { display: flex; flex: 0 0 auto; gap: 3px; margin-left: auto; padding: 2px; border: 1px solid #e4edf0; border-radius: 6px; }
  .patient-records-page .records-view-toggle button { display: grid; width: 20px; height: 20px; place-items: center; padding: 0; border: 0; border-radius: 4px; background: #fff; color: #91a7b4; cursor: pointer; }
  .patient-records-page .records-view-toggle button[aria-pressed="true"] { background: var(--primary-hover, #0f6764); color: #fff; }
  .patient-records-page .records-view-toggle svg { width: 12px; height: 12px; }
  .patient-records-page .records-list-heading { margin: 0 2px 8px; color: #111820; font-size: 16px; font-weight: 750; }
  .patient-records-page .records-table-wrap { overflow-x: auto; border: 1px solid #dfebef; border-radius: 9px; background: #fff; box-shadow: 0 2px 7px #173f4b06; }
  .patient-records-page .records-table { width: 100%; min-width: 1320px; border-collapse: collapse; text-align: left; }
  .patient-records-page .records-table th { height: 40px; padding: 0 11px; border-bottom: 1px solid #e6eff2; background: #f6fafb; color: #171d21; font-size: 12px; font-weight: 650; white-space: nowrap; }
  .patient-records-page .records-table td { height: 68px; padding: 6px 11px; border-bottom: 1px solid #e9f0f2; color: #202a30; font-size: 13px; vertical-align: middle; }
  .patient-records-page .records-table tbody tr:last-child td { border-bottom: 0; }
  .patient-records-page .records-table th:nth-child(1) { width: 7%; }
  .patient-records-page .records-table th:nth-child(2) { width: 7%; }
  .patient-records-page .records-table th:nth-child(3) { width: 13%; }
  .patient-records-page .records-table th:nth-child(4) { width: 14%; }
  .patient-records-page .records-table th:nth-child(5) { width: 10%; }
  .patient-records-page .records-table th:nth-child(6) { width: 12%; }
  .patient-records-page .records-table th:nth-child(7) { width: 10%; }
  .patient-records-page .records-table th:nth-child(8) { width: 10%; }
  .patient-records-page .records-table th:nth-child(9) { width: 17%; }
  .patient-records-page .records-patient { display: flex; align-items: center; gap: 9px; min-width: 125px; }
  .patient-records-page .records-avatar { display: block; flex: 0 0 46px; width: 46px; height: 46px; overflow: hidden; border: 1px solid #e8eeeb; border-radius: 50%; object-fit: cover; }
  .patient-records-page .records-table tbody tr:nth-child(odd) .records-avatar[src*="healthy-pets"] { object-position: 28% 56%; }
  .patient-records-page .records-table tbody tr:nth-child(even) .records-avatar[src*="healthy-pets"] { object-position: 68% 55%; }
  .patient-records-page .records-patient-name { color: #111820; font-size: 15px; font-weight: 750; }
  .patient-records-page .records-patient-id { margin-top: 3px; color: #303a40; font-size: 11px; white-space: nowrap; }
  .patient-records-page .records-pet-info { display: grid; gap: 3px; }
  .patient-records-page .records-info-line { display: flex; align-items: center; gap: 6px; color: #202a30; font-size: 12px; line-height: 1.3; white-space: nowrap; }
  .patient-records-page .records-info-line svg { flex: 0 0 10px; width: 10px; height: 10px; color: #65839c; }
  .patient-records-page .records-owner { display: flex; align-items: flex-start; gap: 6px; color: #202a30; font-size: 12px; line-height: 1.35; }
  .patient-records-page .records-owner svg { flex: 0 0 10px; width: 10px; height: 10px; margin-top: 1px; color: #67869e; }
  .patient-records-page .records-date { display: flex; align-items: flex-start; gap: 6px; color: #202a30; font-size: 12px; line-height: 1.35; white-space: nowrap; }
  .patient-records-page .records-date svg { flex: 0 0 10px; width: 10px; height: 10px; color: #63819a; }
  .patient-records-page .records-appointment { color: #8197a5; }
  .patient-records-page .records-appointment.due { color: #da8500; }
  .patient-records-page .records-alert-none { display: flex; align-items: center; gap: 5px; color: #303a40; font-size: 11px; }
  .patient-records-page .records-alert-none svg { width: 10px; height: 10px; }
  .patient-records-page .records-alert { display: inline-flex; align-items: center; gap: 4px; padding: 5px 7px; border-radius: 12px; background: #fff0f1; color: #d94b59; font-size: 10px; white-space: nowrap; }
  .patient-records-page .records-alert svg { width: 9px; height: 9px; }
  .patient-records-page .records-view { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 104px; height: 34px; padding: 0 9px; border: 0; border-radius: 6px; background: var(--primary-hover, #0f6764); color: #fff; font: inherit; font-size: 11px; font-weight: 650; cursor: pointer; white-space: nowrap; }
  .patient-records-page .records-view svg { width: 11px; height: 11px; }
  .patient-records-page .records-footer { display: flex; align-items: center; justify-content: space-between; min-height: 34px; padding: 0 9px; border-top: 1px solid #e9f0f2; color: #303a40; font-size: 10px; }
  .patient-records-page .records-pagination { display: flex; align-items: center; gap: 5px; }
  .patient-records-page .records-pagination button, .patient-records-page .records-pagination span { display: grid; min-width: 18px; height: 18px; place-items: center; padding: 0 4px; border: 1px solid #e2ebee; border-radius: 4px; background: #fff; color: #7992a0; font: inherit; }
  .patient-records-page .records-pagination button { cursor: pointer; }
  .patient-records-page .records-pagination span { border-color: var(--primary, #137a76); background: var(--primary-hover, #0f6764); color: #fff; }
  .patient-records-page .records-empty { padding: 30px !important; text-align: center; color: #8298a5 !important; }
  .patient-records-page .records-table-wrap:has(.records-grid) { overflow: visible; padding: 12px; }
  .patient-records-page .records-grid-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 2px 0 12px; border-bottom: 1px solid #e9f0f2; }
  .patient-records-page .records-grid-heading { margin: 0; color: #111820; font-size: 16px; font-weight: 750; }
  .patient-records-page .records-grid-subtitle { margin: 4px 0 0; color: #526571; font-size: 12px; }
  .patient-records-page .records-grid-total { flex: 0 0 auto; padding: 4px 8px; border-radius: 999px; background: #edf3f1; color: #526762; font-size: 11px; font-weight: 650; }
  .patient-records-page .records-grid { display: grid; grid-template-columns: 1fr; gap: 9px; padding: 12px 0 0; }
  .patient-records-page .records-grid-card { display: flex; align-items: center; gap: 12px; min-width: 0; min-height: 82px; padding: 10px; border: 1px solid #e2edf1; border-radius: 9px; background: #fff; }
  .patient-records-page .records-grid-card .records-avatar { width: 60px; height: 60px; flex-basis: 60px; border-radius: 9px; }
  .patient-records-page .records-grid-card > div:nth-child(2) { flex: 1; min-width: 0; }
  .patient-records-page .records-grid-card .records-patient-name { font-size: 14px; }
  .patient-records-page .records-grid-meta { margin-top: 4px; color: #303a40; font-size: 13px; line-height: 1.35; }
  .patient-records-page .records-grid-owner { margin-top: 4px; color: #526571; font-size: 12px; }
  .patient-records-page .records-grid-card .records-view { flex: 0 0 42px; min-width: 42px; width: 42px; height: 42px; padding: 0; border: 1px solid #dfe8e8; border-radius: 8px; background: #fff; color: #174253; }
  .patient-records-page .records-grid-card .records-view:hover { background: #f5f9fa; }
  .patient-records-page .detail-integrated-tab { min-width: 0; overflow-x: auto; color: #334155; font-family: 'DM Sans', sans-serif; }
  .patient-records-page .detail-integrated-tab h2,
  .patient-records-page .detail-integrated-tab h3 { color: #1f2937; }
  .patient-records-page .detail-integrated-tab .medication-search {
    min-height: 36px;
    flex-basis: 320px;
    border-color: #d1d5db;
    border-radius: 7px;
    background: #fff;
    color: #64748b;
  }
  .patient-records-page .detail-integrated-tab .medication-search input {
    height: 34px;
    color: var(--ink, #0d4a48);
    font: inherit;
    font-size: 13px;
  }
  .patient-records-page .detail-integrated-tab .medication-search input::placeholder { color: #64748b; }
  .patient-records-page .detail-integrated-tab table { font-family: 'DM Sans', sans-serif; }
  .patient-records-page .detail-integrated-tab table thead th {
    border-bottom: 1px solid #cbd5e1 !important;
    background: #f8fafc !important;
    color: #1f2937 !important;
    font-size: 12px !important;
    font-weight: 700 !important;
  }
  .patient-records-page .detail-integrated-tab table tbody td {
    border-bottom: 1px solid #e2e8f0 !important;
    color: #334155 !important;
    font-size: 12px !important;
  }
  .patient-records-page .detail-integrated-tab .vaccine-name { color: var(--ink, #0d4a48) !important; }
  .patient-records-page .detail-integrated-tab .vaccine-secondary { color: #334155 !important; }
  .patient-records-page .detail-integrated-tab table tbody tr:hover { background: #f8fafc; }
  .patient-records-page .records-detail .vaccine-records-wrap { border-color: #e2e8f0; border-radius: 9px; }
  .patient-records-page .records-detail .vaccine-records-table th {
    border-bottom-color: #cbd5e1;
    background: #f8fafc;
    color: #1f2937;
    font-size: 12px;
    font-weight: 700;
  }
  .patient-records-page .records-detail .vaccine-records-table td {
    border-bottom-color: #e2e8f0;
    color: #334155;
    font-size: 12px;
  }
  .patient-records-page .records-detail .vaccine-name { color: var(--ink, #0d4a48); }
  .patient-records-page .records-detail .vaccine-secondary { color: #334155; }
  .patient-records-page .records-detail .detail-visit-doctor,
  .patient-records-page .records-detail .detail-visit-date,
  .patient-records-page .records-detail .detail-summary-note,
  .patient-records-page .records-detail .medication-history-entry small,
  .patient-records-page .records-detail .vaccine-detail-field span,
  .patient-records-page .records-detail .vaccine-audit-item time { color: #334155; }
  .patient-records-page .records-detail .detail-visit-button > span:first-child,
  .patient-records-page .records-detail .detail-visit-button > span:nth-child(2) small { color: #334155; }
  .patient-records-page .detail-panel-heading { color: #1f2937; }
  .patient-records-page .detail-field-label,
  .patient-records-page .detail-visit-doctor { color: #64748b; }
  .patient-records-page .detail-field-value,
  .patient-records-page .detail-visit,
  .patient-records-page .detail-visit-button { color: #334155; }
  .patient-records-page .detail-visit-button > span:nth-child(2) strong { color: var(--ink, #0d4a48); }
  .patient-records-page .detail-visit-button > span:nth-child(2) small { color: #64748b; }
  .patient-records-page .detail-visit-button:hover,
  .patient-records-page .detail-visit-button.selected { background: #f8fafc; }
  .patient-records-page .records-detail-topbar { min-height: 40px; padding: 4px 18px; }
  .patient-records-page .records-detail-topbar > div:first-child { display: block; }
  .patient-records-page .records-detail-topbar > div:last-child { margin-left: auto; }
  .patient-records-page .records-detail-topbar .records-back { margin: 0; }
  .patient-records-page .records-detail { padding: 10px 18px 20px; color: #173d4a; }
  .patient-records-page:has(.visit-detail-panel) .records-detail,
  .patient-records-page:has(.visit-detail-panel) .records-detail-topbar,
  .patient-records-page:has(.medication-detail-panel) .records-detail,
  .patient-records-page:has(.medication-detail-panel) .records-detail-topbar { width: 100%; }
  .patient-records-page .records-back { display: inline-flex; align-items: center; gap: 6px; margin: 0 0 12px; padding: 0; border: 0; background: transparent; color: var(--ink, #0d4a48); font: inherit; font-size: 14px; cursor: pointer; }
  .patient-records-page .records-back svg { width: 15px; height: 15px; transform: rotate(180deg); }
  .patient-records-page .detail-hero { display: flex; align-items: center; gap: 15px; min-width: 0; }
  .patient-records-page .detail-avatar { width: 88px; height: 88px; flex: 0 0 88px; border: 1px solid #e2ece9; border-radius: 50%; object-fit: cover; }
  .patient-records-page .detail-title { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
  .patient-records-page .detail-title h1 { margin: 0; color: #083f43; font-size: 28px; line-height: 1.15; }
  .patient-records-page .detail-meta { margin-top: 6px; color: #263238; font-size: 14px; }
  .patient-records-page .detail-meta-row { display: flex; flex-wrap: wrap; gap: 9px 18px; margin-top: 8px; color: #263238; font-size: 14px; }
  .patient-records-page .detail-meta-row span { display: inline-flex; align-items: center; gap: 6px; }
  .patient-records-page .detail-meta-row svg { width: 14px; height: 14px; color: #547386; }
  .patient-records-page .detail-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 7px; margin-left: auto; }
  .patient-records-page .detail-action { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; padding: 0 11px; border: 1px solid #dce8ec; border-radius: 7px; background: #fff; color: #263238; font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
  .patient-records-page .detail-action svg { width: 14px; height: 14px; }
  .patient-records-page .detail-action.primary { border-color: var(--primary, #137a76); background: var(--primary-hover, #0f6764); color: #fff; }
  .patient-records-page .detail-action.archive { border-color: #e7c7c2; color: #a33b2e; }
  .patient-records-page .detail-action:disabled { opacity: .6; cursor: wait; }
  .patient-records-page .patient-archive-error { margin: 0 18px 12px; padding: 10px 12px; border: 1px solid #f3c9c5; border-radius: 8px; background: #fff5f4; color: #a33b2e; font-size: 13px; }
  .patient-records-page .detail-alert-banner { margin: 2px 0 12px; padding: 10px 13px; border: 1px solid #ebd39e; border-radius: 11px; background: #fff8e8; color: #714800; font-size: 13px; }
  .patient-records-page .detail-alert-banner.is-urgent { border-color: #ffd4d5; background: #fff0f1; color: #a32935; }
  .patient-records-page .detail-alert-banner ul { display: grid; gap: 4px; margin: 4px 0 0; padding: 0; list-style: none; }
  .patient-records-page .records-alert-warning { color: #714800; overflow-wrap: anywhere; }
  .patient-records-page .patient-edit-alert-editor { padding: 11px 15px 14px; }
  .patient-records-page .patient-edit-alert-fields { margin: 0 0 12px; padding: 12px; border: 1px solid var(--border, #c5d8cb); border-radius: 9px; min-width: 0; }
  .patient-records-page .patient-edit-alert-action { margin-top: 8px; }
  .patient-records-page .detail-alert-label { font-size: 10px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; }
  .patient-records-page .detail-summary-note { margin-top: 3px; color: #334155; font-size: 11px; }
  .patient-records-page .detail-tabs { display: flex; flex-wrap: nowrap; align-items: stretch; gap: 3px; margin: 0 0 14px; padding: 2px; border: 1px solid var(--border, #d4e9e6); border-radius: 13px; background: linear-gradient(180deg,#f5fbf7 0%,var(--hover-band, #e6f5f2) 52%,var(--hover-band, #e6f5f2) 100%); }
  .patient-records-page .detail-tab { flex: 1 0 auto; min-width: max-content; display: inline-flex; justify-content: center; align-items: center; gap: 6px; height: 40px; padding: 8px 9px; border: 0; border-radius: 10px; background: transparent; color: #141e19; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap; line-height: 1.25; transition: background .15s, color .15s; }
  .patient-records-page .detail-tab:hover { background: #ffffff75; }
  .patient-records-page .detail-tab.active { background: linear-gradient(150deg,var(--primary, #137a76),var(--primary-hover, #0f6764) 70%,var(--primary-hover, #0f6764)); color: #fff; box-shadow: inset 0 1px 0 #ffffff30,0 1px 3px color-mix(in srgb, var(--primary, #137a76) 12.5%, transparent); }
  .patient-records-page .detail-tab:focus-visible { outline: 2px solid var(--primary, #137a76); outline-offset: -3px; }
  .patient-records-page .detail-columns { display: grid; grid-template-columns: 1.05fr 1fr; gap: 12px; }
  .patient-records-page .detail-column { display: grid; align-content: start; gap: 12px; min-width: 0; }
  .patient-records-page .detail-panel { padding: 13px; border: 1px solid #e1ebef; border-radius: 9px; background: #fff; }
  .patient-records-page .detail-panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; color: #152f3a; font-size: 15px; font-weight: 700; }
  .patient-records-page .detail-edit { display: inline-flex; align-items: center; gap: 5px; padding: 6px 8px; border: 1px solid #dce8ec; border-radius: 6px; background: #fff; color: #263b45; font: inherit; font-size: 11px; cursor: pointer; }
  .patient-records-page .detail-edit.patient-primary-add { min-height: 34px; padding: 0 11px; border-color: var(--primary, #137a76); background: var(--primary-hover, #0f6764); color: #fff; font-size: 12px; font-weight: 650; }
  .patient-records-page .detail-edit.patient-primary-add:hover:not(:disabled) { border-color: var(--primary, #137a76); background: var(--primary-hover, #0f6764); }
  .patient-records-page .detail-edit.patient-primary-add:disabled { opacity: .55; cursor: not-allowed; }
  .patient-records-page .detail-edit svg { width: 12px; height: 12px; }
  .patient-records-page .detail-information { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 13px 16px; }
  .patient-records-page .detail-field-label { color: #4b626e; font-size: 11px; }
  .patient-records-page .detail-field-value { margin-top: 3px; color: #172e39; font-size: 13px; font-weight: 600; }
  .patient-records-page .detail-owner { display: grid; grid-template-columns: 52px 1fr 1fr; align-items: center; gap: 12px; }
  .patient-records-page .detail-owner-avatar { display: grid; width: 48px; height: 48px; place-items: center; border-radius: 50%; background: var(--primary-hover, #0f6764); color: #fff; }
  .patient-records-page .detail-owner-avatar svg { width: 22px; height: 22px; }
  .patient-records-page .detail-owner-info { display: grid; gap: 5px; color: #263b45; font-size: 12px; }
  .patient-records-page .detail-appointment { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px; border-radius: 8px; background: #effaf7; color: #263b45; }
  .patient-records-page .detail-appointment-date { padding: 8px; border-radius: 7px; background: var(--hover-band, #e6f5f2); color: var(--ink, #0d4a48); text-align: center; font-size: 12px; font-weight: 700; }
  .patient-records-page .detail-appointment-name { font-size: 13px; font-weight: 700; }
  .patient-records-page .detail-appointment-meta { margin-top: 4px; color: #40545e; font-size: 11px; }
  .patient-records-page .detail-visits { display: grid; }
  .patient-records-page .detail-visit { display: grid; grid-template-columns: 85px 1fr auto; align-items: center; gap: 10px; min-height: 49px; border-top: 1px solid #edf2f3; color: #263b45; font-size: 12px; }
  .patient-records-page .detail-visit-date { font-size: 11px; }
  .patient-records-page .detail-visit-doctor { margin-top: 3px; color: #4b626e; font-size: 11px; }
  .patient-records-page .detail-visit-status { padding: 0; border-radius: 0; background: transparent; color: #526663; font-size: 12px; font-weight: 600; }
  .patient-records-page .detail-visit-button { display: grid; width: 100%; grid-template-columns: 85px minmax(0, 1fr) auto auto 18px; align-items: center; gap: 10px; min-height: 62px; padding: 7px; border: 0; border-top: 1px solid #edf2f3; background: #fff; color: #263b45; text-align: left; font: inherit; font-size: 14px; cursor: pointer; }
  .patient-records-page .detail-visit-button:hover,
  .patient-records-page .detail-visit-button.selected { background: #eaf7f4; }
  .patient-records-page .detail-visit-button.selected { box-shadow: inset 3px 0 var(--primary, #137a76); }
  .patient-records-page .detail-visit-button > span:first-child { color: #334155; font-size: 13px; }
  .patient-records-page .detail-visit-button > span:nth-child(2) { min-width: 0; }
  .patient-records-page .detail-visit-button > span:nth-child(2) strong { display: block; color: #173d4a; font-size: 14px; }
  .patient-records-page .detail-visit-button > span:nth-child(2) small { display: block; margin-top: 4px; color: #334155; font-size: 13px; }
  .patient-records-page .visit-type-pill { justify-self: start; color: #4b626e; font-size: 13px; font-weight: 500; white-space: nowrap; }
  .patient-records-page .visit-list-status { gap: 7px; padding: 0; border-radius: 0; background: transparent; font-size: 13px; font-weight: 600; }
  .patient-records-page .visit-list-status .status-indicator-dot { width: 8px; height: 8px; flex-basis: 8px; }
  .patient-records-page .detail-visit-chevron { color: #758b91; font-size: 18px; }
  .patient-records-page .record-side-panel-backdrop { position: fixed; z-index: 39; inset: 0; background: rgba(15, 38, 42, .18); }
  .patient-records-page .visit-detail-panel { position: fixed; z-index: 40; inset: 0 0 0 auto; display: flex; width: min(460px, 100vw); flex-direction: column; border-left: 1px solid #dce8e5; background: #fff; color: var(--ink, #0d4a48); box-shadow: -10px 0 32px rgba(20, 48, 43, .12); }
  .patient-records-page .visit-detail-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 22px 14px; border-bottom: 1px solid #e1ebe8; }
  .patient-records-page .visit-detail-back { display: inline-flex; min-height: 32px; align-items: center; gap: 7px; margin: -4px 0 8px; padding: 0; border: 0; background: transparent; color: var(--primary-hover, #0f6764); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
  .patient-records-page .visit-detail-title-row { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
  .patient-records-page .visit-detail-title-row h2 { margin: 0; color: #183b36; font-size: 21px; line-height: 1.3; }
  .patient-records-page .visit-detail-meta { margin-top: 6px; color: #334155; font-size: 13px; }
  .patient-records-page .visit-detail-status { gap: 7px; padding: 0; border-radius: 0; background: transparent; font-size: 14px; font-weight: 600; }
  .patient-records-page .visit-detail-status .status-indicator-dot { width: 8px; height: 8px; flex-basis: 8px; }
  .patient-records-page .visit-detail-close { display: grid; min-width: 52px; height: 32px; flex: 0 0 auto; place-items: center; padding: 0 10px; border: 0; border-radius: 9px; background: #f0f6f4; color: var(--primary-hover, #0f6764); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
  .patient-records-page .visit-detail-body { flex: 1; overflow-y: auto; padding: 14px 18px 18px; }
  .patient-records-page .visit-detail-intro { display: grid; gap: 14px; padding-bottom: 15px; border-bottom: 1px solid #e9efed; }
  .patient-records-page .visit-information-section { padding-top: 0; }
  .patient-records-page .visit-detail-rows { overflow: hidden; border: 1px solid #dfe8e7; border-radius: 7px; background: #f5f8f9; }
  .patient-records-page .visit-detail-rows > div { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; min-height: 22px; align-items: center; padding: 4px 9px; color: #334155; font-size: 12px; }
  .patient-records-page .visit-detail-rows > div + div { border-top: 1px solid #e3e9e9; }
  .patient-records-page .visit-detail-rows strong { min-width: 0; color: #263d39; font-size: 12px; font-weight: 500; overflow-wrap: anywhere; }
  .patient-records-page .visit-detail-rows .visit-panel-status { display: inline-flex; width: fit-content; min-height: 20px; align-items: center; padding: 2px 8px; border-radius: 999px; background: var(--hover-band, #e6f5f2); color: var(--primary-hover, #0f6764); font-weight: 650; }
  .patient-records-page .visit-detail-field { display: grid; gap: 5px; }
  .patient-records-page .visit-detail-field span { color: #334155; font-size: 12px; }
  .patient-records-page .visit-detail-field strong { color: #203b37; font-size: 14px; font-weight: 600; line-height: 1.4; }
  .patient-records-page .visit-service-pricing { display: grid; gap: 0; margin: 0; padding: 4px 9px; border: 1px solid #dfe8e7; border-radius: 7px; background: #f5f8f9; }
  .patient-records-page .visit-service-pricing > div { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; min-height: 24px; align-items: center; color: #334155; font-size: 12px; }
  .patient-records-page .visit-service-pricing > div + div { border-top: 1px solid #e3e9e9; }
  .patient-records-page .visit-service-pricing dd { min-width: 0; margin: 0; color: #263d39; font-size: 12px; font-weight: 500; overflow-wrap: anywhere; }
  .patient-records-page .visit-detail-disclosure { padding: 0; }
  .patient-records-page .visit-detail-disclosure summary { display: flex; min-height: 54px; align-items: center; justify-content: space-between; gap: 12px; cursor: pointer; list-style: none; }
  .patient-records-page .visit-detail-disclosure summary::-webkit-details-marker { display: none; }
  .patient-records-page .visit-detail-disclosure summary::after { content: '⌄'; color: #526762; font-size: 17px; }
  .patient-records-page .visit-detail-disclosure:not([open]) summary::after { content: '›'; }
  .patient-records-page .visit-detail-disclosure summary > span { display: grid; gap: 4px; }
  .patient-records-page .visit-detail-disclosure summary strong { color: #203b37; font-size: 14px; }
  .patient-records-page .visit-detail-disclosure summary small { color: var(--text-muted, #4f6b69); font-size: 11px; }
  .patient-records-page .visit-detail-disclosure .visit-related-records { padding-bottom: 13px; }
  .patient-records-page .visit-add-file { display: inline-flex; min-height: 34px; align-items: center; gap: 6px; margin: 8px 0 13px; padding: 0 10px; border: 1px solid #dce8e5; border-radius: 7px; background: #fff; color: #203b37; font: inherit; font-size: 12px; cursor: pointer; }
  .patient-records-page .visit-add-file:disabled { cursor: wait; opacity: .7; }
  .patient-records-page .visit-attachment button { padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; text-decoration: underline; cursor: pointer; }
  .patient-records-page .visit-detail-section.visit-service-completion { box-sizing: border-box; width: 100%; min-width: 0; overflow: hidden; margin: 14px 0; padding: 14px 16px; border: 1px solid var(--border, #d4e9e6); border-radius: 9px; background: linear-gradient(135deg, #f3faf7, #eaf6f1); }
  .patient-records-page .visit-service-completion h3 { margin-bottom: 5px; }
  .patient-records-page .visit-service-completion .completion-controls { display: grid; min-width: 0; gap: 8px; margin-top: 10px; }
  .patient-records-page .visit-service-completion .visit-detail-field { min-width: 0; }
  .patient-records-page .visit-service-completion .visit-service-readonly { box-sizing: border-box; display: block; width: 100%; min-width: 0; min-height: 38px; padding: 10px; overflow-wrap: anywhere; border: 1px solid #cfded9; border-radius: 7px; background: #fff; color: #334155; font-size: 12px; line-height: 1.35; }
  .patient-records-page .visit-service-completion .detail-action.primary { box-sizing: border-box; min-height: 36px; width: fit-content; max-width: 100%; margin: 0 !important; padding: 8px 12px; overflow-wrap: anywhere; white-space: normal; }
  .patient-records-page .visit-detail-exam { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; padding: 15px 0; border-bottom: 1px solid #e9efed; }
  .patient-records-page .visit-detail-section h3 { margin: 0 0 9px; color: #203b37; font-size: 14px; }
  .patient-records-page .visit-detail-vitals { display: grid; gap: 9px; }
  .patient-records-page .visit-detail-vitals div { display: flex; justify-content: space-between; gap: 8px; color: #334155; font-size: 14px; }
  .patient-records-page .visit-detail-vitals strong { color: #173d4a; font-size: 14px; font-weight: 600; white-space: nowrap; }
  .patient-records-page .visit-detail-list { display: grid; gap: 8px; margin: 0; padding-left: 19px; color: #334155; font-size: 14px; line-height: 1.55; }
  .patient-records-page .visit-related-records { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .patient-records-page .visit-related-records button { display: flex; min-width: 0; min-height: 34px; align-items: center; justify-content: space-between; gap: 8px; padding: 0 10px; border: 1px solid #dce8e5; border-radius: 7px; background: #fff; color: #203b37; font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
  .patient-records-page .visit-related-records button:hover { border-color: var(--input-border, #6e9995); background: #f4faf8; }
  .patient-records-page .visit-related-records button span:first-child { min-width: 0; overflow-wrap: anywhere; }
  .patient-records-page .visit-related-records button span:last-child { display: grid; min-width: 22px; height: 22px; flex: 0 0 auto; place-items: center; border-radius: 999px; background: #e8f5f1; color: var(--primary-hover, #0f6764); font-size: 11px; font-weight: 700; }
  .patient-records-page .visit-detail-section { padding: 15px 0; border-bottom: 1px solid #e9efed; }
  .patient-records-page .visit-attachment { display: flex; align-items: center; gap: 10px; min-height: 42px; color: var(--ink, #0d4a48); font-size: 14px; }
  .patient-records-page .visit-attachment small { margin-left: auto; color: #334155; font-size: 12px; }
  .patient-records-page .visit-detail-empty { margin: 0; color: #334155; font-size: 13px; line-height: 1.5; }
  .patient-records-page .vaccine-records-wrap { overflow-x: auto; border: 1px solid #e0ebe8; border-radius: 10px; background: #fff; }
  .patient-records-page .vaccine-records-table { width: 100%; min-width: 900px; border-collapse: collapse; text-align: left; }
  .patient-records-page .vaccine-records-table th { padding: 11px 12px; border-bottom: 1px solid #e1e8e6; background: #f6f8f8; color: #526762; font-size: 12px; font-weight: 650; white-space: nowrap; }
  .patient-records-page .vaccine-records-table td { padding: 12px; border-bottom: 1px solid #e5ebea; color: #263d39; font-size: 12px; white-space: nowrap; }
  .patient-records-page .vaccine-records-table tbody tr:last-child td { border-bottom: 0; }
  .patient-records-page .vaccine-records-table tbody tr { cursor: pointer; transition: background .15s ease; }
  .patient-records-page .vaccine-records-table tbody tr:hover,
  .patient-records-page .vaccine-records-table tbody tr.selected { background: #f2f9f6; }
  .patient-records-page .vaccine-records-table tbody tr:focus-visible { outline: 2px solid var(--primary, #137a76); outline-offset: -2px; }
  .patient-records-page .patient-history-static-table tbody tr { cursor: default; }
  .patient-records-page .patient-history-static-table.patient-document-table tbody tr { cursor: pointer; }
  .patient-records-page .billing-history-table tbody tr { cursor: pointer; }
  .patient-records-page .billing-history-table tbody tr:focus-within { outline: 2px solid var(--primary, #137a76); outline-offset: -2px; }
  .patient-records-page .billing-history-table :is(th, td):last-child { width: 40px; text-align: center; }
  .patient-records-page .patient-document-link { padding: 0; border: 0; background: none; color: var(--ink, #0d4a48); font: inherit; font-weight: 700; text-align: left; text-decoration: none; cursor: pointer; }
  .patient-records-page .patient-document-link:hover { text-decoration: underline; }
  .patient-records-page .patient-document-open { display: inline-flex; align-items: center; justify-content: center; padding: 4px; border: 0; background: transparent; cursor: pointer; }
  .patient-records-page .patient-history-static-table tr:hover .patient-document-open .vaccine-row-arrow { transform: translateX(3px); color: var(--primary-hover, #0f6764); }
  .patient-records-page .document-viewer-backdrop { position: fixed; inset: 0; z-index: 1200; display: grid; place-items: center; padding: 24px; background: rgba(13, 33, 31, .58); }
  .patient-records-page .document-viewer { display: flex; width: min(100%, 1040px); height: min(88vh, 820px); flex-direction: column; overflow: hidden; border: 1px solid #dce8e5; border-radius: 12px; background: #fff; box-shadow: 0 24px 70px rgba(0,0,0,.24); }
  .patient-records-page .document-viewer-header { display: flex; min-height: 56px; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; border-bottom: 1px solid #e5eeeb; color: var(--ink, #0d4a48); }
  .patient-records-page .document-viewer-header strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .patient-records-page .document-viewer-header button { width: 34px; height: 34px; flex: 0 0 auto; border: 1px solid #dce8e5; border-radius: 8px; background: #fff; color: var(--primary-hover, #0f6764); font-size: 20px; cursor: pointer; }
  .patient-records-page .document-viewer-content { display: grid; min-height: 0; flex: 1; place-items: center; background: #f4f7f6; }
  .patient-records-page .visit-detail-panel .document-viewer-content { display: grid; width: 100%; height: min(40vh, 360px); min-height: 220px; overflow: hidden; place-items: center; border: 1px solid #e1ebe8; border-radius: 9px; }
  .patient-records-page .visit-detail-panel .document-viewer-content img { display: block; width: 100%; height: 100%; max-width: 100%; max-height: 100%; object-fit: contain; }
  .patient-records-page .visit-detail-panel .document-viewer-content iframe { display: block; width: 100%; height: 100%; border: 0; background: #fff; }
  .patient-records-page .document-viewer-content p { padding: 20px; color: var(--text-muted, #4f6b69); text-align: center; }
  .patient-records-page .document-file-details { margin: 0; }
  .patient-records-page .document-file-details > div { display: grid; grid-template-columns: minmax(100px, 30%) minmax(0, 1fr); gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--border, #d4e9e6); }
  .patient-records-page .document-file-details dt { color: var(--text-muted, #4f6b69); font-size: 12px; }
  .patient-records-page .document-file-details dd { min-width: 0; margin: 0; color: var(--ink, #0d4a48); font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; }
  .patient-records-page .vaccine-name { display: block; color: #183b36; font-size: 13px; font-weight: 700; }
  .patient-records-page .vaccine-secondary { display: block; margin-top: 4px; color: #758580; font-size: 11px; }
  .patient-records-page .vaccine-due-state,
  .patient-records-page .vaccine-verification-state { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; }
  .patient-records-page .vaccine-due-state.up-to-date,
  .patient-records-page .vaccine-verification-state.verified { color: var(--primary-hover, #0f6764); }
  .patient-records-page .vaccine-due-state.overdue,
  .patient-records-page .vaccine-verification-state.pending { color: #b42318; }
  .patient-records-page .vaccine-due-state.superseded,
  .patient-records-page .vaccine-due-state.unknown { color: var(--text-muted, #4f6b69); }
  .patient-records-page .vaccine-status-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  .patient-records-page .vaccine-row-arrow { color: #758b91; font-size: 19px; line-height: 1; transition: transform .15s ease, color .15s ease; }
  .patient-records-page .vaccine-records-table tr:hover .vaccine-row-arrow { transform: translateX(3px); color: var(--primary-hover, #0f6764); }
  .patient-records-page .patient-vaccination-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .patient-records-page .patient-vaccination-search-row { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; }
  .patient-records-page .patient-vaccination-search { min-width: 0; min-height: 40px; }
  .patient-records-page .patient-vaccination-search > svg { display: block; width: 15px; height: 15px; flex: 0 0 15px; }
  .patient-records-page .patient-vaccination-search input { flex: 1 1 auto; min-width: 0; }
  .patient-records-page .patient-vaccination-status-row { flex-wrap: wrap; gap: 8px; margin: 0 0 10px; }
  .patient-records-page .patient-vaccination-status-row .lab-status-filters { flex: 1 1 auto; flex-wrap: wrap; }
  .patient-records-page .patient-visit-filter-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 12px 0 14px; }
  .patient-records-page .patient-visit-search { min-width: 220px; min-height: 40px; height: 40px; flex: 2 1 250px; gap: 9px; padding: 0 11px; border-color: #dce7e3; border-radius: 7px; color: #64748b; }
  .patient-records-page .patient-visit-search > svg { display: block; width: 15px; height: 15px; flex: 0 0 15px; }
  .patient-records-page .patient-visit-search input { width: 100%; min-width: 0; height: 38px; flex: 1 1 auto; padding: 0; border: 0; outline: 0; background: transparent; color: var(--ink, #0d4a48); font: inherit; font-size: 13px; }
  .patient-records-page .patient-visit-search input::placeholder { color: #64748b; opacity: 1; }
  .patient-records-page .patient-visit-filter-bar select,
  .patient-records-page .patient-visit-date-trigger { min-width: 130px; min-height: 40px; padding: 0 11px; border: 1px solid #dce7e3; border-radius: 7px; background: #fff; color: #38545e; font: inherit; font-size: 12px; }
  .patient-records-page .patient-visit-filter-bar select { flex: 1 1 130px; }
  .patient-records-page .patient-visit-date-filter { position: relative; flex: 1 1 158px; min-width: 150px; }
  .patient-records-page .patient-visit-date-trigger { display: flex; width: 100%; align-items: center; gap: 8px; cursor: pointer; text-align: left; }
  .patient-records-page .patient-visit-date-trigger svg { width: 15px; height: 15px; flex: 0 0 15px; }
  .patient-records-page .patient-visit-date-popover { position: absolute; z-index: 20; top: calc(100% + 6px); right: 0; display: grid; width: min(290px, calc(100vw - 32px)); gap: 11px; padding: 14px; border: 1px solid #dce7e3; border-radius: 9px; background: #fff; box-shadow: 0 8px 24px #173f4b1f; }
  .patient-records-page .patient-visit-filter-bar select:focus-visible,
  .patient-records-page .patient-visit-date-trigger:focus-visible { outline: 2px solid var(--primary, #137a76); outline-offset: 2px; }
  @media (max-width: 640px) { .patient-records-page .patient-visit-filter-bar { align-items: stretch; } .patient-records-page .patient-visit-search { flex-basis: 100%; } .patient-records-page .patient-visit-filter-bar select { flex-basis: calc(50% - 5px); } }
  @media (max-width: 480px) { .patient-records-page .patient-vaccination-search-row { align-items: stretch; flex-direction: column; } .patient-records-page .patient-vaccination-search-row > button { align-self: flex-end; } }
  .patient-records-page .medication-filter-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 14px 0; }
  .patient-records-page .medication-filter-bar select,
  .patient-records-page .medication-date-filter > button { min-height: 42px; padding: 0 12px; border: 1px solid #dce7e3; border-radius: 8px; background: #fff; color: var(--primary-hover, #0f6764); font: inherit; font-size: 13px; }
  .patient-records-page .medication-search { display: flex; min-width: 260px; min-height: 42px; flex: 1 1 320px; align-items: center; gap: 9px; padding: 0 12px; border: 1px solid #dce7e3; border-radius: 8px; background: #fff; color: var(--text-muted, #4f6b69); }
  .patient-records-page .medication-search > span { font-size: 20px; line-height: 1; }
  .patient-records-page .medication-search input { width: 100%; min-width: 0; border: 0; outline: 0; background: transparent; color: #173d4a; font: inherit; font-size: 13px; }
  .patient-records-page .medication-search input::placeholder { color: #81918d; }
  .patient-records-page .patient-record-lab-results .medication-filter-select { width: 132px; flex: 0 1 132px; }
  .patient-records-page .patient-record-lab-results .medication-date-filter { width: 132px; flex: 0 0 132px; }
  .patient-records-page .patient-record-lab-results .medication-date-filter > button { width: 100%; justify-content: space-between; }
  .patient-records-page .medication-date-filter { position: relative; }
  .patient-records-page .medication-date-filter > button { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; }
  .patient-records-page .medication-date-icon { display: inline-flex; width: 13px; height: 13px; flex: 0 0 13px; }
  .patient-records-page .medication-date-icon svg { width: 13px; height: 13px; }
  .patient-records-page .medication-date-popover { position: absolute; z-index: 8; top: calc(100% + 6px); right: 0; display: grid; width: min(290px, calc(100vw - 32px)); gap: 11px; padding: 14px; border: 1px solid #dce7e3; border-radius: 9px; background: #fff; box-shadow: 0 8px 24px color-mix(in srgb, var(--primary, #137a76) 10.2%, transparent); }
  .patient-records-page .medication-date-popover .system-date-range-field { display: grid; gap: 5px; color: #334155; font-size: 12px; font-weight: 500; }
  .patient-records-page .medication-date-popover input { min-height: 36px; padding: 0 8px; border: 1px solid #dce7e3; border-radius: 6px; color: #173d4a; font: inherit; }
  .patient-records-page .medication-date-popover > button { justify-self: start; padding: 4px 0; border: 0; background: transparent; color: var(--primary-hover, #0f6764); font: inherit; font-size: 13px; cursor: pointer; }
  .patient-records-page .visit-detail-panel.medication-detail-panel { inset: 0 0 0 auto; width: min(560px, 100vw); overflow: hidden; border-radius: 0; }
  .patient-records-page .medication-detail-header { padding: 16px 22px 0; background: #fff; }
  .patient-records-page .medication-detail-heading { display: flex; justify-content: space-between; align-items: center; gap: 11px; }
  .patient-records-page .medication-detail-heading h2 { margin: 0; color: #123e38; font-size: 17px; font-weight: 750; }
  .patient-records-page .medication-detail-heading .visit-detail-close { min-width: 54px; min-height: 30px; border: 1px solid #daebe4; border-radius: 8px; background: #f8fcfa; }
  .patient-records-page .medication-detail-summary { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 12px 0 10px; border-bottom: 1px solid #edf4f0; }
  .patient-records-page .medication-detail-summary h3 { margin: 0; color: #123e38; font-size: 17px; line-height: 1.25; overflow-wrap: anywhere; }
  .patient-records-page .medication-detail-summary p { margin: 2px 0 0; color: #455c56; font-size: 12px; }
  .patient-records-page .medication-status-pill { flex: 0 0 auto; margin-top: 3px; padding: 2px 8px; border-radius: 999px; background: #ddf4eb; color: #115b4d; font-size: 11px; font-weight: 700; text-transform: capitalize; }
  .patient-records-page .medication-status-pill.completed { background: #e2f7eb; color: #146447; }
  .patient-records-page .medication-status-pill.discontinued, .patient-records-page .medication-status-pill.archived { background: #fcefed; color: #a33b2e; }
  .patient-records-page .medication-status-pill.on_hold { background: #fff4dc; color: #805600; }
  .patient-records-page .medication-detail-example { margin-top: 6px; color: #785508; font-size: 11px; }
  .patient-records-page .medication-detail-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; padding: 12px 18px 12px; }
  .patient-records-page .medication-detail-section { margin-inline: 6px; padding: 10px 6px; border-bottom: 1px solid #edf4f0; }
  .patient-records-page :is(.medication-detail-section, .medication-history-expanded) h3 { margin: 0 0 6px; color: #123e38; font-size: 13px; }
  .patient-records-page .medication-prescription-section { overflow: hidden; margin: 0; padding: 0; border: 1px solid #edf4f0; border-radius: 9px; background: #fff; }
  .patient-records-page .medication-prescription-section > h3 { margin: 0; padding: 4px 12px; background: #ddf4eb; }
  .patient-records-page .medication-dosing-grid { position: relative; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 34px; padding: 9px 13px; }
  .patient-records-page .medication-dosing-grid::before { position: absolute; inset: 9px auto 9px 50%; width: 1px; background: #daebe4; content: ''; }
  .patient-records-page .medication-dates-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); padding: 8px 1px; border-top: 1px solid #edf4f0; }
  .patient-records-page :is(.medication-dosing-grid, .medication-dates-grid) > div { display: grid; align-content: start; gap: 2px; min-width: 0; }
  .patient-records-page .medication-dates-grid > div { padding-inline: 12px; }
  .patient-records-page .medication-dates-grid > div + div { border-left: 1px solid #daebe4; }
  .patient-records-page :is(.medication-dosing-grid, .medication-dates-grid) :is(span, small) { color: #455c56; font-size: 11px; line-height: 1.3; }
  .patient-records-page :is(.medication-dosing-grid, .medication-dates-grid) strong { color: #123e38; font-size: 12px; line-height: 1.35; overflow-wrap: anywhere; }
  .patient-records-page .medication-linked-plan { display: flex; width: calc(100% - 12px); box-sizing: border-box; align-items: center; justify-content: space-between; gap: 10px; margin: 9px 6px 0; padding: 8px 12px; border: 1px solid #ddefe6; border-radius: 8px; background: #eefaf5; color: #123e38; font: inherit; text-align: left; }
  .patient-records-page button.medication-linked-plan:hover { background: #ddf4eb; }
  .patient-records-page .medication-linked-plan > div { display: grid; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
  .patient-records-page .medication-linked-plan strong { font-size: 13px; }
  .patient-records-page .medication-linked-plan span { color: #455c56; font-size: 11px; }
  .patient-records-page .medication-linked-plan .medication-plan-chevron { color: #115b4d; font-size: 20px; line-height: 1; }
  .patient-records-page .medication-instructions-section > ul { display: grid; gap: 3px; margin: 0; padding-left: 16px; color: #354c46; font-size: 11px; line-height: 1.45; }
  .patient-records-page .medication-instructions-section > p { margin: 0; color: #455c56; font-size: 12px; }
  .patient-records-page .medication-history-entry { padding: 4px 0; }
  .patient-records-page .medication-history-entry + .medication-history-entry { margin-top: 2px; padding-top: 7px; border-top: 1px solid #edf4f0; }
  .patient-records-page .medication-history-entry > div { display: grid; gap: 1px; }
  .patient-records-page .medication-history-entry strong { color: #123e38; font-size: 12px; text-transform: capitalize; }
  .patient-records-page .medication-history-entry small { color: #354c46; font-size: 11px; line-height: 1.4; }
  .patient-records-page .medication-history-expanded { padding: 10px 12px 0; }
  .patient-records-page .medication-history-expanded > p { margin: 0; color: #354c46; font-size: 12px; }
  .patient-records-page .medication-detail-actions { display: flex; flex: 0 0 auto; flex-wrap: wrap; justify-content: space-between; gap: 8px; padding: 16px 24px max(22px, env(safe-area-inset-bottom)); border-top: 1px solid #edf4f0; background: #fff; }
  .patient-records-page .medication-detail-actions > p { flex-basis: 100%; margin: 0; color: #b42318; font-size: 12px; }
  .patient-records-page .medication-detail-actions > button { min-height: 34px; padding: 4px 10px; border: 1px solid #daebe4; border-radius: 7px; background: #eefaf5; color: #115b4d; font: inherit; font-size: 11px; font-weight: 700; }
  .patient-records-page .medication-detail-actions > button.medication-archive-button:not(.is-restore) { border-color: #efc9c4; background: #fffcfb; color: #a52b23; }
  .patient-records-page .medication-detail-actions > button:disabled { opacity: .55; cursor: not-allowed; }
  .patient-records-page .medication-detail-panel button:focus-visible { outline: 2px solid var(--primary, #137a76); outline-offset: -2px; }
  .patient-records-page .vaccine-filter-count { font-size: 12px; font-weight: 600; opacity: .82; }
  .patient-records-page .vaccine-overdue-notice { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 10px 0 12px; padding: 10px 13px; border: 1px solid #efd181; border-radius: 10px; background: #fff4c9; color: #86540a; font-size: 13px; line-height: 1.5; }
  .patient-records-page .vaccine-overdue-notice strong { font-weight: 750; }
  .patient-records-page .vaccine-overdue-action { flex: 0 0 auto; min-height: 36px; padding: 0 12px; border: 1px solid #e3d4aa; border-radius: 8px; background: #fff; color: #81500a; font: inherit; font-size: 12px; font-weight: 650; cursor: pointer; }
  @media (max-width: 640px) {
    .patient-records-page .vaccine-overdue-notice { align-items: flex-start; flex-direction: column; }
  }
  .patient-records-page .vaccine-share-state { display: inline-flex; align-items: center; gap: 5px; color: #62736f; font-size: 12px; font-weight: 600; }
  .patient-records-page .vaccine-share-state.shared { color: var(--primary-hover, #0f6764); }
  .patient-records-page .vaccine-detail-tabs { display: flex; gap: 5px; padding: 0 18px; border-bottom: 1px solid #e5eeeb; }
  .patient-records-page .vaccine-detail-tabs button { min-height: 42px; padding: 0 12px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: #627779; font: inherit; font-size: 13px; cursor: pointer; }
  .patient-records-page .vaccine-detail-tabs button.active { border-bottom-color: var(--primary, #137a76); color: var(--primary-hover, #0f6764); font-weight: 700; }
  .patient-records-page .vaccine-detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 15px 18px; padding: 17px 19px; }
  .patient-records-page .vaccine-detail-field { display: grid; min-width: 0; gap: 5px; }
  .patient-records-page .vaccine-detail-field span { color: #647a7c; font-size: 12px; }
  .patient-records-page .vaccine-detail-field strong { overflow-wrap: anywhere; color: #23434b; font-size: 14px; font-weight: 650; }
  .patient-records-page .vaccine-review-warning { display: flex; align-items: flex-start; gap: 9px; margin: 0 18px 14px; padding: 11px 12px; border: 1px solid #f2d483; border-radius: 9px; background: #fffbeb; color: #9a5a06; font-size: 13px; line-height: 1.45; }
  .patient-records-page .vaccine-review-warning svg { width: 17px; height: 17px; flex: 0 0 auto; }
  .patient-records-page .vaccine-detail-actions { display: flex; flex-wrap: wrap; gap: 8px; padding: 14px 18px; border-top: 1px solid #e9efed; }
  .patient-records-page .vaccine-detail-actions button { min-height: 40px; padding: 0 13px; border: 1px solid var(--border, #d4e9e6); border-radius: 7px; background: #fff; color: var(--primary-hover, #0f6764); font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; }
  .patient-records-page .vaccine-detail-actions button.primary { border-color: var(--primary, #137a76); background: var(--primary-hover, #0f6764); color: #fff; }
  .patient-records-page .vaccine-detail-actions button:disabled { opacity: .55; cursor: not-allowed; }
  .patient-records-page .vaccine-audit-list { display: grid; gap: 9px; padding: 16px 18px; }
  .patient-records-page .vaccine-audit-item { display: flex; justify-content: space-between; gap: 12px; padding: 11px 12px; border: 1px solid #e5eeeb; border-radius: 8px; background: #fafbf8; color: #38555a; font-size: 13px; }
  .patient-records-page .vaccine-audit-item time { color: #74898c; text-align: right; white-space: nowrap; }
  .patient-records-page .vaccine-upload-input { display: block; max-width: 100%; margin-top: 9px; color: #526b70; font-size: 13px; }
  .patient-records-page .vaccine-verify-note { margin: 0 0 14px; color: #61777d; font-size: 13px; line-height: 1.5; }
  .patient-records-page .vaccine-verify-attestation { display: flex; align-items: flex-start; gap: 10px; margin-top: 15px; padding: 12px; border: 1px solid #dce9e6; border-radius: 9px; background: #fafbf8; color: #38555a; font-size: 13px; line-height: 1.5; cursor: pointer; }
  .patient-records-page .vaccine-verify-attestation input { width: 18px; height: 18px; flex: 0 0 18px; margin: 1px 0 0; accent-color: var(--primary, #137a76); }
  .patient-records-page .vaccine-verify-meaning { margin-top: 13px; padding: 11px 12px; border: 1px solid #b7d5ff; border-radius: 9px; background: #eff6ff; color: #1d4ed8; font-size: 12px; line-height: 1.5; }
  .patient-records-page .vaccine-verify-meaning strong { display: block; margin-bottom: 4px; }
  .patient-records-page .vaccine-verify-error { margin-top: 11px; color: #b42318; font-size: 13px; }
  .patient-records-page .visit-owner-sharing { display: flex; align-items: flex-start; gap: 11px; margin-top: 14px; padding: 13px; border: 1px solid var(--border, #d4e9e6); border-radius: 10px; background: #eff9f6; }
  .patient-records-page .visit-owner-sharing-copy { flex: 1; min-width: 0; }
  .patient-records-page .visit-owner-sharing-copy strong { display: block; color: var(--primary-hover, #0f6764); font-size: 14px; }
  .patient-records-page .visit-owner-sharing-copy p { margin: 4px 0 0; color: #334155; font-size: 13px; line-height: 1.5; }
  .patient-records-page .visit-owner-sharing button { min-height: 40px; padding: 0 11px; border: 1px solid var(--border, #d4e9e6); border-radius: 7px; background: #fff; color: var(--primary-hover, #0f6764); font: inherit; font-size: 12px; font-weight: 650; cursor: pointer; white-space: nowrap; }
  .patient-records-page .visit-detail-panel.visit-checkup-panel {
    --visit-section-edge: var(--border, #d4e9e6);
    --visit-section-header: var(--hover-band, #e6f5f2);
    width: min(576px, 100vw);
    border-radius: 14px 0 0 14px;
  }
  .patient-records-page .visit-checkup-panel .visit-detail-header { margin: 0 24px; padding: 18px 6px 15px; }
  .patient-records-page .visit-checkup-panel .visit-detail-title-row { gap: 8px 12px; }
  .patient-records-page .visit-checkup-panel .visit-detail-title-row h2 { font-size: 23px; overflow-wrap: anywhere; }
  .patient-records-page .visit-checkup-panel .visit-detail-close { min-height: 36px; min-width: 62px; border: 1px solid var(--visit-section-edge); background: var(--hover-row, #f4fbfa); }
  .patient-records-page .visit-checkup-panel .visit-detail-status { padding: 3px 8px; border-radius: 999px; background: var(--visit-section-header); font-size: 12px; }
  .patient-records-page .visit-checkup-panel:is([data-visit-status="cancelled"], [data-visit-status="canceled"]) :is(.visit-detail-status, .visit-panel-status) { background: #ffedeb; color: #a62925 !important; }
  .patient-records-page .visit-checkup-panel:is([data-visit-status="cancelled"], [data-visit-status="canceled"]) .visit-detail-status .status-indicator-dot { background: #c8342d !important; }
  .patient-records-page .visit-checkup-panel .visit-detail-body { display: grid; grid-auto-rows: max-content; align-content: start; gap: 20px; padding: 17px 13px 24px 24px; }
  .patient-records-page .visit-checkup-panel :is(.visit-information-section, .visit-pricing-section, .visit-detail-disclosure) {
    overflow: hidden;
    padding: 0;
    border: 1px solid var(--visit-section-edge);
    border-radius: 11px;
    background: var(--hover-row, #f4fbfa);
  }
  .patient-records-page .visit-checkup-panel :is(.visit-information-section, .visit-pricing-section) > h3,
  .patient-records-page .visit-checkup-panel .visit-detail-disclosure summary strong {
    display: block;
    margin: 0;
    padding: 5px 15px;
    background: var(--visit-section-header);
    color: var(--ink, #0d4a48);
    font-size: 16px;
    line-height: 1.25;
  }
  .patient-records-page .visit-checkup-panel :is(.visit-detail-rows, .visit-service-pricing) { padding: 6px 16px 9px; border: 0; border-radius: 0; background: transparent; }
  .patient-records-page .visit-checkup-panel :is(.visit-detail-rows, .visit-service-pricing) > div {
    grid-template-columns: minmax(0, .95fr) minmax(0, 1.25fr);
    align-items: stretch;
    gap: 0;
    min-height: 27px;
    padding: 0;
    border: 0;
    font-size: 13px;
  }
  .patient-records-page .visit-checkup-panel :is(.visit-detail-rows, .visit-service-pricing) > div > * { align-content: center; padding-block: 4px; }
  .patient-records-page .visit-checkup-panel :is(.visit-detail-rows, .visit-service-pricing) > div > :last-child { border-left: 1px solid var(--visit-section-edge); padding-inline-start: clamp(9px, 2.5vw, 30px); font-size: inherit; }
  .patient-records-page .visit-checkup-panel .visit-detail-rows .visit-panel-status { margin-block: 0; padding: 2px 9px; border-left: 0; align-self: center; }
  .patient-records-page .visit-checkup-panel .visit-detail-rows .visit-status-cell { display: flex; align-items: center; }
  .patient-records-page .visit-checkup-panel .visit-detail-disclosure summary { position: relative; display: block; min-height: 0; }
  .patient-records-page .visit-checkup-panel .visit-detail-disclosure summary > span { display: block; }
  .patient-records-page .visit-checkup-panel .visit-detail-disclosure summary small { display: block; padding: 9px 34px 9px 15px; color: var(--text-muted, #4f6b69); font-size: 13px; }
  .patient-records-page .visit-checkup-panel .visit-detail-disclosure summary::after { position: absolute; top: 4px; right: 15px; }
  .patient-records-page .visit-checkup-panel .visit-attachments-section summary::after { top: auto; bottom: 8px; }
  .patient-records-page .visit-checkup-panel .visit-related-records { padding: 0 10px 12px; gap: 6px 12px; }
  .patient-records-page .visit-checkup-panel .visit-related-records button { min-height: 39px; gap: 8px; padding-inline: 12px; border-radius: 10px; font-size: 13px; }
  .patient-records-page .visit-checkup-panel .visit-related-records button span:last-child { min-width: 25px; margin-left: auto; background: var(--visit-section-header); }
  .patient-records-page .visit-checkup-panel .visit-related-records button::after { content: '›'; color: var(--primary-hover, #0f6764); font-size: 18px; line-height: 1; }
  .patient-records-page .visit-checkup-panel .visit-attachments-section > :not(summary) { margin-inline: 15px; }
  .patient-records-page .visit-checkup-panel .visit-attachments-section > :last-child:not(summary) { margin-bottom: 10px; }
  .patient-records-page .visit-checkup-panel .visit-owner-sharing { align-items: center; flex-wrap: wrap; gap: 12px 20px; margin-top: 0; padding: 14px 20px; background: var(--visit-section-header); }
  .patient-records-page .visit-checkup-panel .visit-owner-sharing-copy { flex-basis: 190px; }
  .patient-records-page .visit-checkup-panel .visit-owner-sharing-copy strong { font-size: 16px; }
  .patient-records-page .visit-checkup-panel .visit-owner-sharing button { min-height: 36px; padding-inline: 16px; border-color: var(--primary, #137a76); background: var(--primary, #137a76); color: #fff; }
  .patient-records-page .visit-checkup-panel .visit-owner-sharing button:hover { background: var(--primary-hover, #0f6764); }
  .patient-records-page .visit-checkup-panel :is(button, summary):focus-visible { outline: 2px solid var(--primary, #137a76); outline-offset: -2px; }
  @media (max-width: 480px) {
    .patient-records-page .visit-checkup-panel .visit-detail-header { margin-inline: 12px; }
    .patient-records-page .visit-checkup-panel .visit-detail-body { gap: 14px; padding-inline: 12px; }
  }
  @media (max-width: 900px) {
    .patient-records-page:has(.visit-detail-panel) .records-detail,
    .patient-records-page:has(.visit-detail-panel) .records-detail-topbar,
    .patient-records-page:has(.vaccine-detail-panel) .records-detail,
    .patient-records-page:has(.vaccine-detail-panel) .records-detail-topbar { width: 100%; }
    .patient-records-page .visit-detail-panel { width: min(460px, 100vw); box-shadow: -10px 0 32px rgba(20, 48, 43, .12); }
    .patient-records-page .vaccine-detail-panel { width: min(460px, 100vw); box-shadow: -8px 0 25px color-mix(in srgb, var(--primary, #137a76) 14.1%, transparent); }
    .patient-records-page:has(.medication-detail-panel) .records-detail,
    .patient-records-page:has(.medication-detail-panel) .records-detail-topbar { width: 100%; }
  }
  @media (max-width: 480px) {
    .patient-records-page .detail-visit-button { grid-template-columns: 70px minmax(0, 1fr) auto 16px; }
    .patient-records-page .detail-visit-button .visit-type-pill { display: none; }
    .patient-records-page .visit-detail-exam { grid-template-columns: 1fr; }
    .patient-records-page .vaccine-detail-grid { grid-template-columns: 1fr; }
    .patient-records-page .medication-date-popover { right: auto; left: 0; }
  }
  @media (max-width: 360px) {
    .patient-records-page .visit-related-records { grid-template-columns: 1fr; }
  }
  .patient-records-page .detail-quick-actions { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 8px; }
  .patient-records-page .detail-quick-actions button { display: grid; justify-items: center; gap: 7px; min-height: 66px; padding: 9px 5px; border: 1px solid #e1ebef; border-radius: 8px; background: #fff; color: #254652; font: inherit; font-size: 11px; cursor: pointer; }
  .patient-records-page .detail-quick-actions button.patient-primary-add { border-color: var(--primary, #137a76); background: var(--primary-hover, #0f6764); color: #fff; }
  .patient-records-page .detail-quick-actions svg { width: 18px; height: 18px; color: var(--ink, #0d4a48); }
  .patient-records-page .detail-quick-actions button.patient-primary-add svg { color: #fff; }
  .patient-records-page .records-status-system { gap: 6px; padding: 0; border-radius: 0; background: transparent; font-size: 12px; font-weight: 600; line-height: 1.2; }
  .patient-records-page .records-status-system .status-indicator-dot { width: 8px; height: 8px; flex-basis: 8px; }
  .patient-records-page .patient-edit-backdrop { position: fixed; z-index: 100; inset: 0; display: grid; place-items: center; overflow-y: auto; padding: 20px; background: rgba(12,30,36,.36); }
  .patient-records-page .patient-edit-dialog { display: flex; flex-direction: column; width: min(670px,100%); max-height: calc(100vh - 40px); overflow: hidden; border: 1px solid #dfe9ed; border-radius: 11px; background: #fff; box-shadow: 0 20px 60px rgba(14,43,53,.22); color: #193a47; }
  .patient-records-page .patient-edit-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; padding: 15px 20px 12px; border-bottom: 1px solid #e6eef1; }
  .patient-records-page .patient-edit-header h2 { margin: 0; color: #193a47; font-size: 20px; }
  .patient-records-page .patient-edit-header p { margin: 4px 0 0; color: #526c79; font-size: 12px; }
  .patient-records-page .patient-edit-close { display: grid; width: 30px; height: 30px; flex: 0 0 auto; place-items: center; border: 0; border-radius: 6px; background: transparent; color: #45616d; cursor: pointer; }
  .patient-records-page .patient-edit-close svg { width: 17px; height: 17px; }
  .patient-records-page .patient-edit-body { overflow-y: auto; padding: 12px 18px; }
  .patient-records-page .patient-edit-summary { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; padding: 9px; border: 1px solid #e5eeef; border-radius: 8px; background: #f3f8f7; }
  .patient-records-page .patient-edit-summary img { width: 52px; height: 52px; flex: 0 0 52px; border-radius: 50%; object-fit: cover; }
  .patient-records-page .patient-edit-summary-name { color: #1c414d; font-size: 15px; font-weight: 700; }
  .patient-records-page .patient-edit-summary-meta { margin-top: 3px; color: #425f6c; font-size: 11px; }
  .patient-records-page .patient-edit-summary-meta span { padding: 0 5px; color: var(--ink, #0d4a48); }
  .patient-records-page .patient-edit-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 10px 13px; }
  .patient-records-page .patient-edit-field { display: grid; gap: 5px; min-width: 0; color: #294956; font-size: 11px; font-weight: 650; }
  .patient-records-page .patient-edit-field.wide { grid-column: 1 / -1; }
  .patient-records-page .patient-edit-field input, .patient-records-page .patient-edit-field select, .patient-records-page .patient-edit-field textarea { width: 100%; min-width: 0; min-height: 34px; padding: 7px 10px; border: 1px solid #cfdee5; border-radius: 6px; outline: none; background: #fff; color: #243f4b; font: inherit; font-size: 12px; font-weight: 400; }
  .patient-records-page .patient-edit-field input:focus, .patient-records-page .patient-edit-field select:focus, .patient-records-page .patient-edit-field textarea:focus { border-color: var(--primary, #137a76); box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary, #137a76) 12.5%, transparent); }
  .patient-records-page .patient-edit-field textarea { min-height: 48px; resize: vertical; }
  .patient-records-page .patient-edit-field input:disabled { background: #f0f3f4; color: #6b818b; }
  .patient-records-page .patient-edit-required { color: #d83740; }
  .patient-records-page .patient-edit-error { grid-column: 1 / -1; color: #bd2632; font-size: 12px; }
  .patient-records-page .patient-edit-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 18px; border-top: 1px solid #e6eef1; }
  .patient-records-page .patient-edit-footer button { min-height: 34px; padding: 0 14px; border: 1px solid #d2e0e5; border-radius: 6px; background: #fff; color: #365663; font: inherit; font-size: 12px; font-weight: 650; cursor: pointer; }
  .patient-records-page .patient-edit-footer button[type="submit"] { border-color: var(--primary, #137a76); background: var(--primary-hover, #0f6764); color: #fff; }
  .patient-records-page .patient-edit-pet-dialog { width: min(670px,100%); max-height: min(87dvh,830px); border: 0; border-radius: 16px; color: var(--ink, #0d4a48); }
  .patient-records-page .patient-edit-pet-header { position: relative; isolation: isolate; min-height: 84px; align-items: center; overflow: hidden; padding: 15px 24px; border: 0; background: linear-gradient(110deg,var(--primary-hover, #0f6764),var(--primary-hover, #0f6764)); }
  .patient-records-page .patient-edit-pet-header::after { position: absolute; z-index: -1; top: -120px; right: 4%; width: 45%; height: 215px; border-radius: 0 0 50% 50%; background: var(--primary-hover, #0f6764); content: ''; transform: rotate(9deg); opacity: .55; }
  .patient-records-page .patient-edit-pet-header h2 { color: #fff; font-size: 26px; line-height: 1.15; font-weight: 800; }
  .patient-records-page .patient-edit-pet-header p { margin-top: 5px; color: var(--text-muted, #4f6b69); font-size: 15px; line-height: 1.4; }
  .patient-records-page .patient-edit-pet-header .patient-edit-close { width: 42px; height: 42px; border-radius: 10px; background: #fff; color: var(--ink, #0d4a48); }
  .patient-records-page .patient-edit-pet-header .patient-edit-close svg { width: 20px; height: 20px; }
  .patient-records-page .patient-edit-pet-body { display: grid; grid-auto-rows: max-content; flex: 1 1 auto; min-height: 0; align-content: start; gap: 12px; overflow-y: auto; padding: 17px 22px 18px; }
  .patient-records-page .patient-edit-pet-body > * { min-height: max-content; }
  .patient-records-page .patient-edit-pet-summary { display: flex; align-items: center; gap: 16px; min-height: 96px; margin: 0; padding: 11px 15px; border: 1px solid var(--border, #d4e9e6); border-radius: 13px; background: linear-gradient(110deg,#eff7f2,var(--hover-band, #e6f5f2)); }
  .patient-records-page .patient-edit-pet-photo, .patient-records-page .patient-edit-pet-placeholder { display: grid; width: 78px; height: 78px; flex: 0 0 78px; place-items: center; overflow: hidden; border-radius: 13px; object-fit: cover; background: var(--hover-band, #e6f5f2); color: var(--ink, #0d4a48); font-size: 28px; font-weight: 800; }
  .patient-records-page .patient-edit-pet-summary .patient-edit-summary-name { color: var(--ink, #0d4a48); font-size: 27px; font-weight: 800; }
  .patient-records-page .patient-edit-pet-summary .patient-edit-summary-meta { margin-top: 5px; color: var(--primary-hover, #0f6764); font-size: 15px; }
  .patient-records-page .patient-edit-section { min-height: max-content; overflow: hidden; border: 1px solid var(--border, #d4e9e6); border-radius: 15px; background: linear-gradient(180deg,#fff,#fcfdfc); }
  .patient-records-page .patient-edit-section > h3 { margin: 0; padding: 10px 16px; background: linear-gradient(100deg,var(--hover-row, #f4fbfa),var(--hover-band, #e6f5f2)); color: var(--ink, #0d4a48); font-size: 19px; font-weight: 800; }
  .patient-records-page .patient-edit-section > .patient-edit-grid { padding: 11px 15px 14px; gap: 9px 16px; }
  .patient-records-page .patient-edit-pet-dialog .patient-edit-field { gap: 5px; color: var(--ink, #0d4a48); font-size: 14px; font-weight: 750; }
  .patient-records-page .patient-edit-pet-dialog .patient-edit-field input, .patient-records-page .patient-edit-pet-dialog .patient-edit-field select, .patient-records-page .patient-edit-pet-dialog .patient-edit-field textarea { min-height: 44px; padding: 9px 12px; border-color: #cbd4dd; border-radius: 8px; color: #273548; font-size: 15px; }
  .patient-records-page .patient-edit-pet-dialog .patient-edit-field textarea { min-height: 90px; }
  .patient-records-page .patient-edit-pet-dialog .patient-edit-field input:disabled { background: #eef2f3; color: #718096; }
  .patient-records-page .patient-edit-status-control { position: relative; display: block; }
  .patient-records-page .patient-edit-status-control select { color: transparent !important; }
  .patient-records-page .patient-edit-status-control select option { color: #273548; }
  .patient-records-page .patient-edit-status-pill { position: absolute; z-index: 1; top: 50%; left: 12px; padding: 4px 11px; transform: translateY(-50%); border-radius: 999px; background: #eef1f0; color: var(--text-muted, #4f6b69); font-size: 13px; font-weight: 750; line-height: 1.2; pointer-events: none; }
  .patient-records-page .patient-edit-status-pill.is-active { background: var(--hover-band, #e6f5f2); color: var(--primary-hover, #0f6764); }
  .patient-records-page .patient-edit-pet-dialog .patient-edit-footer { gap: 10px; padding: 14px 26px; border-color: #e1e9e5; }
  .patient-records-page .patient-edit-pet-dialog .patient-edit-footer button { min-height: 44px; padding: 0 20px; border-color: var(--border, #d4e9e6); border-radius: 9px; color: var(--ink, #0d4a48); font-size: 14px; }
  .patient-records-page .patient-edit-pet-dialog .patient-edit-footer button[type="submit"] { border-color: var(--primary, #137a76); background: linear-gradient(110deg,var(--primary-hover, #0f6764),var(--primary-hover, #0f6764)); color: #fff; }
  .patient-records-page .owner-edit-dialog { width: min(680px,100%); }
  .patient-records-page .owner-edit-header h2 { font-size: 22px; }
  .patient-records-page .owner-edit-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 13px 18px; }
  .patient-records-page .owner-edit-field { display: grid; gap: 6px; min-width: 0; color: #213d47; font-size: 13px; font-weight: 650; }
  .patient-records-page .owner-edit-field.wide { grid-column: 1 / -1; }
  .patient-records-page .owner-edit-field input,
  .patient-records-page .owner-edit-field select,
  .patient-records-page .owner-edit-field textarea { width: 100%; min-width: 0; min-height: 39px; padding: 8px 11px; border: 1px solid #cfdee5; border-radius: 7px; outline: none; background: #fff; color: #294956; font: inherit; font-size: 13px; font-weight: 400; }
  .patient-records-page .owner-edit-field textarea { min-height: 56px; resize: vertical; }
  .patient-records-page .owner-edit-field input:focus,
  .patient-records-page .owner-edit-field select:focus,
  .patient-records-page .owner-edit-field textarea:focus { border-color: var(--primary, #137a76); box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary, #137a76) 12.5%, transparent); }
  .patient-records-page .owner-edit-required { color: #d83740; }
  .patient-records-page .owner-edit-phone { display: grid; grid-template-columns: 78px minmax(0,1fr); gap: 7px; }
  .patient-records-page .owner-edit-app { display: flex; grid-column: 1 / -1; align-items: center; width: 100%; gap: 12px; padding: 12px; border: 1px solid #e0efeb; border-radius: 8px; background: #f1f8f6; color: #294956; }
  .patient-records-page .owner-edit-app-icon { display: grid; width: 34px; height: 34px; flex: 0 0 34px; place-items: center; border-radius: 8px; background: var(--primary-hover, #0f6764); color: #fff; }
  .patient-records-page .owner-edit-app-icon svg { width: 18px; height: 18px; }
  .patient-records-page .owner-edit-app strong,
  .patient-records-page .owner-edit-app span { display: block; }
  .patient-records-page .owner-edit-app strong { font-size: 13px; }
  .patient-records-page .owner-edit-app span { margin-top: 4px; color: var(--primary-hover, #0f6764); font-size: 11px; }
  .patient-records-page .owner-edit-app p { margin-top: 4px; color: #617985; font-size: 11px; }
  .patient-records-page .owner-edit-app-arrow { margin-left: auto; color: #718892; font-size: 22px; }
  .patient-records-page .owner-profile-dialog { width: min(680px,100%); }
  .patient-records-page .owner-profile-header h2 { font-size: 22px; }
  .patient-records-page .owner-profile-header p { font-size: 14px; }
  .patient-records-page .owner-profile-body { padding: 16px 22px; }
  .patient-records-page .owner-profile-summary { display: flex; align-items: center; gap: 13px; padding: 14px; border: 1px solid #dce8e8; border-radius: 11px; background: #fafbf8; }
  .patient-records-page .owner-profile-summary > div { display: grid; gap: 4px; }
  .patient-records-page .owner-profile-summary > div strong { color: #193a47; font-size: 18px; }
  .patient-records-page .owner-profile-summary > div span { color: #647980; font-size: 14px; }
  .patient-records-page .owner-profile-linked { margin-left: auto; padding: 6px 11px; border-radius: 18px; background: #dcfce7; color: var(--primary-hover, #0f6764); font-size: 12px; font-weight: 650; white-space: nowrap; }
  .patient-records-page .owner-profile-fields { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 15px 24px; padding: 17px 0; }
  .patient-records-page .owner-profile-fields > div { display: grid; gap: 4px; min-width: 0; }
  .patient-records-page .owner-profile-fields > div > span { color: #71858a; font-size: 13px; }
  .patient-records-page .owner-profile-fields > div > strong { overflow-wrap: anywhere; color: #193a40; font-size: 14px; font-weight: 600; }
  .patient-records-page .owner-profile-pets-heading { padding: 0 0 7px; border-bottom: 1px solid #dfe8e9; color: #193a40; font-size: 14px; font-weight: 700; }
  .patient-records-page .owner-profile-pet { display: flex; align-items: center; gap: 12px; padding: 12px 0; }
  .patient-records-page .owner-profile-pet-avatar { display: block; width: 44px; height: 44px; flex: 0 0 44px; border-radius: 50%; object-fit: cover; background: var(--hover-band, #e6f5f2); }
  .patient-records-page .owner-profile-pet > div { display: grid; flex: 1; gap: 4px; }
  .patient-records-page .owner-profile-pet > div strong { color: #193a40; font-size: 14px; }
  .patient-records-page .owner-profile-pet > div span { color: #647980; font-size: 12px; }
  .patient-records-page .owner-profile-footer { padding: 12px 18px; }
  .patient-records-page .owner-profile-footer button:last-child { border-color: var(--primary, #137a76); background: var(--primary-hover, #0f6764); color: #fff; }
  .patient-records-page .import-supporting-document-dialog { width: min(700px,100%); max-height: min(90dvh,900px); border: 0; border-radius: 16px; }
  .patient-records-page .import-document-header { position: relative; isolation: isolate; display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; overflow: hidden; padding: 18px 24px 16px; border: 0; background: linear-gradient(110deg,var(--primary-hover, #0f6764),var(--primary-hover, #0f6764)); }
  .patient-records-page .import-document-header::after { position: absolute; z-index: -1; top: -125px; right: 3%; width: 46%; height: 230px; border-radius: 0 0 50% 50%; background: var(--primary-hover, #0f6764); content: ''; transform: rotate(9deg); opacity: .55; }
  .patient-records-page .import-document-header h2 { margin: 0; color: #fff; font-size: 26px; line-height: 1.15; font-weight: 800; }
  .patient-records-page .import-document-header p { max-width: 560px; margin: 6px 0 0; color: var(--text-muted, #4f6b69); font-size: 14px; line-height: 1.45; }
  .patient-records-page .import-document-close { display: grid; width: 40px; height: 40px; flex: 0 0 40px; place-items: center; border: 0; border-radius: 10px; background: #fff; color: var(--ink, #0d4a48); cursor: pointer; }
  .patient-records-page .import-document-close span, .patient-records-page .import-document-close svg { display: grid; width: 22px; height: 22px; place-items: center; }
  .patient-records-page .import-document-body { flex: 1; min-height: 0; overflow-y: auto; padding: 18px 24px 18px; }
  .patient-records-page .import-document-dropzone { display: grid; min-height: 205px; align-content: center; justify-items: center; gap: 8px; padding: 16px; border: 2px dashed var(--primary, #137a76); border-radius: 14px; background: linear-gradient(120deg,#f4faf6,var(--hover-row, #f4fbfa)); text-align: center; }
  .patient-records-page .import-document-dropzone > svg { width: 36px; height: 36px; color: var(--ink, #0d4a48); }
  .patient-records-page .import-document-dropzone > strong { max-width: 100%; margin-top: 2px; overflow: hidden; color: var(--ink, #0d4a48); font-size: 18px; font-weight: 800; text-overflow: ellipsis; white-space: nowrap; }
  .patient-records-page .import-document-dropzone > span { color: var(--text-muted, #4f6b69); font-size: 13px; }
  .patient-records-page .import-document-dropzone > div { display: flex; flex-wrap: wrap; justify-content: center; gap: 11px; margin-top: 9px; }
  .patient-records-page .import-document-primary, .patient-records-page .import-document-secondary { min-height: 46px; padding: 0 18px; border: 1px solid var(--primary, #137a76); border-radius: 10px; background: linear-gradient(110deg,var(--primary-hover, #0f6764),var(--primary-hover, #0f6764)); color: #fff; font: inherit; font-size: 14px; font-weight: 750; cursor: pointer; }
  .patient-records-page .import-document-secondary { border-color: var(--primary, #137a76); background: #fff; color: var(--ink, #0d4a48); }
  .patient-records-page .import-image-fields > label, .patient-records-page .import-document-description { display: grid; align-content: start; gap: 7px; min-width: 0; color: var(--ink, #0d4a48); font-size: 14px; font-weight: 750; }
  .patient-records-page .import-image-fields select { width: 100%; min-width: 0; height: 46px; padding: 0 13px; border: 1px solid #c9d5df; border-radius: 9px; background: #fff; color: #273548; font: inherit; font-size: 14px; }
  .patient-records-page .import-image-fields small { color: var(--text-muted, #4f6b69); font-size: 12px; line-height: 1.45; }
  .patient-records-page .import-document-required { color: #c92d2d; }
  .patient-records-page .import-document-description { margin-top: 16px; }
  .patient-records-page .import-document-description textarea { width: 100%; min-height: 100px; box-sizing: border-box; padding: 12px 14px; border: 1px solid #c9d5df; border-radius: 10px; color: #273548; font: inherit; font-size: 14px; line-height: 1.45; resize: vertical; }
  .patient-records-page .import-document-share { display: flex; align-items: center; gap: 12px; margin-top: 13px; padding: 12px 15px; border: 1px solid var(--border, #d4e9e6); border-radius: 10px; background: var(--hover-row, #f4fbfa); color: var(--ink, #0d4a48); cursor: pointer; }
  .patient-records-page .import-document-share > input { width: 24px; height: 24px; flex: 0 0 24px; accent-color: var(--primary, #137a76); }
  .patient-records-page .import-document-share > span { display: grid; gap: 4px; }
  .patient-records-page .import-document-share strong { font-size: 14px; font-weight: 750; }
  .patient-records-page .import-document-share small { color: var(--text-muted, #4f6b69); font-size: 12px; }
  .patient-records-page .import-document-error { margin-top: 14px; color: #b42318; font-size: 14px; }
  .patient-records-page .import-document-footer { display: flex; flex: 0 0 auto; justify-content: flex-end; gap: 10px; padding: 13px 24px; border-top: 1px solid #e0e8e6; background: #fff; }
  .patient-records-page .import-document-footer button { min-height: 44px; padding: 0 18px; border: 1px solid var(--border, #d4e9e6); border-radius: 10px; background: #fff; color: var(--ink, #0d4a48); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
  .patient-records-page .import-document-footer .import-document-primary { border-color: var(--primary, #137a76); background: linear-gradient(110deg,var(--primary-hover, #0f6764),var(--primary-hover, #0f6764)); color: #fff; }
  .patient-records-page .import-image-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-top: 18px; }
  .patient-records-page .export-report-dialog { width: min(760px, 100%); max-height: calc(100vh - 24px); border-radius: 16px; }
  .patient-records-page .export-report-body { display: grid; gap: 14px; overflow-y: auto; padding: 16px 20px; }
  .patient-records-page .export-report-section { overflow: hidden; border: 1px solid #e0e9e6; border-radius: 11px; }
  .patient-records-page .export-report-section-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 14px; background: #edf6f3; }
  .patient-records-page .export-report-section-heading h3 { margin: 0; color: var(--ink, #0d4a48); font-size: 15px; }
  .patient-records-page .export-report-section-heading p { margin: 3px 0 0; color: #607873; font-size: 12px; }
  .patient-records-page .export-report-check-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px; padding: 10px; }
  .patient-records-page .export-report-check { display: flex; min-height: 44px; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid #dfe8e5; border-radius: 9px; color: var(--ink, #0d4a48); font-size: 13px; cursor: pointer; }
  .patient-records-page .export-report-check input, .patient-records-page .export-report-select-all input, .patient-records-page .export-report-notes input { width: 20px; height: 20px; flex: 0 0 20px; accent-color: var(--primary, #137a76); }
  .patient-records-page .export-report-options-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; padding: 12px; }
  .patient-records-page .export-report-option-label { display: grid; gap: 7px; color: var(--ink, #0d4a48); font-size: 13px; font-weight: 650; }
  .patient-records-page .export-report-option-label select { width: 100%; min-width: 0; min-height: 46px; padding: 0 12px; border: 1px solid #d6e3df; border-radius: 9px; background: #fff; color: var(--ink, #0d4a48); font: inherit; font-size: 14px; }
  .patient-records-page .export-report-format-buttons { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .patient-records-page .export-report-format-buttons button { min-height: 46px; border: 1px solid #d6e3df; border-radius: 9px; background: #fff; color: var(--primary-hover, #0f6764); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
  .patient-records-page .export-report-format-buttons button[aria-pressed="true"] { border-color: var(--primary, #137a76); background: #e7f4f0; color: var(--primary-hover, #0f6764); box-shadow: inset 0 0 0 1px var(--primary, #137a76); }
  .patient-records-page .export-report-notes { display: flex; min-height: 48px; align-items: center; gap: 11px; padding: 9px 12px; border: 1px solid #dfe8e5; border-radius: 9px; background: #f5f9f7; color: var(--ink, #0d4a48); cursor: pointer; }
  .patient-records-page .export-report-notes span { display: grid; gap: 3px; }
  .patient-records-page .export-report-notes strong { font-size: 13px; font-weight: 550; }
  .patient-records-page .export-report-notes small { color: #607873; font-size: 12px; line-height: 1.35; }
  .patient-records-page .export-report-footer { display: flex; justify-content: flex-end; gap: 10px; padding: 12px 20px; border-top: 1px solid #e0e8e6; }
  .patient-records-page .export-report-footer button { min-height: 46px; padding: 0 17px; border: 1px solid #d6e3df; border-radius: 9px; background: #fff; color: var(--ink, #0d4a48); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
  .patient-records-page .export-report-footer button[type="submit"] { border-color: var(--primary, #137a76); background: var(--primary-hover, #0f6764); color: #fff; }
  .patient-records-page .share-owner-dialog { width: min(620px, 100%); max-height: calc(100vh - 32px); border-radius: 14px; }
  .patient-records-page .share-owner-body { display: grid; gap: 9px; overflow-y: auto; padding: 11px 14px; }
  .patient-records-page .share-owner-link-status { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border: 1px solid var(--border, #d4e9e6); border-radius: 10px; background: #eef7f4; color: var(--primary-hover, #0f6764); }
  .patient-records-page .share-owner-link-status strong { display: block; font-size: 13px; }
  .patient-records-page .share-owner-link-status p { margin: 3px 0 0; color: var(--text-muted, #4f6b69); font-size: 12px; line-height: 1.4; }
  .patient-records-page .share-owner-record-section { overflow: hidden; border: 1px solid #dfe9e5; border-radius: 10px; }
  .patient-records-page .share-owner-section-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; }
  .patient-records-page .share-owner-section-heading h3 { margin: 0; color: var(--ink, #0d4a48); font-size: 14px; }
  .patient-records-page .share-owner-section-actions { display: flex; align-items: center; gap: 9px; }
  .patient-records-page .share-owner-section-actions button { min-height: 34px; padding: 0 9px; border: 1px solid var(--border, #d4e9e6); border-radius: 7px; background: #fff; color: var(--ink, #0d4a48); font: inherit; font-size: 11px; font-weight: 650; cursor: pointer; white-space: nowrap; }
  .patient-records-page .share-owner-section-actions button:disabled { color: var(--text-muted, #4f6b69); cursor: not-allowed; }
  .patient-records-page .share-owner-instructions { margin: 0; padding: 0 10px 8px; color: #607873; font-size: 11px; line-height: 1.4; }
  .patient-records-page .share-owner-record-list { display: grid; gap: 5px; max-height: 210px; overflow-y: auto; padding: 0 8px 8px; }
  .patient-records-page .share-owner-record { display: grid; grid-template-columns: 20px minmax(0, 1fr) auto; align-items: center; gap: 9px; min-height: 50px; padding: 7px 9px; border: 1px solid #dce9e5; border-radius: 9px; background: #f0f8f5; color: var(--ink, #0d4a48); cursor: pointer; }
  .patient-records-page .share-owner-record input, .patient-records-page .share-owner-private-note input, .patient-records-page .share-owner-notify input { width: 19px; height: 19px; accent-color: var(--primary, #137a76); }
  .patient-records-page .share-owner-record-info { display: grid; min-width: 0; gap: 3px; }
  .patient-records-page .share-owner-record-info strong { overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
  .patient-records-page .share-owner-record-info small { overflow: hidden; color: #607873; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
  .patient-records-page .share-owner-record time { color: #607873; font-size: 11px; white-space: nowrap; }
  .patient-records-page .share-owner-add-update { margin: 0 8px 9px; padding: 10px; border: 1px dashed var(--border, #d4e9e6); border-radius: 9px; background: #fafbf8; }
  .patient-records-page .share-owner-add-update > button { min-height: 38px; padding: 0 11px; border: 1px solid var(--border, #d4e9e6); border-radius: 8px; background: #fff; color: var(--ink, #0d4a48); font: inherit; font-size: 12px; font-weight: 650; cursor: pointer; }
  .patient-records-page .share-owner-add-update-form { display: grid; gap: 9px; }
  .patient-records-page .share-owner-add-update-form select, .patient-records-page .share-owner-add-update-form input, .patient-records-page .share-owner-add-update-form textarea { width: 100%; min-height: 40px; padding: 8px 10px; border: 1px solid #d6e3df; border-radius: 8px; background: #fff; color: var(--ink, #0d4a48); font: inherit; font-size: 13px; }
  .patient-records-page .share-owner-add-update-form textarea { min-height: 64px; resize: vertical; }
  .patient-records-page .share-owner-add-update-actions { display: flex; justify-content: flex-end; gap: 8px; }
  .patient-records-page .share-owner-add-update-actions button { min-height: 38px; padding: 0 11px; border: 1px solid #d6e3df; border-radius: 8px; background: #fff; color: var(--primary-hover, #0f6764); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
  .patient-records-page .share-owner-add-update-actions button[type="submit"] { border-color: var(--primary, #137a76); background: var(--primary-hover, #0f6764); color: #fff; }
  .patient-records-page .share-owner-message { display: grid; gap: 6px; color: var(--ink, #0d4a48); font-size: 13px; font-weight: 650; }
  .patient-records-page .share-owner-message textarea { width: 100%; min-height: 66px; resize: vertical; padding: 10px 12px; border: 1px solid #d6e3df; border-radius: 9px; color: var(--ink, #0d4a48); font: inherit; font-size: 13px; line-height: 1.4; }
  .patient-records-page .share-owner-notify { display: flex; align-items: center; gap: 10px; min-height: 46px; padding: 8px 11px; border: 1px solid #dce9e5; border-radius: 9px; background: #eff8f5; color: var(--ink, #0d4a48); cursor: pointer; }
  .patient-records-page .share-owner-notify span { display: grid; gap: 2px; }
  .patient-records-page .share-owner-notify strong { font-size: 12px; }
  .patient-records-page .share-owner-notify small { color: #607873; font-size: 11px; }
  .patient-records-page .share-owner-footer { display: flex; justify-content: flex-end; gap: 9px; padding: 9px 14px; border-top: 1px solid #e0e8e6; }
  .patient-records-page .share-owner-footer button { min-height: 44px; padding: 0 15px; border: 1px solid #d6e3df; border-radius: 9px; background: #fff; color: var(--ink, #0d4a48); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
  .patient-records-page .share-owner-footer button[type="submit"] { border-color: var(--primary, #137a76); background: var(--primary-hover, #0f6764); color: #fff; }
  @media (max-width: 900px) {
    .patient-records-page .detail-columns { grid-template-columns: 1fr; }
    .patient-records-page .detail-actions { justify-content: flex-start; width: 100%; margin-left: 0; }
  }
  @media (max-width: 900px) {
    .patient-records-page .records-table-wrap:not(:has(.records-grid)) { overflow: visible; padding: 10px; }
    .patient-records-page .records-table { display: block; width: 100%; min-width: 0; }
    .patient-records-page .records-table thead { display: none; }
    .patient-records-page .records-table tbody { display: grid; gap: 9px; }
    .patient-records-page .records-table tbody tr { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); overflow: hidden; border: 1px solid #e2edf1; border-radius: 9px; background: #fff; }
    .patient-records-page .records-table tbody tr:last-child { border-bottom: 1px solid #e2edf1; }
    .patient-records-page .records-table td { display: flex; min-width: 0; height: auto; min-height: 54px; flex-direction: column; align-items: flex-start; justify-content: center; gap: 4px; padding: 9px 10px; border-bottom: 1px solid #edf2f3; overflow-wrap: anywhere; }
    .patient-records-page .records-table td::before { color: #71838b; font-size: 10px; font-weight: 650; line-height: 1.2; text-transform: uppercase; letter-spacing: .04em; }
    .patient-records-page .records-table td:nth-child(1)::before { content: "ID"; }
    .patient-records-page .records-table td:nth-child(2)::before { content: "Patient profile"; }
    .patient-records-page .records-table td:nth-child(3)::before { content: "Pet name"; }
    .patient-records-page .records-table td:nth-child(4)::before { content: "Owner"; }
    .patient-records-page .records-table td:nth-child(5)::before { content: "Last visit"; }
    .patient-records-page .records-table td:nth-child(6)::before { content: "Next appointment"; }
    .patient-records-page .records-table td:nth-child(7)::before { content: "Alerts"; }
    .patient-records-page .records-table td:nth-child(8)::before { content: "Status"; }
    .patient-records-page .records-table td:nth-child(9)::before { content: "Action"; }
    .patient-records-page .records-table .records-empty { display: block; grid-column: 1 / -1; min-height: 72px; }
    .patient-records-page .records-table .records-empty::before { content: none; }
    .patient-records-page .records-info-line,
    .patient-records-page .records-date { white-space: normal; }
    .patient-records-page .records-view { min-width: 0; }
  }
  @media (max-width: 560px) {
    .patient-records-page .records-table tbody tr { grid-template-columns: minmax(0, 1fr); }
  }
  @media (max-width: 600px) {
    .patient-records-page .patient-edit-backdrop { padding: 10px; }
    .patient-records-page .patient-edit-grid { grid-template-columns: 1fr; }
    .patient-records-page .patient-edit-field.wide { grid-column: auto; }
    .patient-records-page .patient-edit-pet-dialog { max-height: calc(100dvh - 20px); border-radius: 14px; }
    .patient-records-page .patient-edit-pet-header { min-height: 78px; gap: 10px; padding: 14px 16px; }
    .patient-records-page .patient-edit-pet-header h2 { font-size: 22px; }
    .patient-records-page .patient-edit-pet-header p { font-size: 12px; }
    .patient-records-page .patient-edit-pet-body { gap: 11px; padding: 13px; }
    .patient-records-page .patient-edit-pet-summary { min-height: 82px; gap: 12px; padding: 10px 12px; }
    .patient-records-page .patient-edit-pet-photo, .patient-records-page .patient-edit-pet-placeholder { width: 62px; height: 62px; flex-basis: 62px; border-radius: 10px; }
    .patient-records-page .patient-edit-pet-summary .patient-edit-summary-name { font-size: 20px; }
    .patient-records-page .patient-edit-pet-summary .patient-edit-summary-meta { font-size: 12px; }
    .patient-records-page .patient-edit-section > h3 { padding: 8px 12px; font-size: 15px; }
    .patient-records-page .patient-edit-section > .patient-edit-grid { padding: 11px 12px 13px; gap: 10px; }
    .patient-records-page .patient-edit-pet-dialog .patient-edit-footer { padding: 11px 13px; }
    .patient-records-page .import-supporting-document-dialog { width: 100%; max-height: calc(100dvh - 12px); border-radius: 14px; }
    .patient-records-page .import-document-header { padding: 17px 16px 15px; }
    .patient-records-page .import-document-header h2 { font-size: 23px; }
    .patient-records-page .import-document-header p { font-size: 13px; }
    .patient-records-page .import-document-close { width: 38px; height: 38px; flex-basis: 38px; }
    .patient-records-page .import-document-body { padding: 16px; }
    .patient-records-page .import-document-dropzone { min-height: 220px; padding: 18px 12px; }
    .patient-records-page .import-document-dropzone > strong { font-size: 19px; }
    .patient-records-page .import-document-dropzone > span { font-size: 14px; }
    .patient-records-page .import-document-dropzone > div { gap: 9px; margin-top: 8px; }
    .patient-records-page .import-document-primary, .patient-records-page .import-document-secondary { min-height: 46px; padding: 0 16px; font-size: 14px; }
    .patient-records-page .import-image-fields { grid-template-columns: 1fr; gap: 12px; margin-top: 18px; }
    .patient-records-page .import-image-fields > label, .patient-records-page .import-document-description { font-size: 14px; }
    .patient-records-page .import-image-fields select { height: 48px; font-size: 14px; }
    .patient-records-page .import-document-description { margin-top: 18px; }
    .patient-records-page .import-document-description textarea { min-height: 100px; font-size: 14px; }
    .patient-records-page .import-document-share { gap: 11px; padding: 13px; }
    .patient-records-page .import-document-share strong { font-size: 14px; }
    .patient-records-page .import-document-share small { font-size: 12px; }
    .patient-records-page .import-document-footer { padding: 12px 16px; }
    .patient-records-page .import-document-footer button { min-height: 44px; padding: 0 15px; font-size: 14px; }
    .patient-records-page .export-report-check-grid, .patient-records-page .export-report-options-grid { grid-template-columns: 1fr; }
    .patient-records-page .export-report-body { padding: 12px; }
    .patient-records-page .export-report-footer { padding: 10px 12px; }
    .patient-records-page .share-owner-body { padding: 11px; }
    .patient-records-page .share-owner-record { grid-template-columns: 20px minmax(0, 1fr); }
    .patient-records-page .share-owner-record time { grid-column: 2; margin-top: -4px; }
    .patient-records-page .share-owner-footer { padding: 10px 12px; }
    .patient-records-page .detail-hero { flex-wrap: wrap; }
    .patient-records-page .detail-information { gap: 12px; }
    .patient-records-page .detail-owner { grid-template-columns: 48px 1fr; }
    .patient-records-page .detail-owner-info:last-child { grid-column: 2; }
    .patient-records-page .detail-quick-actions { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .patient-records-page .owner-edit-grid { grid-template-columns: 1fr; }
    .patient-records-page .owner-edit-field.wide { grid-column: auto; }
    .patient-records-page .owner-profile-fields { gap: 12px; }
    .patient-records-page .owner-profile-body { padding: 12px; }
  }
  @media (min-width: 1200px) {
    .patient-records-page .records-content { padding: 16px 20px 14px; }
    .patient-records-page .records-table { min-width: 1320px; }
    .patient-records-page .records-table th { padding: 0 13px; font-size: 12px; }
    .patient-records-page .records-table td { padding: 6px 13px; font-size: 13px; }
    .patient-records-page .records-avatar { width: 46px; height: 46px; flex-basis: 46px; }
  }
  @media (max-width: 760px) {
    .patient-records-page .records-content { padding: 12px 9px; }
    .patient-records-page .records-stats { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .patient-records-page .patient-archive-tabs { flex-wrap: wrap; gap: 8px 16px; }
    .patient-records-page .patient-records-actions { width: 100%; justify-content: flex-end; margin-left: 0; padding-bottom: 7px; }
    .patient-records-page .records-search { flex-basis: 100%; }
    .patient-records-page .records-select { flex: 1 1 118px; width: auto; }
    .patient-records-page .records-sort { min-width: 94px; }
    .patient-records-page .records-view-toggle { margin-left: 0; }
    .patient-records-page .records-topbar { min-height: 58px; padding: 7px 10px; }
    .patient-records-page .records-topbar h2 { font-size: 19px !important; }
    .patient-records-page .records-topbar p { font-size: 11px !important; }
  }
  .patient-records-page .medication-filter-select {
    flex: 0 0 auto;
  }
  .patient-records-page .filter-select {
    position: relative;
    min-width: 0;
  }
  .patient-records-page .filter-select-trigger {
    display: flex;
    width: 100%;
    min-width: 118px;
    height: 36px;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 10px;
    border: 1px solid #dce7e3;
    border-radius: 8px;
    background: #fff;
    color: var(--primary-hover, #0f6764);
    font: inherit;
    font-size: 12px;
    text-align: left;
    white-space: nowrap;
  }
  .patient-records-page .medication-filter-bar .filter-select-trigger {
    min-width: 118px;
    height: 42px;
    padding: 0 12px;
    font-size: 13px;
  }
  .patient-records-page .medication-filter-bar {
    position: relative;
    z-index: 20;
  }
  .patient-records-page .medication-filter-bar .filter-select {
    z-index: 1;
  }
  .patient-records-page .medication-filter-bar .filter-select:has(.filter-select-menu) {
    z-index: 30;
  }
  .patient-records-page .medication-filter-bar .medication-date-filter:has(.medication-date-popover) {
    z-index: 10;
  }
  .patient-records-page .filter-select-trigger:hover,
  .patient-records-page .filter-select-trigger[aria-expanded="true"] {
    border-color: var(--primary, #137a76);
  }
  .patient-records-page .filter-select-trigger:focus-visible {
    outline: 2px solid var(--primary, #137a76);
    outline-offset: 2px;
    box-shadow: 0 0 0 3px rgba(0, 84, 71, .14);
  }
  .patient-records-page .filter-select-chevron {
    width: 7px;
    height: 7px;
    flex: 0 0 7px;
    transform: rotate(45deg) translateY(-2px);
    border-right: 1.5px solid currentColor;
    border-bottom: 1.5px solid currentColor;
  }
  .patient-records-page .patient-archive-tabs > button.active {
    min-height: 34px;
    align-self: center;
    padding: 0 12px;
    border-bottom: 0;
    background: var(--primary-hover, #0f6764);
    color: #fff;
    border-radius: 8px;
  }
  .patient-records-page .detail-integrated-tab .patient-record-filter-controls {
    display: grid;
    grid-template-columns: minmax(190px, 2fr) repeat(2, minmax(145px, 1fr));
    align-items: center;
    gap: 8px;
    margin: 0 0 14px;
  }
  .patient-records-page .patient-record-status-row {
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    margin: 0 0 10px;
  }
  .patient-records-page .patient-record-status-row .lab-status-filters {
    flex: 0 1 auto;
    gap: 8px;
    flex-wrap: wrap;
  }
  .patient-records-page .patient-record-status-row > .patient-primary-add {
    flex: 0 0 auto;
    margin-left: auto;
  }
  .patient-records-page .patient-record-status-row .lab-status-filters button {
    min-height: 36px;
    padding: 6px 12px;
    border: 1px solid #cbd5e1;
    border-radius: 20px;
    background: #fff;
    color: #334155;
    font: inherit;
    font-size: 14px;
    font-weight: 650;
    cursor: pointer;
  }
  .patient-records-page .patient-record-status-row .lab-status-filters button.active {
    border-color: var(--primary, #137a76);
    background: #e7f5f0;
    color: var(--ink, #0d4a48);
  }
  .patient-records-page .patient-record-status-row .lab-status-filters button:focus-visible {
    outline: 2px solid var(--primary, #137a76);
    outline-offset: 2px;
  }
  .patient-records-page .detail-integrated-tab .medication-search,
  .patient-records-page .patient-vaccination-search {
    min-width: 0;
    min-height: 36px;
    height: 36px;
    flex: initial;
    gap: 9px;
    margin: 0;
    padding: 0 11px;
    border: 1px solid #d1d5db;
    border-radius: 7px;
    background: #fff;
    color: #64748b;
  }
  .patient-records-page .detail-integrated-tab .medication-search > svg,
  .patient-records-page .patient-vaccination-search > svg {
    display: block;
    width: 15px;
    height: 15px;
    flex: 0 0 15px;
  }
  .patient-records-page .detail-integrated-tab .medication-search input,
  .patient-records-page .patient-vaccination-search input {
    width: 100%;
    min-width: 0;
    height: 34px;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--ink, #0d4a48);
    font: inherit;
    font-size: 13px;
  }
  .patient-records-page .detail-integrated-tab .medication-search input::placeholder,
  .patient-records-page .patient-vaccination-search input::placeholder {
    color: #64748b;
    opacity: 1;
  }
  .patient-records-page .detail-integrated-tab .medication-search:focus-within,
  .patient-records-page .patient-vaccination-search:focus-within {
    border-color: var(--primary, #137a76);
    box-shadow: 0 0 0 2px rgba(0, 84, 71, .12);
  }
  .patient-records-page .detail-integrated-tab .medication-filter-select,
  .patient-records-page .detail-integrated-tab .medication-date-filter {
    width: 100%;
    min-width: 0;
    flex: initial;
  }
  .patient-records-page .detail-integrated-tab .patient-record-filter-controls .filter-select-trigger,
  .patient-records-page .detail-integrated-tab .medication-date-filter > button {
    width: 100%;
    min-width: 0;
    height: 36px;
    min-height: 36px;
    padding: 0 10px;
    border: 1px solid #d1d5db;
    border-radius: 7px;
    background: #fff;
    color: #334155;
    font: inherit;
    font-size: 13px;
  }
  .patient-records-page .detail-integrated-tab .patient-record-filter-controls .filter-select-trigger:focus-visible,
  .patient-records-page .detail-integrated-tab .medication-date-filter > button:focus-visible {
    outline: 2px solid var(--primary, #137a76);
    outline-offset: 2px;
    box-shadow: 0 0 0 3px rgba(0, 84, 71, .14);
  }
  .patient-records-page .patient-vaccination-search-row {
    display: block;
    margin-bottom: 14px;
  }
  .patient-records-page .patient-vaccination-search {
    width: 100%;
  }
  .patient-records-page .records-toolbar {
    margin-bottom: 13px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
  }
  .patient-records-page .records-search {
    height: 36px;
    padding: 0 11px;
    border-color: #d1d5db;
    border-radius: 7px;
    background: #fff;
    color: #64748b;
  }
  .patient-records-page .records-search:focus-within {
    border-color: var(--primary, #137a76);
    box-shadow: 0 0 0 2px rgba(0, 84, 71, .12);
  }
  .patient-records-page .records-select .filter-select-trigger {
    height: 36px;
    min-width: 0;
    padding: 0 10px;
    border-color: #d1d5db;
    border-radius: 7px;
    color: #334155;
    font-size: 13px;
  }
  .patient-records-page .records-select .filter-select-trigger:focus-visible {
    outline: 2px solid var(--primary, #137a76);
    outline-offset: 2px;
    box-shadow: 0 0 0 3px rgba(0, 84, 71, .14);
  }
  @media (max-width: 760px) {
    .patient-records-page .detail-integrated-tab .patient-record-filter-controls {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .patient-records-page .detail-integrated-tab .patient-record-filter-controls .medication-search {
      grid-column: 1 / -1;
    }
  }
  @media (max-width: 480px) {
    .patient-records-page .detail-integrated-tab .patient-record-filter-controls {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;

export default function PatientRecordsPage({ user, onNavigate, initialPatient }) {
  const initialRecord = initialPatient && !initialPatient.pet_id
    ? {
      id: `INBOX-${initialPatient.id}`,
      name: initialPatient.pet,
      species: initialPatient.species || 'Dog',
      breed: initialPatient.breed,
      age: initialPatient.age,
      weight: initialPatient.weight,
      owner: initialPatient.name,
      lastVisit: 'No visit recorded',
      nextAppointment: initialPatient.nextAppointment || 'None scheduled',
      alert: '',
      status: 'Active',
      gender: initialPatient.sex || 'Not recorded',
      phone: initialPatient.phone,
      weightTarget: initialPatient.weightTarget || '',
      veterinarian: initialPatient.assignedTo || initialPatient.staff || 'Clinic team',
      recentVisits: [],
      notes: 'No additional medical notes are available yet.',
    }
    : null;
  const [search, setSearch] = useState('');
  const [speciesFilter, setSpeciesFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [archiveView, setArchiveView] = useState('active');
  const [alertsFilter, setAlertsFilter] = useState('All');
  const [sortBy, setSortBy] = useState('Last visit (newest)');
  const [viewMode, setViewMode] = useState('list');
  const [selectedRecordId, setSelectedRecordId] = useState(initialPatient?.pet_id != null ? String(initialPatient.pet_id) : initialRecord?.id != null ? String(initialRecord.id) : null);
  const [activeDetailTab, setActiveDetailTab] = useState('Overview');
  const [recordOverrides, setRecordOverrides] = usePageState(user, "pages/PatientRecordsPage.jsx:recordOverrides", {});
  const [patientRecords, setPatientRecords] = usePageState(user, "pages/PatientRecordsPage.jsx:patientRecords", []);
  const [patientRecordsLoading, setPatientRecordsLoading] = usePageState(user, "pages/PatientRecordsPage.jsx:patientRecordsLoading", true, "loading");
  const [patientRecordsError, setPatientRecordsError] = usePageState(user, "pages/PatientRecordsPage.jsx:patientRecordsError", '');
  const [appointmentRecordsError, setAppointmentRecordsError] = usePageState(user, "pages/PatientRecordsPage.jsx:appointmentRecordsError", '');

  useEffect(() => {
    if (!user?.clinic_id || !user?.token) {
      setPatientRecords([]);
      setPatientRecordsLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setPatientRecordsLoading(true);
    const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
    const query = `?clinic_id=${encodeURIComponent(user.clinic_id)}`;
    const headers = { Authorization: `Bearer ${user.token}` };
    const petsRequest = fetch(`${apiUrl}/clinic-records/pets${query}`, { headers, signal: controller.signal });
    // Patient access does not imply access to the separate client directory.
    const clientsRequest = hasAction(user.permissions, user.role, 'View Owners')
      ? fetch(`${apiUrl}/clinic-records/owners${query}`, { headers, signal: controller.signal })
      : Promise.resolve({ ok: true, json: async () => [] });
    const appointmentsRequest = fetch(`${apiUrl}/clinic-records/appointments${query}`, { headers, signal: controller.signal })
      .then(response => ({ response }), error => ({ error }));

    const mapPatientRecords = (pets, clients, appointments = []) => {
      const ownersById = new Map(clients.map(owner => [String(owner.id), owner]));
      const appointmentsByPetId = new Map();
      appointments.filter(item => !item.archived && item.pet_id != null).forEach(item => {
        const key = String(item.pet_id);
        appointmentsByPetId.set(key, [...(appointmentsByPetId.get(key) || []), item]);
      });
      const now = Date.now();
      return pets.map(pet => {
        const owner = ownersById.get(String(pet.client_id)) || {};
        const birthDate = pet.birth_date ? String(pet.birth_date).slice(0, 10) : '';
        const petAppointments = appointmentsByPetId.get(String(pet.id)) || [];
        const completedVisits = petAppointments.filter(item => {
          const appointmentStatus = String(item.status || '').toLowerCase().replace(/[\s-]+/g, '_');
          const consultationStatus = String(item.consultation_status || '').toLowerCase().replace(/[\s-]+/g, '_');
          const visitDate = item.consultation_completed_at || item.start_time;
          return Date.parse(visitDate) <= now && (['completed', 'complete'].includes(appointmentStatus)
            || ['completed', 'complete'].includes(consultationStatus)
            || Boolean(item.consultation_completed_at));
        }).sort((a, b) => Date.parse(b.consultation_completed_at || b.start_time) - Date.parse(a.consultation_completed_at || a.start_time));
        const latestVisitDate = pet.last_visit_at || completedVisits[0]?.consultation_completed_at || completedVisits[0]?.start_time;
        const nextAppointment = pet.next_appointment_at
          ? {
            start_time: pet.next_appointment_at,
            reason: pet.next_appointment_reason,
            status: pet.next_appointment_status,
            practitioner: pet.next_appointment_practitioner,
          }
          : petAppointments.filter(item => Date.parse(item.start_time) > now && !['completed', 'complete', 'cancelled', 'canceled', 'no_show', 'no-show', 'rescheduled'].includes(String(item.status || '').toLowerCase().replace(/[\s-]+/g, '_')))
            .sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time))[0];
        const recentVisits = completedVisits.map(item => ({
          id: item.id,
          date: item.consultation_completed_at || item.start_time,
          title: item.reason || 'Clinic appointment',
          doctor: item.practitioner || 'Clinic team',
          status: item.consultation_completed_at || ['completed', 'complete'].includes(String(item.consultation_status || '').toLowerCase())
            ? 'completed'
            : item.status || 'completed',
          visitType: getAppointmentVisitType(item),
          reason: item.reason || 'Clinic appointment',
          notes: item.notes || '',
        }));
        return {
          id: pet.id,
          databasePetId: pet.id,
          name: pet.name,
          photo_url: pet.photo_url || pet.photoUrl || '',
          photo_attachment_id: pet.photo_attachment_id || pet.photoAttachmentId || '',
          species: pet.species || 'Other',
          breed: pet.breed || 'Not recorded',
          age: pet.age || (birthDate ? calculateAge(birthDate) : 'Not recorded'),
          birthDate,
          weight: pet.weight ? `${pet.weight} kg` : pet.metadata?.weight ? `${pet.metadata.weight} kg` : 'Not recorded',
          weightTarget: (pet.weight_target || pet.metadata?.weight_target) ? `${pet.weight_target || pet.metadata.weight_target} kg` : '',
          owner: pet.owner || owner.name || 'Unknown owner',
          lastVisit: latestVisitDate ? formatDateText(latestVisitDate) : 'No visit recorded',
          lastVisitTimestamp: latestVisitDate || '',
          nextAppointment: nextAppointment ? formatDateText(nextAppointment.start_time) : 'None scheduled',
          appointmentType: nextAppointment?.reason || '',
          nextAppointmentTime: nextAppointment?.start_time || '',
          nextAppointmentPractitioner: nextAppointment?.practitioner || '',
          nextAppointmentStatus: nextAppointment?.status || 'scheduled',
          alert: pet.allergies && pet.allergies !== 'Not recorded' ? pet.allergies : '',
          clinicalAlerts: Array.isArray(pet.medical_alerts) ? pet.medical_alerts : [],
          status: pet.archived ? 'Archived' : 'Active',
          gender: pet.sex && pet.sex !== 'unknown' ? pet.sex : 'Not recorded',
          client_id: pet.client_id,
          colorName: pet.color || 'Not recorded',
          allergies: pet.allergies || 'Not recorded',
          phone: pet.owner_phone || owner.phone || '',
          email: pet.owner_email || owner.email || '',
          address: owner.address || '',
          microchip: pet.microchip || 'Not recorded',
          veterinarian: 'Clinic team',
          notes: pet.notes || 'No additional medical notes are available yet.',
          recentVisits,
        };
      });
    };

    const loadRecords = async () => {
      try {
        const [petsResponse, clientsResponse] = await Promise.all([petsRequest, clientsRequest]);
        const [petsPayload, clientsPayload] = await Promise.all([
          petsResponse.json().catch(() => ({})),
          clientsResponse.json().catch(() => ({})),
        ]);
        if (!petsResponse.ok) throw new Error(petsPayload.error || `Unable to load clinic patients (HTTP ${petsResponse.status}).`);
        if (!clientsResponse.ok) throw new Error(clientsPayload.error || `Unable to load clinic owners (HTTP ${clientsResponse.status}).`);
        if (!Array.isArray(petsPayload) || !Array.isArray(clientsPayload)) throw new Error('Clinic patient or owner endpoint returned an invalid response.');
        if (controller.signal.aborted) return;

        setPatientRecordsError('');
        setPatientRecords(mapPatientRecords(petsPayload, clientsPayload));
        setPatientRecordsLoading(false);

        try {
          const appointmentsResult = await appointmentsRequest;
          if (appointmentsResult.error) throw appointmentsResult.error;
          const appointmentsResponse = appointmentsResult.response;
          const appointmentsPayload = await appointmentsResponse.json().catch(() => ({}));
          if (!appointmentsResponse.ok) throw new Error(appointmentsPayload.error || `Unable to load clinic appointments (HTTP ${appointmentsResponse.status}).`);
          if (!Array.isArray(appointmentsPayload)) throw new Error('Clinic appointments endpoint returned an invalid response.');
          if (!controller.signal.aborted) {
            setAppointmentRecordsError('');
            setPatientRecords(mapPatientRecords(petsPayload, clientsPayload, appointmentsPayload));
          }
        } catch (error) {
          if (error.name !== 'AbortError' && !controller.signal.aborted) {
            setAppointmentRecordsError(error.message || 'Unable to load clinic appointments.');
          }
        }
      } catch (error) {
        if (error.name !== 'AbortError') {
          console.error('Unable to load clinic patient records:', error);
          setPatientRecordsError(error.message || 'Unable to load saved clinic patients.');
        }
      } finally {
        if (!controller.signal.aborted) setPatientRecordsLoading(false);
      }
    };

    loadRecords();
    return () => controller.abort();
  }, [user?.clinic_id, user?.token, user?.permissions, user?.role]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return patientRecords.map(record => ({ ...record, ...recordOverrides[record.id] })).filter(record => {
      const matchesSearch = !query || [record.id, record.name, record.species, record.breed, record.owner]
        .some(value => String(value || '').toLowerCase().includes(query));
      const matchesSpecies = speciesFilter === 'All' || record.species === speciesFilter;
      const matchesStatus = statusFilter === 'All' || record.status === statusFilter;
      const matchesAlerts = alertsFilter === 'All' || (getPatientMedicalAlerts(record).length > 0) === (alertsFilter === 'With alerts');
      const matchesArchiveView = (record.status === 'Archived') === (archiveView === 'archived');
      return matchesSearch && matchesSpecies && matchesStatus && matchesAlerts && matchesArchiveView;
    }).sort((a, b) => {
      if (sortBy === 'Name (A-Z)') return a.name.localeCompare(b.name);
      if (sortBy === 'Name (Z-A)') return b.name.localeCompare(a.name);
      const firstVisit = Date.parse(a.lastVisitTimestamp || '') || 0;
      const secondVisit = Date.parse(b.lastVisitTimestamp || '') || 0;
      return secondVisit - firstVisit || a.name.localeCompare(b.name);
    });
  }, [search, speciesFilter, statusFilter, alertsFilter, sortBy, archiveView, recordOverrides, patientRecords]);
  const activePatientCount = patientRecords.filter(record => record.status !== 'Archived').length;
  const archivedPatientCount = patientRecords.length - activePatientCount;
  const alertPatientCount = patientRecords.filter(record => getPatientMedicalAlerts(record).length > 0).length;
  const nextSevenDays = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const upcomingAppointmentsNext7Days = patientRecords.filter(record => {
    const appointmentTime = Date.parse(record.nextAppointmentTime || '');
    return appointmentTime > Date.now() && appointmentTime <= nextSevenDays;
  }).length;

  function openRecord(record) {
    setSelectedRecordId(String(record.id));
    setActiveDetailTab('Overview');
  }

  const selectedRecord = patientRecords.find(record => String(record.id) === String(selectedRecordId))
    || (initialRecord && String(initialRecord.id) === String(selectedRecordId) ? initialRecord : null);
  const currentSelectedRecord = selectedRecord ? { ...selectedRecord, ...recordOverrides[selectedRecord.id] } : null;

  if (patientRecordsLoading) {
    return (
      <div className="patient-records-page">
        <style>{styles}</style>
        <main className="records-content" role="status">Patient records is loading</main>
      </div>
    );
  }

  if (currentSelectedRecord) {
    return (
      <div className="patient-records-page">
        <style>{styles}</style>
        <Topbar
          user={user}
          title=""
          subtitle=""
          className="records-topbar records-detail-topbar"
          headerContent={<button type="button" className="records-back" onClick={() => setSelectedRecordId(null)}>{Icons.arrowRight} Back to Patient Records</button>}
        />
        <PatientRecordDetail
          key={`${user?.clinic_id || 'local'}:${currentSelectedRecord.databasePetId || currentSelectedRecord.id}`}
          record={currentSelectedRecord}
          user={user}
          activeTab={activeDetailTab}
          setActiveTab={setActiveDetailTab}
          onNavigate={onNavigate}
          onBack={() => setSelectedRecordId(null)}
          onSave={updatedRecord => {
            setRecordOverrides(previous => ({
              ...previous,
              [updatedRecord.id]: { ...previous[updatedRecord.id], ...updatedRecord },
            }));
            setPatientRecords(previous => previous.map(item => item.id === updatedRecord.id ? { ...item, ...updatedRecord } : item));
          }}
          onArchive={async (patient, archived) => {
            let saved = {};
            if (patient.databasePetId && user?.clinic_id && user?.token) {
              const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
              const response = await fetch(`${apiUrl}/clinic-records/pets/${patient.databasePetId}/archive?clinic_id=${encodeURIComponent(user.clinic_id)}`, {
                method: 'PATCH',
                headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ archived }),
              });
              const payload = await response.json().catch(() => ({}));
              if (!response.ok) throw new Error(payload.error || `Unable to ${archived ? 'archive' : 'restore'} this patient (HTTP ${response.status}).`);
              saved = payload;
            }
            const updatedRecord = { ...patient, ...saved, status: archived ? 'Archived' : 'Active', archived };
            setRecordOverrides(previous => ({
              ...previous,
              [updatedRecord.id]: { ...previous[updatedRecord.id], ...updatedRecord },
            }));
            setPatientRecords(previous => previous.map(item => item.id === updatedRecord.id ? { ...item, ...updatedRecord } : item));
            return updatedRecord;
          }}
        />
      </div>
    );
  }

  

  return (
    <div className="patient-records-page">
      <style>{styles}</style>
      <Topbar
        user={user}
        title="Patient Records"
        subtitle="Manage patient records and owner information"
        className="records-topbar"
      />
      <main className="records-content">
        <section className="records-stats overview-stats-band" aria-label="Patient record summary">
          <article className="records-stat overview-stats-cell">
            <div className="overview-stats-label">Total Patients</div><strong className="overview-stats-value">{patientRecords.length}</strong><small className="overview-stats-note">Registered in this clinic</small>
          </article>
          <article className="records-stat overview-stats-cell">
            <div className="overview-stats-label">Active Patients</div><strong className="overview-stats-value">{activePatientCount}</strong><small className="overview-stats-note">Currently active</small>
          </article>
          <article className="records-stat overview-stats-cell">
            <div className="overview-stats-label">With Alerts</div><strong className="overview-stats-value">{alertPatientCount}</strong><small className="overview-stats-note">Require attention</small>
          </article>
          <article className="records-stat overview-stats-cell">
            <div className="overview-stats-label">Upcoming Appointments</div><strong className="overview-stats-value">{upcomingAppointmentsNext7Days}</strong><small className="overview-stats-note">Within next 7 days</small>
          </article>
        </section>

        <nav className="patient-archive-tabs" aria-label="Patient record archive">
          <button type="button" className={archiveView === 'active' ? 'active' : ''} aria-pressed={archiveView === 'active'} onClick={() => { setArchiveView('active'); setStatusFilter('All'); }}>
            Active Patients <span>{activePatientCount}</span>
          </button>
          <button type="button" className={archiveView === 'archived' ? 'active' : ''} aria-pressed={archiveView === 'archived'} onClick={() => { setArchiveView('archived'); setStatusFilter('All'); }}>
            Archived Patients <span>{archivedPatientCount}</span>
          </button>
          <div className="patient-records-actions"><PetHistoryQr user={user} /></div>
        </nav>
        <section className="records-toolbar" aria-label="Search and filter patients">
          <label className="records-search">
            {Icons.search}
            <input type="search" placeholder="Search by pet name, owner, breed or patient ID" value={search} onChange={event => setSearch(event.target.value)} />
          </label>
          <FilterSelect label="Filter by species" className="records-select" value={speciesFilter} onChange={setSpeciesFilter} options={[
            { value: 'All', label: 'Species · All' }, { value: 'Dog', label: 'Dog' }, { value: 'Cat', label: 'Cat' }, { value: 'Rabbit', label: 'Rabbit' },
          ]} />
          <FilterSelect label="Filter by status" className="records-select" value={statusFilter} onChange={setStatusFilter} options={[
            { value: 'All', label: 'Status · All' }, { value: 'Active', label: 'Active' },
          ]} />
          <FilterSelect label="Filter by alerts" className="records-select" value={alertsFilter} onChange={setAlertsFilter} options={[
            { value: 'All', label: 'Alerts · All' }, { value: 'With alerts', label: 'With alerts' }, { value: 'None', label: 'None' },
          ]} />
          <FilterSelect label="Sort patients" className="records-select records-sort" value={sortBy} onChange={setSortBy} options={[
            { value: 'Last visit (newest)', label: 'Last visit (newest)' }, { value: 'Name (A-Z)', label: 'Name (A-Z)' }, { value: 'Name (Z-A)', label: 'Name (Z-A)' },
          ]} />
          <div className="records-view-toggle" aria-label="Choose patient view">
            <button type="button" aria-label="List view" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}>{Icons.list}</button>
            <button type="button" aria-label="Grid view" aria-pressed={viewMode === 'grid'} onClick={() => setViewMode('grid')}>{Icons.grid}</button>
          </div>
        </section>

        {patientRecordsError && <div role="alert" style={{ margin: '0 0 12px', color: '#b45309', fontSize: 13 }}>{patientRecordsError}</div>}
        {appointmentRecordsError && <div role="alert" style={{ margin: '0 0 12px', color: '#b45309', fontSize: 13 }}>{appointmentRecordsError}</div>}
        <section className="records-table-wrap" aria-label="Patient records">
          {viewMode === 'list' ? (
            <>
              <table className="records-table">
                <thead><tr><th>ID</th><th>Patient Profile</th><th>Pet Name</th><th>Owner</th><th>Last Visit</th><th>Next Appointment</th><th>Alerts</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {filtered.map(record => {
                    const patientAlerts = getPatientMedicalAlerts(record);
                    return (
                    <tr key={record.id}>
                      <td><div className="records-patient-id">{record.id}</div></td>
                      <td><ClinicAttachmentImage className="records-avatar" src={record.photo_url} attachmentId={record.photo_attachment_id} user={user} fallback={<img className="records-avatar" src="/healthy-pets.png" alt={`${record.name} profile`} />} alt={`${record.name} profile`} /></td>
                      <td><div className="records-pet-info"><div className="records-info-line">{record.name}</div></div></td>
                      <td><div className="records-owner"><span>{record.owner}</span></div></td>
                      <td><div className="records-date"><span>{record.lastVisit}</span></div></td>
                      <td><div className={`records-date records-appointment${record.nextAppointment !== 'None scheduled' ? ' due' : ''}`}><span>{record.nextAppointment === 'None scheduled' ? <>None<br />scheduled</> : record.nextAppointment}</span></div></td>
                      <td>{patientAlerts.length ? <span className={patientAlerts.some(alert => alert.priority === 'urgent') ? 'records-alert' : 'records-alert-warning'}>{patientAlerts.map(alert => alert.trigger).join(', ')}</span> : <span className="records-alert-none">None<br />recorded</span>}</td>
                      <td><StatusIndicator status={record.status} className="records-status-system" /></td>
                      <td><button type="button" className="records-view" onClick={() => openRecord(record)}>View Record {Icons.arrowRight}</button></td>
                    </tr>
                    );
                  })}
                  {!filtered.length && <tr><td colSpan="9" className="records-empty">No patient records match your search or filters.</td></tr>}
                </tbody>
              </table>
              <footer className="records-footer">
                <span>Showing {filtered.length ? `1–${filtered.length}` : '0'} of {filtered.length} patients</span>
                <div className="records-pagination"><button type="button" aria-label="Previous page" disabled>‹</button><span>1</span><button type="button" aria-label="Next page" disabled>›</button></div>
              </footer>
            </>
          ) : (
              <>
                <header className="records-grid-header">
                  <div>
                    <h2 className="records-grid-heading">{archiveView === 'archived' ? 'Archived patients' : 'Active patients'}</h2>
                    <p className="records-grid-subtitle">{filtered.length} {archiveView === 'archived' ? 'patients archived' : 'patients currently active'}</p>
                  </div>
                  <span className="records-grid-total">{filtered.length} total</span>
                </header>
                <div className="records-grid">
                  {filtered.map(record => (
                    <article className="records-grid-card" key={record.id}>
                      <ClinicAttachmentImage className="records-avatar" src={record.photo_url} attachmentId={record.photo_attachment_id} user={user} fallback={<img className="records-avatar" src="/healthy-pets.png" alt={`${record.name} profile`} />} alt={`${record.name} profile`} />
                      <div>
                        <div className="records-patient-name">{record.name}</div>
                        <div className="records-grid-meta">
                          {record.breed || record.species
                            ? `${record.breed || record.species}${record.age ? ` · ${record.age}` : ''}`
                            : 'Species and breed not displayed'}
                        </div>
                        <div className="records-grid-owner">Owner: {record.owner || 'Not recorded'}</div>
                      </div>
                      <button type="button" className="records-view" aria-label={`View ${record.name} record`} onClick={() => openRecord(record)}>{Icons.arrowRight}</button>
                    </article>
                  ))}
                  {!filtered.length && <div className="records-empty">No patient records match your search or filters.</div>}
                </div>
              </>
            )}
        </section>
      </main>
    </div>
  );
}


// Keep a stable React component identity when switching patient detail tabs.
function PatientRecordDetail({ record, user: currentUser, activeTab, setActiveTab, onNavigate, onBack, onSave, onArchive }) {
    const [patientRecordRefreshKey, setPatientRecordRefreshKey] = useState(0);
    const [patientSummary, setPatientSummary] = useState(null);
    const [summaryRefreshKey, setSummaryRefreshKey] = useState(0);
    const patientScopeKey = `${currentUser?.clinic_id || 'local'}:${record.databasePetId || record.id}`;
    const storedSummary = patientSummary?.scope === patientScopeKey ? patientSummary.data : null;

    useEffect(() => {
      const refreshSummary = () => setSummaryRefreshKey(key => key + 1);
      window.addEventListener('vetintel:appointment-updated', refreshSummary);
      return () => window.removeEventListener('vetintel:appointment-updated', refreshSummary);
    }, []);

    useEffect(() => {
      if (!record.databasePetId || !currentUser?.clinic_id || !currentUser?.token) return;

      const controller = new AbortController();
      const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
      const petId = encodeURIComponent(record.databasePetId);
      const clinicId = encodeURIComponent(currentUser.clinic_id);
      fetch(`${apiUrl}/clinic-records/pets/${petId}/summary?clinic_id=${clinicId}`, {
        headers: { Authorization: 'Bearer ' + currentUser.token },
        signal: controller.signal,
        cache: 'no-store',
      }).then(async response => {
        if (!response.ok) throw new Error('Patient summary unavailable.');
        const data = await response.json();
        if (!controller.signal.aborted) setPatientSummary({ scope: patientScopeKey, data });
      }).catch(() => {
        if (!controller.signal.aborted) setPatientSummary(null);
      });
      return () => controller.abort();
    }, [record.databasePetId, currentUser?.clinic_id, currentUser?.token, patientScopeKey, patientRecordRefreshKey, summaryRefreshKey]);
    const [selectedVisit, setSelectedVisit] = useState(null);
    const [visitRelatedRecords, setVisitRelatedRecords] = useState(null);
    const selectedAppointmentId = selectedVisit?.appointmentId;
    const visitRelatedScope = selectedAppointmentId
      ? `${patientScopeKey}:${selectedAppointmentId}:${patientRecordRefreshKey}`
      : null;
    const selectedVisitRelated = visitRelatedRecords?.scope === visitRelatedScope ? visitRelatedRecords : null;

    useEffect(() => {
      if (!selectedAppointmentId || !currentUser?.token || !currentUser?.clinic_id) return;
      const controller = new AbortController();
      const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
      const clinicId = encodeURIComponent(currentUser.clinic_id);
      fetch(`${apiUrl}/clinic-records/appointments/${encodeURIComponent(selectedAppointmentId)}/related-records?clinic_id=${clinicId}`, {
        headers: { Authorization: 'Bearer ' + currentUser.token },
        signal: controller.signal,
        cache: 'no-store',
      }).then(async response => {
        if (!response.ok) throw new Error('Unable to load records linked to this visit.');
        const data = await response.json();
        if (!controller.signal.aborted) setVisitRelatedRecords({ scope: visitRelatedScope, data });
      }).catch(() => {
        if (!controller.signal.aborted) setVisitRelatedRecords({ scope: visitRelatedScope, error: true });
      });
      return () => controller.abort();
    }, [selectedAppointmentId, currentUser?.token, currentUser?.clinic_id, visitRelatedScope]);
    const [visitBillingCatalog, setVisitBillingCatalog] = useState([]);
    const [visitBillingCatalogLoading, setVisitBillingCatalogLoading] = useState(false);
    const [visitBillingCatalogError, setVisitBillingCatalogError] = useState('');
    const [visitBillItemId, setVisitBillItemId] = useState('');
    const [visitCompletionSaving, setVisitCompletionSaving] = useState(false);
    const [visitCompletionError, setVisitCompletionError] = useState('');
    const [visitCompletionResult, setVisitCompletionResult] = useState(null);
    const [visitAttachmentUploading, setVisitAttachmentUploading] = useState(false);
    const [visitAttachmentError, setVisitAttachmentError] = useState('');
    const visitAttachmentInputRef = useRef(null);
    const [vaccinationRecords, setVaccinationRecords] = useState([]);
    const [vaccinationsLoading, setVaccinationsLoading] = useState(Boolean(record.databasePetId));
    const [billingHistory, setBillingHistory] = useState([]);
    const [billingRefreshKey, setBillingRefreshKey] = useState(0);
    const [selectedBillingInvoiceId, setSelectedBillingInvoiceId] = useState(null);
    const selectedBillingInvoice = billingHistory.find(invoice => invoice.id === selectedBillingInvoiceId);
    const [billingHistoryLoading, setBillingHistoryLoading] = useState(Boolean(record.databasePetId));
    const [billingHistoryError, setBillingHistoryError] = useState('');
    useEffect(() => {
      const refresh = () => setBillingRefreshKey(key => key + 1);
      window.addEventListener('vetintel:billing-updated', refresh);
      return () => window.removeEventListener('vetintel:billing-updated', refresh);
    }, []);
    const [admissionRecords, setAdmissionRecords] = useState([]);
    const [admissionRecordsLoading, setAdmissionRecordsLoading] = useState(Boolean(record.databasePetId));
    const [admissionRecordsError, setAdmissionRecordsError] = useState('');
    const [vaccinationsError, setVaccinationsError] = useState('');
    const [patientDocuments, setPatientDocuments] = useState([]);
    const [patientDocumentsLoading, setPatientDocumentsLoading] = useState(Boolean(record.databasePetId));
    const [patientDocumentsError, setPatientDocumentsError] = useState('');
    const [documentViewer, setDocumentViewer] = useState(null);
    const documentRequest = useRef(null);
    const documentObjectUrl = documentViewer?.objectUrl ? documentViewer.url : null;
    useEffect(() => () => documentRequest.current?.abort(), []);
    useEffect(() => () => {
      if (documentObjectUrl) URL.revokeObjectURL(documentObjectUrl);
    }, [documentObjectUrl]);
    const [documentViewerLoading, setDocumentViewerLoading] = useState(false);
    const [documentViewerError, setDocumentViewerError] = useState('');
    const [visitRecords, setVisitRecords] = useState([]);
    const [labServiceRecords, setLabServiceRecords] = useState([]);
    const [visitsLoading, setVisitsLoading] = useState(Boolean(record.databasePetId));
    const [visitsError, setVisitsError] = useState('');
    const [visitSearch, setVisitSearch] = useState('');
    const [visitTypeFilter, setVisitTypeFilter] = useState('all');
    const [visitStatusFilter, setVisitStatusFilter] = useState('all');
    const [visitDateFrom, setVisitDateFrom] = useState('');
    const [visitDateTo, setVisitDateTo] = useState('');
    const [visitSortOrder, setVisitSortOrder] = useState('newest');
    const [visitDateRangeOpen, setVisitDateRangeOpen] = useState(false);
    const visitDateFilterRef = useRef(null);
    const visitDatePopoverRef = useRef(null);
    const [vaccinationFilter, setVaccinationFilter] = useState('All');
    const [vaccinationSearch, setVaccinationSearch] = useState('');
    const [addVaccinationOpen, setAddVaccinationOpen] = useState(false);
    const [addVaccinationSaving, setAddVaccinationSaving] = useState(false);
    const [addVaccinationError, setAddVaccinationError] = useState('');
    const [selectedVaccinationId, setSelectedVaccinationId] = useState(null);
    const [verifyVaccinationId, setVerifyVaccinationId] = useState(null);
    const [shareTargetId, setShareTargetId] = useState(null);
    const [editOpen, setEditOpen] = useState(false);
    const [editError, setEditError] = useState('');
    const [editForm, setEditForm] = useState(null);
    const updateClinicalAlert = (index, field, value) => setEditForm(previous => ({
      ...previous,
      clinicalAlerts: previous.clinicalAlerts.map((alert, position) => position === index ? { ...alert, [field]: value } : alert),
    }));
    const [archiveSaving, setArchiveSaving] = useState(false);
    const [archiveError, setArchiveError] = useState('');
    const [ownerEditOpen, setOwnerEditOpen] = useState(false);
    const [ownerProfileOpen, setOwnerProfileOpen] = useState(false);
    const [ownerForm, setOwnerForm] = useState(null);
    const [importImageOpen, setImportImageOpen] = useState(false);
    const [importFile, setImportFile] = useState(null);
    const [importType, setImportType] = useState('Vaccine card');
    const [importLink, setImportLink] = useState('Patient record');
    const [importDescription, setImportDescription] = useState('');
    const [shareImportedFile, setShareImportedFile] = useState(false);
    const [importError, setImportError] = useState('');
    const [exportReportOpen, setExportReportOpen] = useState(false);
    const [shareOwnerOpen, setShareOwnerOpen] = useState(false);
    const [shareableOwnerRecords, setShareableOwnerRecords] = useState([]);
    const [databasePetId, setDatabasePetId] = useState(null);
    const [shareRecordsLoading, setShareRecordsLoading] = useState(false);
    const [shareRecordsError, setShareRecordsError] = useState('');
    const [shareSaving, setShareSaving] = useState(false);
    const [selectedOwnerRecordIds, setSelectedOwnerRecordIds] = useState([]);
    const [ownerShareMessage, setOwnerShareMessage] = useState('');
    const [ownerShareNotify, setOwnerShareNotify] = useState(true);
    const [addDoctorUpdateOpen, setAddDoctorUpdateOpen] = useState(false);
    const [doctorShareUpdateForm, setDoctorShareUpdateForm] = useState({ category: 'Visit update', title: '', detail: '' });
    const [reportSections, setReportSections] = useState({
      'Patient and owner information': true,
      'Medical history': true,
      'Visits and check-ups': true,
      'Lab results': true,
      Vaccinations: true,
      'Treatment plans': true,
      Medications: true,
    });
    const [reportDateRange, setReportDateRange] = useState('All records');
    const [reportFormat, setReportFormat] = useState('PDF');
    const [includeInternalNotes, setIncludeInternalNotes] = useState(false);
    const filePickerRef = useRef(null);
    const cameraPickerRef = useRef(null);
    useEffect(() => {
      const petId = record.databasePetId;
      if (!petId || !currentUser?.clinic_id || !currentUser?.token) {
        setPatientDocuments([]);
        setPatientDocumentsLoading(false);
        setPatientDocumentsError('');
        return undefined;
      }
      const controller = new AbortController();
      const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
      setPatientDocuments([]);
      setPatientDocumentsLoading(true);
      fetch(`${apiUrl}/clinic-records/pets/${encodeURIComponent(petId)}/documents?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`, {
        headers: { Authorization: `Bearer ${currentUser.token}` }, signal: controller.signal,
      }).then(async response => {
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error || `Unable to load patient documents (HTTP ${response.status}).`);
        if (!Array.isArray(payload)) throw new Error('The patient documents endpoint returned an invalid response.');
        setPatientDocuments(payload);
        setPatientDocumentsError('');
      }).catch(error => {
        if (error.name !== 'AbortError') setPatientDocumentsError(error.message || 'Unable to load patient documents.');
      }).finally(() => { if (!controller.signal.aborted) setPatientDocumentsLoading(false); });
      return () => controller.abort();
    }, [record.databasePetId, currentUser?.clinic_id, currentUser?.token, patientScopeKey, patientRecordRefreshKey]);
    useEffect(() => {
      if (!record.databasePetId || !currentUser?.clinic_id || !currentUser?.token) {
        setVisitRecords([]);
        setLabServiceRecords([]);
        setVisitsLoading(false);
        setVisitsError('');
        return undefined;
      }
      const controller = new AbortController();
      const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
      setVisitRecords([]);
      setLabServiceRecords([]);
      setVisitsLoading(true);
      setVisitsError('');
      fetch(`${apiUrl}/clinic-records/appointments?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`, {
        headers: { Authorization: `Bearer ${currentUser.token}` },
        signal: controller.signal,
      }).then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `Unable to load visits and check-ups (HTTP ${response.status}).`);
        if (!Array.isArray(body)) throw new Error('The visits and check-ups response was not valid.');
        const matching = body.filter(item => String(item.pet_id) === String(record.databasePetId) && !item.archived);
        const query = `pet_id=${encodeURIComponent(record.databasePetId)}&clinic_id=${encodeURIComponent(currentUser.clinic_id)}`;
        const relatedHeaders = { Authorization: `Bearer ${currentUser.token}` };
        const [treatmentResponse, labResponse] = await Promise.all([
          fetch(`${apiUrl}/clinic-records/treatment-records?${query}`, { headers: relatedHeaders, signal: controller.signal }),
          fetch(`${apiUrl}/clinic-records/lab-tests?${query}`, { headers: relatedHeaders, signal: controller.signal }),
        ]);
        const [treatmentRecords, labTests] = await Promise.all([treatmentResponse, labResponse].map(async (relatedResponse, index) => {
          const label = index === 0 ? 'treatment records' : 'laboratory results';
          const payload = await relatedResponse.json().catch(() => ({}));
          if (!relatedResponse.ok) throw new Error(payload.error || `Unable to load ${label} (HTTP ${relatedResponse.status}).`);
          if (!Array.isArray(payload)) throw new Error(`The ${label} response was not valid.`);
          return payload;
        }));
        const appointmentIds = new Set(matching.map(item => String(item.id)));
        const labsByAppointment = new Map(labTests
          .map(item => [String(item.appointment_id || item.appointmentId || ''), item])
          .filter(([appointmentId]) => appointmentIds.has(appointmentId)));
        const treatmentsByAppointment = new Map(treatmentRecords
          .filter(item => item.appointment_id && appointmentIds.has(String(item.appointment_id)))
          .map(item => [String(item.appointment_id), item]));
        const appointmentVisits = matching.map(item => {
          const appointmentNotes = getAppointmentNotes(item.notes);
          const labResult = labsByAppointment.get(String(item.id));
          const treatmentRecord = treatmentsByAppointment.get(String(item.id));
          return {
            id: item.id,
            appointmentId: item.id,
            date: item.start_time,
            title: item.reason || 'Clinic appointment',
            doctor: item.practitioner || 'Clinic team',
            status: item.status || 'scheduled',
            consultationId: item.consultation_id,
            consultationStatus: item.consultation_status,
            completedAt: item.consultation_completed_at,
            visitType: getAppointmentVisitType(item),
            reason: item.reason || 'Clinic appointment',
            notes: typeof appointmentNotes.internal_notes === 'string' ? appointmentNotes.internal_notes : '',
            chiefComplaint: appointmentNotes.chiefComplaint || appointmentNotes.chief_complaint || '',
            serviceCategory: appointmentNotes.service_category || '',
            serviceName: appointmentNotes.service_name || '',
            vaccinationDetails: appointmentNotes.vaccination_details || {},
            endTime: item.end_time,
            workflowType: item.workflow_type || '',
            labResult: labResult || null,
            treatmentRecord: treatmentRecord || null,
            amount: treatmentRecord?.cost,
          };
        });
        const standaloneTreatments = treatmentRecords
          .filter(item => !item.archived && (!item.appointment_id || !appointmentIds.has(String(item.appointment_id))))
          .map(item => ({
            id: `treatment-record-${item.id}`,
            treatmentRecordId: item.id,
            date: item.performed_at,
            title: item.procedure || 'Treatment',
            doctor: item.veterinarian || 'Clinic team',
            status: item.status || 'completed',
            visitType: 'Treatment',
            reason: item.diagnosis || item.procedure || 'Treatment record',
            notes: item.notes || '',
            serviceName: item.procedure || '',
            amount: item.cost,
            assessment: [item.diagnosis, item.outcome].filter(Boolean),
            plan: item.follow_up_instructions ? [item.follow_up_instructions] : [],
            sourceType: 'treatment-record',
          }));
        const labVisits = labTests
          .filter(item => !item.archived)
          .map(item => ({
            id: `lab-result-${item.databaseId || item.id}`,
            labResultId: item.databaseId || item.id,
            date: item.date || item.collected_at || item.reported_at,
            title: item.testType || item.test_name || 'Laboratory test',
            doctor: item.requestedBy || 'Laboratory',
            status: item.status || 'ordered',
            visitType: 'Laboratory',
            reason: item.indication || item.testType || 'Laboratory test',
            serviceName: item.testType || item.test_name || '',
            amount: item.cost,
            assessment: [item.summary, item.interpretation].filter(Boolean),
            plan: [],
            labResult: item,
            sourceType: 'lab-result',
          }));
        if (controller.signal.aborted) return;
        setLabServiceRecords(labVisits);
        setVisitRecords([...appointmentVisits, ...standaloneTreatments, ...labVisits.filter(visit => {
          const appointmentId = visit.labResult.appointment_id || visit.labResult.appointmentId;
          return !appointmentId || !appointmentIds.has(String(appointmentId));
        })]);
      }).catch(error => {
        if (error.name !== 'AbortError') setVisitsError(error.message || 'Unable to load visits and check-ups.');
      }).finally(() => {
        if (!controller.signal.aborted) setVisitsLoading(false);
      });
      return () => controller.abort();
    }, [record.databasePetId, currentUser?.clinic_id, currentUser?.token, patientRecordRefreshKey]);
    useEffect(() => {
      if (!record.databasePetId || !currentUser?.clinic_id || !currentUser?.token) {
        setBillingHistory([]);
        setBillingHistoryLoading(false);
        setBillingHistoryError('Billing history is available for saved patient records when signed in to a clinic.');
        return undefined;
      }
      const controller = new AbortController();
      const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
      setBillingHistoryLoading(true);
      setBillingHistoryError('');
      fetch(`${apiUrl}/clinic-records/invoices?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`, {
        headers: { Authorization: `Bearer ${currentUser.token}` },
        signal: controller.signal,
      }).then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `Unable to load billing history (HTTP ${response.status}).`);
        if (!Array.isArray(body)) throw new Error('The billing history response was not valid.');
        if (!controller.signal.aborted) setBillingHistory(body.filter(invoice => String(invoice.pet_id) === String(record.databasePetId)));
      }).catch(error => {
        if (error.name !== 'AbortError') setBillingHistoryError(error.message || 'Unable to load billing history.');
      }).finally(() => { if (!controller.signal.aborted) setBillingHistoryLoading(false); });
      return () => controller.abort();
    }, [record.databasePetId, currentUser?.clinic_id, currentUser?.token, patientRecordRefreshKey, billingRefreshKey]);
    useEffect(() => {
      if (!record.databasePetId || !currentUser?.clinic_id || !currentUser?.token) {
        setAdmissionRecords([]);
        setAdmissionRecordsLoading(false);
        setAdmissionRecordsError('');
        return undefined;
      }
      const controller = new AbortController();
      const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
      setAdmissionRecords([]);
      setAdmissionRecordsLoading(true);
      setAdmissionRecordsError('');
      fetch(`${apiUrl}/clinic-records/inpatient-stays?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`, {
        headers: { Authorization: `Bearer ${currentUser.token}` },
        signal: controller.signal,
      }).then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `Unable to load admission history (HTTP ${response.status}).`);
        if (!Array.isArray(body)) throw new Error('The admission history response was not valid.');
        setAdmissionRecords(body.filter(stay => String(stay.pet_id) === String(record.databasePetId)).map(stay => ({
          ...stay,
          status: stay.status === 'active' ? 'admitted' : 'discharged',
          admitted_at: stay.admitted_at || stay.admitted_on,
          reason: stay.admission_reason || 'Clinic admission',
          dischargeSummary: stay.discharge_assessment || '',
          progress: stay.initial_assessment || stay.physical_notes || '',
          outcome: stay.discharge_assessment || stay.follow_up_recommendations || (stay.status === 'active' ? 'Admitted' : 'Discharged'),
        })));
      }).catch(error => {
        if (error.name !== 'AbortError') setAdmissionRecordsError(error.message || 'Unable to load admission history.');
      }).finally(() => { if (!controller.signal.aborted) setAdmissionRecordsLoading(false); });
      return () => controller.abort();
    }, [record.databasePetId, currentUser?.clinic_id, currentUser?.token, patientRecordRefreshKey]);
    useEffect(() => {
      if (!selectedVisit || !currentUser?.clinic_id || !currentUser?.token) {
        setVisitBillingCatalog([]);
        setVisitBillingCatalogLoading(false);
        setVisitBillingCatalogError('');
        setVisitBillItemId('');
        return undefined;
      }
      const controller = new AbortController();
      const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
      setVisitBillingCatalog([]);
      setVisitBillingCatalogLoading(true);
      setVisitBillingCatalogError('');
      setVisitBillItemId('');
      fetch(`${apiUrl}/clinic-records/billing-catalog?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`, {
        headers: { Authorization: `Bearer ${currentUser.token}` }, signal: controller.signal,
      }).then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || 'Unable to load clinic prices for this service.');
        setVisitBillingCatalog(Array.isArray(body) ? body.filter(item => item.active !== false) : []);
      }).catch(error => {
        if (error.name !== 'AbortError') setVisitBillingCatalogError(error.message || 'Unable to load clinic prices for this service.');
      }).finally(() => { if (!controller.signal.aborted) setVisitBillingCatalogLoading(false); });
      return () => controller.abort();
    }, [selectedVisit, currentUser?.clinic_id, currentUser?.token]);
    useEffect(() => {
      if (!currentUser?.clinic_id || !currentUser?.token) {
        setVaccinationsError('Sign in to your clinic account to view saved vaccination records.');
        setVaccinationRecords([]);
        setVaccinationsLoading(false);
        return undefined;
      }
      const controller = new AbortController();
      const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
      setVaccinationsLoading(true);
      setVaccinationsError('');
      setVaccinationRecords([]);
      fetch(`${apiUrl}/clinic-records/vaccinations?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`, {
        headers: { Authorization: 'Bearer ' + currentUser.token },
        signal: controller.signal,
      }).then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `Unable to load vaccination records (HTTP ${response.status}).`);
        if (!Array.isArray(body)) throw new Error('The vaccination records response was not valid.');
        const matching = body.filter(item => record.databasePetId
          ? String(item.pet_id) === String(record.databasePetId)
          : item.pet?.trim().toLowerCase() === record.name.trim().toLowerCase()
            && item.owner?.trim().toLowerCase() === record.owner.trim().toLowerCase());
        const mapped = matching.map(item => ({
          ...item,
          title: item.vaccine_name || 'Vaccination',
          date: item.date_given || '',
          nextDue: item.next_due || 'Not recorded',
          lotNumber: item.batch_number || 'Not recorded',
          administeredBy: item.administered_by || record.veterinarian || 'Clinic team',
          attendingDoctor: item.administered_by || record.veterinarian || 'Clinic team',
          clinicVerified: item.verified === true,
          stickerUrl: item.sticker_url || '',
          stickerFilename: item.sticker_filename || '',
          shared: item.shared === true,
          sharedBy: item.shared_by || '',
          sharedAt: item.shared_at || '',
          auditLog: [
            { event: 'Vaccination recorded', actor: item.administered_by || record.veterinarian || 'Clinic staff', date: item.created_at },
            ...(item.verified ? [{ event: 'Clinic verification completed', actor: item.verified_by_name || 'Clinic staff', date: item.verified_at }] : []),
          ],
        }));
        setVaccinationRecords(mapped);
      }).catch(error => {
        if (error.name !== 'AbortError') setVaccinationsError(error.message || 'Unable to load vaccination records.');
      }).finally(() => {
        if (!controller.signal.aborted) setVaccinationsLoading(false);
      });
      setSelectedVaccinationId(null);
      return () => controller.abort();
    }, [record.id, record.databasePetId, record.name, record.owner, record.veterinarian, currentUser?.clinic_id, currentUser?.token, patientRecordRefreshKey]);
    useEffect(() => {
      if (!shareOwnerOpen) return;
      if (!currentUser?.clinic_id || !currentUser?.token || !record.name || !record.email) {
        setShareRecordsLoading(false);
        setShareRecordsError('This patient needs a saved clinic record and owner email, and a clinic account must be signed in, before records can be shared.');
        return;
      }
      const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
      const params = new URLSearchParams({
        clinic_id: currentUser.clinic_id,
        pet_name: record.name,
        owner_email: record.email,
      });
      const controller = new AbortController();
      setShareRecordsLoading(true);
      setShareRecordsError('');
      fetch(`${apiUrl}/clinic-records/shareable-records?${params.toString()}`, {
        headers: { Authorization: `Bearer ${currentUser.token}` },
        signal: controller.signal,
      }).then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `Unable to load patient records (HTTP ${response.status}).`);
        setDatabasePetId(body.pet?.id || null);
        const availableRecords = Array.isArray(body.records) ? body.records : [];
        setShareableOwnerRecords(availableRecords);
        setSelectedOwnerRecordIds(shareTargetId && availableRecords.some(item => item.id === shareTargetId && (item.type !== 'vaccine' || item.clinicVerified) && !item.shared) ? [shareTargetId] : []);
      }).catch(error => {
        if (error.name !== 'AbortError') setShareRecordsError(error.message || 'Unable to load patient records.');
      }).finally(() => {
        if (!controller.signal.aborted) setShareRecordsLoading(false);
      });
      return () => controller.abort();
    }, [shareOwnerOpen, currentUser?.clinic_id, currentUser?.token, record.email, record.name, shareTargetId]);
    useEffect(() => {
      if (activeTab !== 'Visits & Check-ups') {
        setSelectedVisit(null);
        setVisitDateRangeOpen(false);
      }
    }, [activeTab]);
    useEffect(() => {
      if (activeTab !== 'Vaccinations') setSelectedVaccinationId(null);
    }, [activeTab]);
    const tabs = ['Overview', 'Diagnosis', 'Visits & Check-ups', 'Service Completion', 'Vaccinations', 'Treatment Records', 'Medications', 'Lab Results', 'Admission History', 'Billing History', 'Files & Documents'];
    const patientAlerts = getPatientMedicalAlerts(record);
    const alerts = patientAlerts.map(alert => alert.trigger);
    const inpatientVisits = record.databasePetId ? admissionRecords.map(stay => ({
      id: `inpatient-${stay.databaseId || stay.id}`,
      inpatientStayId: stay.databaseId || stay.id,
      date: stay.admitted_at || stay.admitted_on,
      title: stay.reason || stay.admission_reason || 'Inpatient admission',
      reason: stay.reason || stay.admission_reason || 'Inpatient admission',
      doctor: stay.veterinarian || 'Not assigned',
      status: stay.status === 'active' ? 'Admitted' : stay.status || 'Discharged',
      visitType: 'Admission',
      sourceType: 'inpatient-admission',
      serviceName: stay.ward ? `Inpatient admission · ${stay.ward}` : 'Inpatient admission',
      notes: [stay.initial_assessment, stay.discharge_assessment].filter(Boolean).join('\n\n'),
    })) : [];
    const visits = record.databasePetId ? [...visitRecords, ...inpatientVisits] : record.recentVisits || [];
    const linkedVaccinationAppointments = new Set(vaccinationRecords.map(item => String(item.appointment_id || '')).filter(Boolean));
    const scheduledVaccinationVisits = visitRecords.filter(visit => (
      /vaccin|rabies/i.test(`${visit.visitType || ''} ${visit.title || ''} ${visit.reason || ''}`)
      && !['completed', 'cancelled', 'canceled'].includes(String(visit.status || '').toLowerCase())
      && !linkedVaccinationAppointments.has(String(visit.appointmentId || visit.id))
    )).filter((visit, index, records) => records.findIndex(candidate => (
      String(candidate.appointmentId || candidate.id) === String(visit.appointmentId || visit.id)
    )) === index).map(visit => ({
      id: `appointment-${visit.appointmentId || visit.id}`,
      title: String(visit.title || 'Vaccination').replace(/^vaccination\s*[-:–—]?\s*/i, '') || 'Vaccination',
      date: null,
      nextDue: visit.date,
      dose: visit.vaccinationDetails?.dose || '—',
      manufacturer: visit.vaccinationDetails?.manufacturer || '',
      lotNumber: visit.vaccinationDetails?.lot_number || '',
      expiryDate: visit.vaccinationDetails?.expiry_date || '',
      administeredBy: visit.doctor,
      appointmentStatus: String(visit.status || '').toLowerCase(),
      isScheduledAppointment: true,
    }));
    const recentVisits = record.databasePetId
      ? visitRecords.filter(visit => String(visit.status).toLowerCase() === 'completed' && Date.parse(visit.date) <= Date.now())
      : visits;
    const latestCompletedVisit = [
      ...recentVisits.filter(visit => visit.appointmentId),
      ...(record.recentVisits || []),
    ]
      .filter(visit => Date.parse(visit.date) <= Date.now())
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))[0];
    const summaryVisit = latestCompletedVisit
      && Date.parse(latestCompletedVisit.date) >= (Date.parse(record.lastVisitTimestamp) || 0)
      ? latestCompletedVisit
      : null;
    const lastVisitDate = storedSummary ? storedSummary.last_visit_at : summaryVisit?.date || record.lastVisitTimestamp;
    const lastVisitReason = storedSummary ? storedSummary.last_visit_reason : summaryVisit?.reason;
    const nextAppointmentText = storedSummary
      ? formatDateTimeText(storedSummary.next_appointment_at, undefined, '')
      : formatDateTimeText(record.nextAppointmentTime, undefined, '')
        || (record.nextAppointment === 'None scheduled' ? '' : record.nextAppointment);
    const weight = storedSummary ? storedSummary.weight : record.weight;
    const weightTarget = storedSummary ? storedSummary.weight_target && `${storedSummary.weight_target} kg` : record.weightTarget;
    const weightMeasuredDate = formatDateText(storedSummary?.weight_measured_at, undefined, '');
    const weightText = Number.isFinite(parseFloat(weight))
      ? (Number.isFinite(Number(weight)) ? `${weight} kg` : weight)
      : '';
    const completedLabVisits = labServiceRecords.filter(({ labResult }) =>
      labResult.serviceCompleted === true || labResult.serviceInvoiceId
      || ['finalized', 'completed', 'complete'].includes(String(labResult.status || '').toLowerCase())
    );
    const completedLabAppointments = new Set(completedLabVisits.map(({ labResult }) =>
      String(labResult.appointment_id || labResult.appointmentId || '')
    ).filter(Boolean));
    const recordedCompletedServices = [
      ...visits.filter(visit => visit.sourceType !== 'lab-result'
        && (visit.completedAt || [visit.status, visit.consultationStatus].some(status =>
          ['completed', 'complete'].includes(String(status || '').toLowerCase())
        ))
        && !(visit.visitType === 'Laboratory' && completedLabAppointments.has(String(visit.appointmentId)))
      ).map(visit => ({ ...visit, date: visit.completedAt || visit.date })),
      ...completedLabVisits.map(visit => {
        const lab = visit.labResult;
        const invoice = billingHistory.find(entry => String(entry.id) === String(lab.serviceInvoiceId || '')
          || String(entry.metadata?.lab_test_id || '') === String(lab.databaseId || ''));
        const billedAt = (lab.serviceCompleted === true || lab.serviceInvoiceId) ? invoice?.issued_at : null;
        return { ...visit, serviceInvoiceId: invoice?.id, date: lab.serviceCompletedAt || billedAt || lab.resultDate || visit.date };
      }),
    ];
    const paidServiceTypes = ['consultation', 'treatment', 'medication', 'vaccination', 'lab_test', 'inpatient'];
    const paidServiceRows = billingHistory.flatMap(invoice => {
      if (String(invoice.status || '').toLowerCase() !== 'paid') return [];
      const labId = invoice.metadata?.lab_test_id;
      const appointmentId = invoice.appointment_id;
      const consultationId = invoice.consultation_id;
      const serviceItems = (invoice.items || []).filter(item => paidServiceTypes.includes(item.item_type));
      if (!labId && !appointmentId && !consultationId && !serviceItems.length) return [];

      const representsInvoice = visit => {
        const lab = visit.labResult;
        if (labId) return Boolean(lab && String(lab.databaseId || lab.id) === String(labId));
        return (lab?.serviceInvoiceId && String(lab.serviceInvoiceId) === String(invoice.id))
          || (appointmentId && String(visit.appointmentId || lab?.appointment_id || lab?.appointmentId || '') === String(appointmentId))
          || (consultationId && String(visit.consultationId || '') === String(consultationId));
      };
      if (recordedCompletedServices.some(representsInvoice)) return [];

      const linkedVisit = labId ? labServiceRecords.find(representsInvoice) : visits.find(representsInvoice);
      const serviceNames = serviceItems.map(item => item.description).filter(Boolean);
      return [{
        ...linkedVisit,
        id: `paid-service-invoice-${invoice.id}`,
        appointmentId: linkedVisit?.appointmentId || appointmentId,
        serviceInvoiceId: invoice.id,
        date: invoice.paid_at || invoice.issued_at,
        title: linkedVisit?.title || serviceNames.join(', ') || invoice.appointment_reason || invoice.lab_test_name || 'Clinic service',
        visitType: linkedVisit?.visitType || String(invoiceType(invoice)).replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase()),
        doctor: linkedVisit?.doctor || invoice.doctor,
        status: 'completed',
      }];
    });
    const completedServices = [...recordedCompletedServices, ...paidServiceRows]
      .sort((first, second) => (Date.parse(second.date) || 0) - (Date.parse(first.date) || 0));
    const detailRows = {
      'Visits & Check-ups': visits.map(visit => ({ ...visit, status: visit.status || 'Completed' })),
      'Service Completion': completedServices,
      Vaccinations: vaccinationRecords,
      Medications: record.medications || [{ date: 'Current', title: alerts.length ? `Review allergy: ${alerts[0]}` : 'No active prescriptions on file', doctor: 'Medication review', status: 'Reviewed' }],
      'Medical History': record.medicalHistory || (alerts.length
        ? alerts.map(alert => ({ date: 'On file', title: alert, doctor: 'Medical alert', status: 'Active' }))
        : [{ date: record.lastVisit, title: 'Routine wellness examination', doctor: record.veterinarian || 'Clinic team', status: 'Reviewed' }]),
      'Treatment Records': record.treatmentRecords || [],
      'Admission History': record.databasePetId ? admissionRecords : (record.admissionHistory || record.inpatientHistory || []),
      'Files & Documents': [...(record.files || []), ...patientDocuments],
      'Lab Results': record.labResults || [],
    }[activeTab] || [];
    const visitTypeOptions = [...new Set(visits.map(visit => (
      visit.visitType || (/vaccin|rabies/i.test(visit.title || '') ? 'Vaccination' : /follow/i.test(visit.title || '') ? 'Follow-up' : 'Check-up')
    )).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const normalizeVisitStatus = status => {
      const normalized = String(status || '').toLowerCase().replace(/[_\s]+/g, '-').replace(/-+/g, '-').trim();
      if (normalized === 'complete') return 'completed';
      if (normalized === 'inprogress') return 'in-progress';
      if (normalized === 'canceled') return 'cancelled';
      return normalized;
    };
    const visitStatusOptions = [...new Set(visits.map(visit => normalizeVisitStatus(visit.status)).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
    const filteredVisitRows = detailRows.filter(entry => {
      const type = entry.visitType || (/vaccin|rabies/i.test(entry.title || '') ? 'Vaccination' : /follow/i.test(entry.title || '') ? 'Follow-up' : 'Check-up');
      const status = normalizeVisitStatus(entry.status);
      const date = toDateInput(entry.date);
      const query = visitSearch.trim().toLowerCase();
      const matchesSearch = !query || [entry.title, entry.reason, type, entry.doctor, entry.status]
        .some(value => String(value || '').toLowerCase().includes(query));
      return matchesSearch
        && (visitTypeFilter === 'all' || type.toLowerCase() === visitTypeFilter)
        && (visitStatusFilter === 'all' || status === visitStatusFilter)
        && (!visitDateFrom || (date && date >= visitDateFrom))
        && (!visitDateTo || (date && date <= visitDateTo));
    }).sort((first, second) => {
      const difference = new Date(first.date).getTime() - new Date(second.date).getTime();
      return visitSortOrder === 'newest' ? -difference : difference;
    });
    useEffect(() => {
      if (!visitDateRangeOpen) return undefined;
      const closeOutside = event => {
        if (event.target?.closest?.('.lab-date-time-popover, .lab-date-time-backdrop')) return;
        if (!visitDateFilterRef.current?.contains(event.target) && !visitDatePopoverRef.current?.contains(event.target)) {
          setVisitDateRangeOpen(false);
        }
      };
      document.addEventListener('mousedown', closeOutside);
      document.addEventListener('touchstart', closeOutside, { passive: true });
      return () => {
        document.removeEventListener('mousedown', closeOutside);
        document.removeEventListener('touchstart', closeOutside);
      };
    }, [visitDateRangeOpen]);
    const openPatientDocument = async entry => {
      documentRequest.current?.abort();
      const controller = new AbortController();
      documentRequest.current = controller;
      setSelectedVisit(null);
      setDocumentViewerLoading(true);
      setDocumentViewerError('');
      setDocumentViewer({
        ...entry,
        title: entry.title || entry.fileName || 'Patient document',
        url: '',
        contentType: entry.contentType || '',
        objectUrl: false,
      });
      try {
        if (entry.data) {
          const contentType = entry.contentType || entry.data.match(/^data:([^;,]+)/)?.[1]
            || ((entry.fileName || entry.title || '').toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/*');
          setDocumentViewer({ ...entry, title: entry.title || entry.fileName || 'Patient document', url: entry.data, contentType, objectUrl: false });
          return;
        }
        if (!entry.downloadEndpoint) throw new Error('This document has no viewable file attached.');
        const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
        const response = await fetch(`${apiUrl}${entry.downloadEndpoint}?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`, {
          headers: { Authorization: `Bearer ${currentUser.token}` },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Unable to open this patient document.');
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        setDocumentViewer({ ...entry, title: entry.title || entry.fileName || 'Patient document', url, contentType: response.headers.get('Content-Type') || entry.contentType || blob.type, objectUrl: true });
      } catch (error) {
        if (!controller.signal.aborted) setDocumentViewerError(error.message || 'Unable to open this patient document.');
      } finally {
        if (!controller.signal.aborted) setDocumentViewerLoading(false);
      }
    };
    const closeDocumentViewer = () => {
      documentRequest.current?.abort();
      setDocumentViewer(null);
      setDocumentViewerError('');
    };
    const openVisit = (visit, fromServiceCompletion = false) => {
      setSelectedVisit(fromServiceCompletion ? { ...visit, fromServiceCompletion, status: 'completed' } : visit);
      setVisitCompletionError('');
      setVisitCompletionResult(null);
      setVisitAttachmentError('');
      if (!fromServiceCompletion && activeTab !== 'Visits & Check-ups') setActiveTab('Visits & Check-ups');
    };
    const uploadVisitLabAttachment = async event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file || !selectedVisit?.labResult || visitAttachmentUploading) return;
      if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) {
        setVisitAttachmentError('Choose a PDF, JPG, or PNG laboratory report.');
        return;
      }
      if (file.size > 4 * 1024 * 1024) {
        setVisitAttachmentError('Laboratory reports must be 4 MB or smaller.');
        return;
      }
      setVisitAttachmentUploading(true);
      setVisitAttachmentError('');
      try {
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Unable to read the selected report file.'));
          reader.readAsDataURL(file);
        });
        const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
        const labTestId = selectedVisit.labResult.databaseId || selectedVisit.labResult.id;
        const response = await fetch(`${apiUrl}/clinic-records/lab-tests/${encodeURIComponent(labTestId)}/report?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${currentUser.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: file.name, content_type: file.type, data }),
        });
        const attachment = await response.json().catch(() => null);
        if (!response.ok) throw new Error(attachment?.error || `Unable to upload laboratory report (HTTP ${response.status}).`);
        const uploadedFile = {
          attachmentId: attachment.id,
          title: attachment.filename || file.name,
          fileName: attachment.filename || file.name,
          date: attachment.uploaded_at || new Date().toISOString(),
          contentType: attachment.content_type || file.type,
          downloadEndpoint: `/clinic-records/attachments/${attachment.id}/content`,
        };
        setSelectedVisit(current => current ? {
          ...current,
          attachments: [...(current.attachments || []), uploadedFile],
          labResult: {
            ...current.labResult,
            reportAttachmentId: attachment.id,
            fileName: uploadedFile.fileName,
            reportContentType: uploadedFile.contentType,
            downloadable: true,
          },
        } : current);
        setPatientRecordRefreshKey(key => key + 1);
      } catch (error) {
        setVisitAttachmentError(error.message || 'Unable to upload laboratory report.');
      } finally {
        setVisitAttachmentUploading(false);
      }
    };
    const getVisitBillingKey = visit => visit?.appointmentId
      ? `appointment:${visit.appointmentId}`
      : visit?.labResult
        ? `lab:${visit.labResult.databaseId || visit.labResult.id}`
        : '';
    const confirmVisitServiceComplete = async () => {
      if ((!selectedVisit?.appointmentId && !selectedVisit?.labResult) || !visitBillItemId || visitCompletionSaving) return;
      setVisitCompletionSaving(true);
      setVisitCompletionError('');
      const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
      const query = `?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`;
      const headers = { Authorization: `Bearer ${currentUser.token}`, 'Content-Type': 'application/json' };
      const item = visitBillingCatalog.find(entry => String(entry.id) === String(visitBillItemId));
      try {
        let completePayload;
        if (selectedVisit.appointmentId) {
          const startResponse = await fetch(`${apiUrl}/clinic-records/appointments/${selectedVisit.appointmentId}/start-consultation${query}`, { method: 'POST', headers, body: '{}' });
          const startPayload = await startResponse.json().catch(() => ({}));
          if (!startResponse.ok) throw new Error(startPayload.error || 'Unable to start service completion.');
          const notes = {
            chiefComplaint: selectedVisit.reason || selectedVisit.title,
            diagnosis: selectedVisit.reason || selectedVisit.title,
            clinicalFindings: selectedVisit.notes || 'Service completed by the attending veterinarian.',
            outcome: 'Service completed',
            treatment: item?.item_type === 'treatment' ? item.name : '',
            vaccinations: item?.item_type === 'vaccination' ? item.name : '',
            billingItems: [{ catalog_item_id: Number(visitBillItemId), quantity: 1, clinical_details: selectedVisit.reason || selectedVisit.title }],
          };
          const saveResponse = await fetch(`${apiUrl}/clinic-records/appointments/${selectedVisit.appointmentId}/consultation${query}`, { method: 'PUT', headers, body: JSON.stringify({ notes, owner_visible: false }) });
          const savePayload = await saveResponse.json().catch(() => ({}));
          if (!saveResponse.ok) throw new Error(savePayload.error || 'Unable to save service details.');
          const completeResponse = await fetch(`${apiUrl}/clinic-records/appointments/${selectedVisit.appointmentId}/complete-consultation${query}`, { method: 'POST', headers, body: JSON.stringify({ reason: 'Doctor confirmed service completion.' }) });
          completePayload = await completeResponse.json().catch(() => ({}));
          if (!completeResponse.ok) throw new Error(completePayload.error || 'Unable to complete this service.');
        } else {
          const labTestId = selectedVisit.labResult.databaseId || selectedVisit.labResult.id;
          const completeResponse = await fetch(`${apiUrl}/clinic-records/lab-tests/${encodeURIComponent(labTestId)}/complete-service${query}`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ catalog_item_id: Number(visitBillItemId) }),
          });
          completePayload = await completeResponse.json().catch(() => ({}));
          if (!completeResponse.ok) throw new Error(completePayload.error || 'Unable to complete and bill this laboratory service.');
        }
        const visitKey = getVisitBillingKey(selectedVisit);
        setVisitCompletionResult({ visitKey, invoiceId: completePayload.invoice?.id || null });
        setSelectedVisit(current => current ? {
          ...current,
          serviceCompleted: true,
          labResult: current.labResult ? { ...current.labResult, serviceCompleted: true } : current.labResult,
        } : current);
        setPatientRecordRefreshKey(key => key + 1);
        notifySuccess(
          'Service completed',
          completePayload.invoice
            ? `Invoice #${completePayload.invoice.id} was sent to Local Clinic Records Billing. Related patient records have been updated.`
            : `${record.name}'s visit and related patient records have been updated.`
        );
      } catch (error) {
        setVisitCompletionError(error.message || 'Unable to complete this service.');
      } finally {
        setVisitCompletionSaving(false);
      }
    };
    const selectedVisitDetails = selectedVisit || null;
    const selectedVaccination = vaccinationRecords.find(item => item.id === selectedVaccinationId) || null;
    const verificationVaccination = vaccinationRecords.find(item => item.id === verifyVaccinationId) || null;
    const vaccinationRows = [...vaccinationRecords, ...scheduledVaccinationVisits].map(item => {
      if (item.isScheduledAppointment) {
        const overdue = item.appointmentStatus === 'due';
        return { ...item, isSuperseded: false, isOverdue: overdue, isUpToDate: false };
      }
      if (String(item.status || '').toLowerCase() === 'scheduled') {
        return { ...item, isSuperseded: false, isOverdue: false, isUpToDate: false };
      }
      const family = getVaccinationFamily(item.title || item.vaccine_name);
      const dateGiven = getVaccinationDueDate(item.date || item.date_given);
      const isSuperseded = vaccinationRecords.some(other => {
        if (other.id === item.id || getVaccinationFamily(other.title || other.vaccine_name) !== family) return false;
        const otherDate = getVaccinationDueDate(other.date || other.date_given);
        return Boolean(dateGiven && otherDate && otherDate > dateGiven);
      });
      const dueDate = getVaccinationDueDate(item.nextDue || item.next_due);
      const overdue = !isSuperseded && Boolean(dueDate && dueDate < new Date(new Date().setHours(0, 0, 0, 0)));
      return { ...item, isSuperseded, isOverdue: overdue, isUpToDate: !isSuperseded && Boolean(dueDate && !overdue) };
    });
    const overdueVaccinationRows = vaccinationRows.filter(item => item.isOverdue);
    const latestVaccination = vaccinationRows
      .filter(item => {
        const given = getVaccinationDueDate(item.date);
        return !item.archived && !item.isScheduledAppointment
          && !['scheduled', 'cancelled', 'canceled'].includes(String(item.status || '').toLowerCase())
          && given && given <= new Date();
      })
      .sort((a, b) => getVaccinationDueDate(b.date) - getVaccinationDueDate(a.date))[0];
    const lastVaccineDate = storedSummary ? storedSummary.last_vaccination_date : latestVaccination?.date;
    const lastVaccineName = storedSummary ? storedSummary.last_vaccine_name : latestVaccination?.vaccine_name;
    const nextDose = getVaccinationDueDate(storedSummary ? storedSummary.next_vaccine_dose_due : latestVaccination?.nextDue);
    const visibleVaccinationRows = vaccinationRows.filter(item => (
      !Boolean(item.archived)
      && [item.title, item.lotNumber, item.manufacturer, item.dose, item.administeredBy]
        .some(value => String(value || '').toLowerCase().includes(vaccinationSearch.trim().toLowerCase()))
    ));
    const isVaccinationDueSoon = item => {
      const dueDate = getVaccinationDueDate(item.nextDue || item.next_due);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const limit = new Date(today);
      limit.setDate(limit.getDate() + 30);
      return Boolean(item.isUpToDate && dueDate && dueDate >= today && dueDate <= limit);
    };
    const vaccinationStatusCounts = {
      All: vaccinationRows.filter(item => !item.archived).length,
      Overdue: vaccinationRows.filter(item => !item.archived && item.isOverdue).length,
      'Due soon': vaccinationRows.filter(item => !item.archived && isVaccinationDueSoon(item)).length,
      Completed: vaccinationRows.filter(item => !item.archived && Boolean(getVaccinationDueDate(item.date || item.date_given))).length,
    };
    const filteredVaccinationRows = visibleVaccinationRows.filter(item => (
      vaccinationFilter === 'All'
      || (vaccinationFilter === 'Overdue' && item.isOverdue)
      || (vaccinationFilter === 'Due soon' && isVaccinationDueSoon(item))
      || (vaccinationFilter === 'Completed' && Boolean(getVaccinationDueDate(item.date || item.date_given)))
    ));
    const submitPatientVaccination = async event => {
      event.preventDefault();
      if (!record.databasePetId || !currentUser?.clinic_id || !currentUser?.token) {
        setAddVaccinationError('A saved clinic patient and signed-in clinic account are required.');
        return;
      }
      const form = new FormData(event.currentTarget);
      setAddVaccinationSaving(true);
      setAddVaccinationError('');
      try {
        const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
        const response = await fetch(`${apiUrl}/clinic-records/vaccinations?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${currentUser.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pet_id: record.databasePetId,
            vaccine_name: String(form.get('vaccine_name') || '').trim(),
            date_given: form.get('date_given'),
            next_due: form.get('next_due') || null,
            batch_number: String(form.get('batch_number') || '').trim(),
            manufacturer: String(form.get('manufacturer') || '').trim(),
            dose: String(form.get('dose') || '').trim(),
            administered_by: currentUser.id,
          }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || Object.values(payload.fields || {})[0] || 'Unable to save the vaccination.');
        const saved = {
          ...payload,
          title: payload.vaccine_name || 'Vaccination',
          date: payload.date_given || '',
          nextDue: payload.next_due || 'Not recorded',
          lotNumber: payload.batch_number || 'Not recorded',
          administeredBy: payload.administered_by_name || currentUser.name || 'Clinic team',
          attendingDoctor: payload.administered_by_name || currentUser.name || 'Clinic team',
          clinicVerified: payload.verified === true,
          stickerUrl: payload.sticker_url || '',
          stickerFilename: payload.sticker_filename || '',
          shared: payload.shared === true,
          auditLog: [{ event: 'Vaccination recorded', actor: payload.administered_by_name || currentUser.name || 'Clinic staff', date: payload.created_at }],
        };
        setVaccinationRecords(previous => [saved, ...previous]);
        setSummaryRefreshKey(key => key + 1);
        setVaccinationFilter('All');
        setAddVaccinationOpen(false);
        notifySuccess('Vaccination added', `${saved.title} was added to ${record.name}'s patient record.`);
      } catch (error) {
        setAddVaccinationError(error.message || 'Unable to save the vaccination.');
      } finally {
        setAddVaccinationSaving(false);
      }
    };
    const applyVerifiedVaccination = payload => {
      if (!verificationVaccination) return;
      setVaccinationRecords(previous => previous.map(item => Number(item.id) === Number(payload.id) ? {
        ...item,
        ...payload,
        clinicVerified: payload.verified === true,
        verifiedBy: payload.verified_by_name || currentUser.name || 'Clinic staff',
        verifiedAt: payload.verified_at,
        stickerUrl: payload.sticker_url || item.stickerUrl,
        stickerFilename: payload.sticker_filename || item.stickerFilename,
        shared: item.shared,
        title: payload.vaccine_name || item.title,
        date: payload.date_given || item.date,
        nextDue: payload.next_due || item.nextDue,
        administeredBy: payload.administered_by || item.administeredBy,
        auditLog: [...item.auditLog, { event: 'Clinic verification completed', actor: payload.verified_by_name || currentUser.name || 'Clinic staff', date: payload.verified_at }],
      } : item));
      setVerifyVaccinationId(null);
      setSelectedVaccinationId(null);
      notifySuccess('Vaccination verified', 'The clinic record has been updated and can now be shared with the owner.');
    };
    const selectedVisitType = selectedVisit
      ? selectedVisitDetails.visitType
        || (/vaccin|rabies/i.test(selectedVisit.title) ? 'Vaccination' : /follow/i.test(selectedVisit.title) ? 'Follow-up' : 'Check-up')
      : '';
    const selectedVisitIsCheckup = Boolean(selectedVisit && !selectedVisit.labResult
      && /\bcheck[\s-]?up\b/i.test(`${selectedVisit.visitType || selectedVisitType} ${selectedVisit.title}`));
    const useServiceDrawerLayout = selectedVisitIsCheckup || selectedVisit?.fromServiceCompletion;
    const visitBillingItems = visitBillingCatalog.filter(item => {
      const reason = `${selectedVisitType} ${selectedVisit?.serviceCategory || ''} ${selectedVisit?.serviceName || ''} ${selectedVisit?.reason || ''} ${selectedVisit?.title || ''}`.toLowerCase();
      const category = String(item.category || '').toLowerCase();
      if (/vaccin|rabies/.test(reason)) return item.item_type === 'vaccination' || category === 'vaccination';
      if (/dent/.test(reason)) return category === 'dental' || ['treatment', 'consultation'].includes(item.item_type);
      if (/surg/.test(reason)) return category === 'surgery' || ['treatment', 'consultation'].includes(item.item_type);
      if (/groom|bath|trimming/.test(reason)) return category === 'grooming' || item.item_type === 'treatment';
      if (/treatment|procedure|wound|injection|catheter|deworm|oxygen|monitoring/.test(reason)) return category === 'treatment' || ['treatment', 'consultation'].includes(item.item_type);
      if (/lab|blood|test/.test(reason)) return item.item_type === 'lab_test';
      if (/confin|hospital|inpatient/.test(reason)) return category === 'confinement' || item.item_type === 'inpatient';
      if (/follow|check-up|checkup|wellness|consultation/.test(reason)) return item.item_type === 'consultation' || category === 'consultation';
      return ['consultation', 'treatment', 'medication', 'vaccination', 'lab_test', 'inpatient'].includes(item.item_type);
    });
    useEffect(() => {
      if (!selectedVisit || visitBillItemId || visitBillingCatalogLoading || !visitBillingItems.length) return;
      const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const serviceName = normalize(selectedVisit.serviceName);
      const title = normalize(selectedVisit.title);
      const reason = normalize(selectedVisit.reason);
      const scoredItems = visitBillingItems.map(item => {
        const name = normalize(item.name);
        const score = serviceName && name === serviceName ? 100
          : title && name === title ? 90
            : serviceName && (name.includes(serviceName) || serviceName.includes(name)) ? 80
              : title && (name.includes(title) || title.includes(name)) ? 70
                : reason && (name.includes(reason) || reason.includes(name)) ? 60
                  : 0;
        return { item, score };
      }).sort((first, second) => second.score - first.score);
      const bestMatch = scoredItems[0];
      const unambiguousTextMatch = bestMatch?.score > 0
        && (scoredItems.length === 1 || bestMatch.score > scoredItems[1].score);
      const onlyCategoryMatch = visitBillingItems.length === 1;
      if (unambiguousTextMatch || onlyCategoryMatch) {
        setVisitBillItemId(String(bestMatch.item.id));
      }
    }, [selectedVisit, visitBillItemId, visitBillingCatalogLoading, visitBillingItems]);
    const selectedVisitBillingItem = visitBillingItems.find(item => String(item.id) === String(visitBillItemId));
    const selectedVisitInvoice = selectedVisit
      ? billingHistory.find(invoice => (
        selectedVisit.serviceInvoiceId
          ? String(invoice.id) === String(selectedVisit.serviceInvoiceId)
          : (selectedVisit.appointmentId && String(invoice.appointment_id) === String(selectedVisit.appointmentId))
            || (selectedVisit.labResult?.databaseId
              && String(invoice.metadata?.lab_test_id || '') === String(selectedVisit.labResult.databaseId))
      ))
      : null;
    const selectedVisitKey = getVisitBillingKey(selectedVisit);
    const selectedVisitCompletionSucceeded = Boolean(
      selectedVisitInvoice
      || (selectedVisitKey && visitCompletionResult?.visitKey === selectedVisitKey)
    );
    const selectedVisitInvoiceId = selectedVisitInvoice?.id
      || (visitCompletionResult?.visitKey === selectedVisitKey ? visitCompletionResult.invoiceId : null);
    const selectedVisitCanBeBilled = Boolean(
      selectedVisit
      && !selectedVisit.fromServiceCompletion
      && (selectedVisit.appointmentId || selectedVisit.labResult)
      && !['cancelled', 'canceled'].includes(String(selectedVisit.status || '').toLowerCase())
      && !selectedVisitCompletionSucceeded
      && !selectedVisit.serviceCompleted
      && !selectedVisit.labResult?.serviceCompleted
    );
    const openSelectedVisitBilling = () => {
      if (selectedVisit?.fromServiceCompletion && selectedVisitInvoice) {
        setSelectedVisit(null);
        setSelectedBillingInvoiceId(selectedVisitInvoice.id);
        setActiveTab('Billing History');
        return;
      }
      onNavigate?.('clinic', { tab: 'consultation', invoiceId: selectedVisitInvoiceId });
    };
    const selectedVisitInvoiceAmount = selectedVisitInvoice
      ? selectedVisitInvoice.items?.length
        ? selectedVisitInvoice.items.reduce((total, item) => total + (Number(item.line_total) || 0), 0)
        : Number(selectedVisitInvoice.total)
      : null;
    const selectedVisitAmount = Number.isFinite(selectedVisitInvoiceAmount)
      ? selectedVisitInvoiceAmount
      : selectedVisit?.amount != null && Number.isFinite(Number(selectedVisit.amount))
        ? Number(selectedVisit.amount)
        : selectedVisitBillingItem ? Number(selectedVisitBillingItem.unit_price)
          : visitBillingItems.find(item => {
            const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            const catalogName = normalize(item.name);
            const visitService = normalize(selectedVisit?.serviceName);
            const visitTitle = normalize(selectedVisit?.title);
            return (visitService && catalogName === visitService) || (visitTitle && catalogName === visitTitle);
          })?.unit_price ?? (visitBillingItems.length === 1 ? Number(visitBillingItems[0].unit_price) : null);
    const selectedVisitDisplayStatus = selectedVisit?.fromServiceCompletion
      ? 'Completed'
      : selectedVisit?.labResult?.status || selectedVisit?.status || 'Completed';
    const selectedVisitStatusLabel = selectedVisit
      ? String(selectedVisitDisplayStatus)
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, letter => letter.toUpperCase())
      : '';
    const visitLinksLoading = Boolean(visitRelatedScope && currentUser?.token && currentUser?.clinic_id && !selectedVisitRelated);
    const visitLinkCounts = selectedVisitRelated?.data?.counts;
    const standaloneVisitAttachments = selectedVisit && !selectedAppointmentId
      ? [
        ...(selectedVisitDetails.attachments || []),
        ...(selectedVisit.labResult?.reportAttachmentId && !(selectedVisitDetails.attachments || []).some(file => String(file.attachmentId || file.id) === String(selectedVisit.labResult.reportAttachmentId))
          ? [{
            attachmentId: selectedVisit.labResult.reportAttachmentId,
            title: selectedVisit.labResult.fileName || 'Laboratory report',
            fileName: selectedVisit.labResult.fileName || 'Laboratory report',
            contentType: selectedVisit.labResult.reportContentType,
            downloadEndpoint: `/clinic-records/attachments/${selectedVisit.labResult.reportAttachmentId}/content`,
            date: selectedVisit.date,
          }]
          : []),
      ]
      : [];
    const selectedVisitAttachments = selectedVisitRelated?.data?.attachments ?? standaloneVisitAttachments;
    const visitAttachmentStatus = visitLinksLoading ? 'Loading visit attachments…'
      : selectedAppointmentId && !selectedVisitRelated?.data ? 'Visit attachments unavailable.'
        : selectedVisitAttachments.length ? `${selectedVisitAttachments.length} file${selectedVisitAttachments.length === 1 ? '' : 's'} linked to this visit.`
          : 'No attachments linked to this visit.';
    const detailAction = label => notifySuccess(label, `${label} for ${record.name} is not connected yet.`);
    const exportSectionNames = Object.keys(reportSections);
    const selectedReportSections = exportSectionNames.filter(section => reportSections[section]);
    const allReportSectionsSelected = selectedReportSections.length === exportSectionNames.length;
    const openExportReport = () => {
      setReportSections(Object.fromEntries(exportSectionNames.map(section => [section, true])));
      setReportDateRange('All records');
      setReportFormat('PDF');
      setIncludeInternalNotes(false);
      setExportReportOpen(true);
    };
    const reportData = () => {
      const inDateRange = entry => {
        if (reportDateRange === 'All records') return true;
        const parsed = new Date(entry.date || '');
        if (Number.isNaN(parsed.getTime())) return true;
        const rangeStart = new Date();
        rangeStart.setHours(0, 0, 0, 0);
        rangeStart.setDate(rangeStart.getDate() - (reportDateRange === 'Past 30 days' ? 30 : 365));
        return parsed >= rangeStart;
      };
      const filteredRows = rows => (rows || []).filter(inDateRange);
      const sections = {
        'Patient and owner information': [
          ['Patient', record.name],
          ['Patient ID', record.id],
          ['Species / breed', `${record.species} · ${record.breed}`],
          ['Age / date of birth', `${record.age || 'Not recorded'}${record.birthDate ? ` · ${formatDateText(record.birthDate)}` : ''}`],
          ['Weight', record.weight || 'Not recorded'],
          ['Owner', record.owner || 'Not recorded'],
          ['Phone', record.phone || 'Not recorded'],
          ['Email', record.email || 'Not recorded'],
          ['Address', record.address || 'Not recorded'],
          ['Status', record.status || 'Not recorded'],
          ...(alerts.length ? [['Medical alerts', alerts.join(', ')]] : []),
        ],
        'Medical history': filteredRows(record.medicalHistory || (alerts.length
          ? alerts.map(alert => ({ date: 'On file', title: alert, doctor: 'Medical alert', status: 'Active' }))
          : [])),
        'Visits and check-ups': filteredRows(visits),
        'Lab results': filteredRows(record.labResults || []),
        Vaccinations: filteredRows(record.vaccinations || []),
        'Treatment records': filteredRows(record.treatmentRecords || []),
        Medications: filteredRows(record.medications || []),
      };
      if (includeInternalNotes && record.notes) {
        sections['Internal notes'] = [[record.notes]];
      }
      return selectedReportSections
        .filter(section => sections[section])
        .map(section => ({ title: section, entries: sections[section] }))
        .concat(includeInternalNotes && record.notes ? [{ title: 'Internal notes', entries: [[record.notes]] }] : []);
    };
    const generatePatientReport = event => {
      event.preventDefault();
      if (!selectedReportSections.length) return;
      const sections = reportData();
      if (reportFormat === 'Print') {
        const printWindow = window.open('', '_blank');
        if (!printWindow) {
          notifySuccess('Allow pop-ups to print', 'Enable pop-ups for this site, then try printing the report again.');
          return;
        }
        const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
          '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        })[character]);
        const printableSections = sections.map(section => {
          const rows = section.entries.map(entry => Array.isArray(entry)
            ? `<tr>${entry.map(value => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`
            : `<tr><td>${escapeHtml(entry.date || '—')}</td><td>${escapeHtml(entry.title || '—')}</td><td>${escapeHtml(entry.doctor || '—')}</td><td>${escapeHtml(entry.status || '—')}</td></tr>`).join('');
          const headings = Array.isArray(section.entries[0])
            ? ''
            : '<thead><tr><th>Date</th><th>Details</th><th>Recorded by</th><th>Status</th></tr></thead>';
          return `<section><h2>${escapeHtml(section.title)}</h2><table>${headings}<tbody>${rows || `<tr><td colspan="4">No records available for this date range.</td></tr>`}</tbody></table></section>`;
        }).join('');
        printWindow.document.write(`<!doctype html><html><head><title>${escapeHtml(record.name)} - Patient report</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px Arial,sans-serif;color:#183b35;margin:28px}h1{font-size:24px;margin:0 0 4px}p{color:#526b64;margin:0 0 22px}h2{font-size:17px;margin:22px 0 8px}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{text-align:left;vertical-align:top;border:1px solid #d8e4df;padding:8px;overflow-wrap:anywhere}th{background:#edf6f3}@media print{body{margin:14mm}}</style></head><body><h1>${escapeHtml(record.name)} · Patient report</h1><p>Generated ${escapeHtml(formatDateText(new Date()))} · Date range: ${escapeHtml(reportDateRange)}</p>${printableSections}<script>window.onload=()=>window.print()</script></body></html>`);
        printWindow.document.close();
        setExportReportOpen(false);
        return;
      }
      const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 15;
      let y = 18;
      pdf.setTextColor(23, 61, 55);
      pdf.setFontSize(19);
      pdf.text(`${record.name} · Patient report`, margin, y);
      y += 7;
      pdf.setFontSize(9);
      pdf.setTextColor(82, 107, 100);
      pdf.text(`Generated ${formatDateText(new Date())} · Date range: ${reportDateRange}`, margin, y);
      y += 8;
      sections.forEach(section => {
        if (y > pageHeight - 25) {
          pdf.addPage();
          y = 18;
        }
        pdf.setFontSize(13);
        pdf.setTextColor(8, 102, 87);
        pdf.text(section.title, margin, y);
        y += 6;
        pdf.setFontSize(9);
        pdf.setTextColor(32, 47, 43);
        if (!section.entries.length) {
          pdf.text('No records available for this date range.', margin, y);
          y += 6;
        }
        section.entries.forEach(entry => {
          const values = Array.isArray(entry)
            ? entry
            : [entry.date || '—', entry.title || '—', entry.doctor || '—', entry.status || '—'];
          const line = values.map(value => String(value ?? '')).join(' · ');
          const wrapped = pdf.splitTextToSize(line, pageWidth - margin * 2);
          const blockHeight = wrapped.length * 4.5 + 2;
          if (y + blockHeight > pageHeight - 14) {
            pdf.addPage();
            y = 18;
          }
          pdf.text(wrapped, margin, y);
          y += blockHeight;
        });
        y += 4;
      });
      pdf.save(`${record.name.replace(/[^a-z0-9-_]/gi, '-')}-patient-report.pdf`);
      setExportReportOpen(false);
      notifySuccess('Report generated', `${record.name}'s patient report has been downloaded.`);
    };
    const contactOwner = () => {
      if (onNavigate) {
        onNavigate('inbox', {
          pet_id: record.databasePetId || record.pet_id || record.id,
          id: record.id,
          name: record.owner,
          phone: record.phone || '',
          pet: record.name,
          species: record.species,
          breed: record.breed,
          age: record.age,
          sex: record.gender || '',
          weight: record.weight || '',
          staff: record.veterinarian || 'Clinic team',
          assignedTo: record.veterinarian || 'Clinic team',
        });
        return;
      }
      detailAction('Contact owner');
    };
    const selectableOwnerRecords = shareableOwnerRecords.filter(item => item.type !== 'vaccine' || (item.clinicVerified && !item.shared));
    const allOwnerRecordsSelected = selectableOwnerRecords.length > 0
      && selectableOwnerRecords.every(item => selectedOwnerRecordIds.includes(item.id));
    const openShareOwner = (targetId = null) => {
      setShareableOwnerRecords([]);
      setDatabasePetId(null);
      setSelectedOwnerRecordIds([]);
      setShareTargetId(targetId);
      setShareRecordsError('');
      setOwnerShareMessage(`Here are the records we've selected for ${record.name}. Call us if you have any questions.`);
      setOwnerShareNotify(true);
      setAddDoctorUpdateOpen(false);
      setDoctorShareUpdateForm({ category: 'Visit update', title: '', detail: '' });
      setShareOwnerOpen(true);
    };
    const addDoctorShareUpdate = event => {
      event.preventDefault();
      const title = doctorShareUpdateForm.title.trim();
      const detail = doctorShareUpdateForm.detail.trim();
      if (!title || !detail) return;
      const update = {
        id: `doctor-update:${Date.now()}`,
        type: 'doctor-update',
        category: doctorShareUpdateForm.category,
        title,
        detail,
        date: new Date().toISOString(),
      };
      setShareableOwnerRecords(previous => [...previous, update]);
      setSelectedOwnerRecordIds(previous => [...previous, update.id]);
      setDoctorShareUpdateForm({ category: 'Visit update', title: '', detail: '' });
      setAddDoctorUpdateOpen(false);
    };
    const saveOwnerShareSelection = async event => {
      event.preventDefault();
      const selectedRecords = shareableOwnerRecords.filter(item => selectedOwnerRecordIds.includes(item.id));
      if (!selectedRecords.length) return;
      if (!currentUser?.clinic_id || !currentUser?.token || !databasePetId) {
        setShareRecordsError('This patient is not linked to a saved clinic record. Confirm the clinic, pet name, and owner email before sharing.');
        return;
      }
      setShareSaving(true);
      setShareRecordsError('');
      try {
        const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
        const response = await fetch(`${apiUrl}/clinic-records/shareable-records?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${currentUser.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pet_id: databasePetId,
            records: selectedRecords.map(({ id, type, category, title, detail }) => ({ id, type, category, title, detail })),
            message: ownerShareMessage.trim(),
            notification_requested: ownerShareNotify,
          }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `Unable to share records (HTTP ${response.status}).`);
        onSave({
          ...record,
          ownerShareSelections: [...(record.ownerShareSelections || []), body.share],
        });
        const sharedVaccineIds = new Set(selectedRecords.filter(item => item.type === 'vaccine').map(item => Number(item.id.slice('vaccine:'.length))));
        setVaccinationRecords(previous => previous.map(item => sharedVaccineIds.has(Number(item.id)) ? { ...item, shared: true } : item));
        setShareOwnerOpen(false);
        setShareTargetId(null);
        notifySuccess('Records shared with owner', `${selectedRecords.length} selected record${selectedRecords.length === 1 ? '' : 's'} are now available in the linked PetWatch account. Push notifications are not connected yet.`);
      } catch (error) {
        setShareRecordsError(error.message || 'Unable to share records. Please try again.');
      } finally {
        setShareSaving(false);
      }
    };
    const openImportImage = () => {
      setImportFile(null);
      setImportType('External veterinary clinic record');
      setImportLink('Patient record');
      setImportDescription('');
      setShareImportedFile(false);
      setImportError('');
      setImportImageOpen(true);
    };
    const selectImportFile = event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
      if (!allowedTypes.includes(file.type)) {
        setImportError('Choose a JPG, PNG, or PDF file.');
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        setImportError('The selected file must be 10 MB or smaller.');
        return;
      }
      setImportError('');
      setImportFile(file);
    };
    const saveImportedFile = async event => {
      event.preventDefault();
      if (!importFile) {
        setImportError('Choose a photo or document before importing.');
        return;
      }
      try {
        const fileData = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') resolve(reader.result);
            else reject(new Error('The selected file could not be read.'));
          };
          reader.onerror = () => reject(reader.error || new Error('The selected file could not be read.'));
          reader.readAsDataURL(importFile);
        });
        const today = formatDateText(new Date(), 'en-GB');
        const importedRecord = {
          id: crypto.randomUUID(),
          date: today,
          title: importDescription.trim() || importFile.name,
          doctor: currentUser?.name || record.veterinarian || 'Clinic records',
          status: 'Available',
          fileName: importFile.name,
          fileType: importType,
          contentType: importFile.type,
          linkedTo: importLink,
          sharedWithOwner: shareImportedFile,
          data: fileData,
        };
        onSave({ ...record, files: [importedRecord, ...(record.files || [])] });
        setImportImageOpen(false);
        setActiveTab('Files & Documents');
        notifySuccess('Document added', `${importFile.name} was added to ${record.name}'s supporting documents.`);
      } catch (error) {
        setImportError(error.message || 'Unable to read the selected file. Please try again.');
      }
    };
    const openPatientEdit = () => {
      setEditError('');
      setEditForm({
        name: record.name,
        status: record.status,
        species: record.species,
        breed: record.breed,
        colorName: record.colorName || '',
        gender: record.gender || '',
        birthDate: toDateInput(record.birthDate),
        weight: String(parseFloat(record.weight) || ''),
        weightTarget: String(parseFloat(record.weightTarget) || ''),
        microchip: record.microchip === 'Not recorded' ? '' : record.microchip || '',
        reproductiveStatus: record.reproductiveStatus || 'Not recorded',
        allergies: (record.medicalAlerts || (record.alert ? [record.alert] : [])).join(', '),
        clinicalAlerts: record.clinicalAlerts || [],
      });
      setEditOpen(true);
    };
    const togglePatientArchive = async () => {
      setArchiveSaving(true);
      setArchiveError('');
      try {
        const archived = record.status !== 'Archived';
        const updatedRecord = await onArchive(record, archived);
        onSave(updatedRecord);
        notifySuccess(archived ? 'Patient archived' : 'Patient restored', `${record.name}'s patient record was ${archived ? 'archived' : 'restored'}.`);
      } catch (error) {
        setArchiveError(error.message || 'Unable to update this patient record.');
      } finally {
        setArchiveSaving(false);
      }
    };
    const savePatientEdit = async event => {
      event.preventDefault();
      if (!editForm.name.trim() || !editForm.species || !editForm.breed.trim() || !editForm.birthDate || !editForm.weight) {
        setEditError('Complete all required patient fields before saving.');
        return;
      }
      const allergies = editForm.allergies.split(',').map(value => value.trim()).filter(Boolean);
      const updatedRecord = {
        ...record,
        name: editForm.name.trim(),
        status: editForm.status,
        species: editForm.species,
        breed: editForm.breed.trim(),
        colorName: editForm.colorName.trim(),
        gender: editForm.gender,
        birthDate: formatBirthDate(editForm.birthDate),
        age: calculateAge(editForm.birthDate),
        weight: `${editForm.weight} kg`,
        weightTarget: editForm.weightTarget ? `${editForm.weightTarget} kg` : '',
        microchip: editForm.microchip.trim() || 'Not recorded',
        reproductiveStatus: editForm.reproductiveStatus,
        medicalAlerts: allergies,
        clinicalAlerts: editForm.clinicalAlerts,
        allergies: allergies.join(', ') || 'None reported',
        alert: allergies[0] || '',
      };
      try {
        let savedRecord = updatedRecord;
        if (record.databasePetId && currentUser?.clinic_id && currentUser?.token) {
          const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
          const response = await fetch(`${apiUrl}/clinic-records/pets/${record.databasePetId}?clinic_id=${encodeURIComponent(currentUser.clinic_id)}`, {
            method: 'PUT',
            headers: { Authorization: 'Bearer ' + currentUser.token, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              client_id: record.client_id,
              name: updatedRecord.name,
              species: updatedRecord.species,
              breed: updatedRecord.breed,
              sex: ['male', 'female'].includes(updatedRecord.gender.toLowerCase()) ? updatedRecord.gender.toLowerCase() : 'unknown',
              birth_date: editForm.birthDate,
              color: updatedRecord.colorName,
              microchip: editForm.microchip.trim(),
              weight: editForm.weight,
              weight_target: editForm.weightTarget,
              allergies: allergies.join(', '),
              medical_alerts: editForm.clinicalAlerts,
              age: updatedRecord.age,
              archived: updatedRecord.status === 'Archived',
            }),
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(payload.error || `Unable to save pet information (HTTP ${response.status}).`);
          savedRecord = {
            ...updatedRecord,
            ...payload,
            id: record.id,
            databasePetId: payload.id,
            birthDate: payload.birth_date ? String(payload.birth_date).slice(0, 10) : updatedRecord.birthDate,
            gender: payload.sex && payload.sex !== 'unknown' ? payload.sex : 'Not recorded',
            colorName: payload.color || 'Not recorded',
            microchip: payload.microchip || 'Not recorded',
            weight: payload.metadata?.weight ? `${payload.metadata.weight} kg` : updatedRecord.weight,
            weightTarget: payload.metadata?.weight_target ? `${payload.metadata.weight_target} kg` : updatedRecord.weightTarget,
            allergies: payload.metadata?.allergies || 'None reported',
            medicalAlerts: payload.metadata?.allergies ? String(payload.metadata.allergies).split(',').map(value => value.trim()).filter(Boolean) : [],
            clinicalAlerts: payload.metadata?.medical_alerts || [],
          };
        }
        await onSave(savedRecord);
        setSummaryRefreshKey(key => key + 1);
        setEditOpen(false);
        notifySuccess('Patient updated', `${savedRecord.name}'s details were saved to the clinic record.`);
      } catch (saveError) {
        setEditError(saveError.message || 'Unable to save patient information.');
      }
    };
    const openOwnerEdit = () => {
      const phoneMatch = (record.phone || '').match(/^(\+\d{1,3})\s*(.*)$/);
      setOwnerForm({
        name: record.owner || '',
        countryCode: phoneMatch?.[1] || '+63',
        mobile: phoneMatch?.[2] || '',
        alternatePhone: record.alternatePhone || '',
        email: record.email || '',
        address: record.address || '',
      });
      setOwnerEditOpen(true);
    };
    const saveOwnerEdit = event => {
      event.preventDefault();
      if (!ownerForm.name.trim() || !ownerForm.mobile.trim()) return;
      const updatedRecord = {
        ...record,
        owner: ownerForm.name.trim(),
        phone: `${ownerForm.countryCode} ${ownerForm.mobile.trim()}`.trim(),
        alternatePhone: ownerForm.alternatePhone.trim(),
        email: ownerForm.email.trim(),
        address: ownerForm.address.trim(),
      };
      onSave(updatedRecord);
      setOwnerEditOpen(false);
      notifySuccess('Owner information updated', `${updatedRecord.owner}'s contact details were updated.`);
    };

    return (
      <main className="records-detail">
        <div className="detail-hero">
          <ClinicAttachmentImage className="detail-avatar" src={record.photo_url} attachmentId={record.photo_attachment_id} user={currentUser} fallback={<img className="detail-avatar" src="/healthy-pets.png" alt={`${record.name} profile`} />} alt={`${record.name} profile`} />
          <div>
            <div className="detail-title">
              <h1>{record.name}</h1>
              <StatusIndicator status={record.status} className="records-status-system" />
            </div>
            <div className="detail-meta">{record.id} &nbsp;·&nbsp; {record.species} &nbsp;·&nbsp; {record.breed}</div>
            <div className="detail-meta-row">
              <span>{Icons.calendar} {record.age}{record.birthDate ? ` (born ${formatDateText(record.birthDate)})` : ''}</span>
              <span>{Icons.clipboard} {record.weight}</span>
              <span>{Icons.user} {record.owner} &nbsp;·&nbsp; {record.phone || 'Contact not recorded'}</span>
            </div>
          </div>
          <div className="detail-actions">
            <button type="button" className="detail-action" onClick={contactOwner}>{Icons.mail} Contact owner</button>
            <button type="button" className="detail-action" onClick={openPatientEdit}>{Icons.edit} Edit</button>
            <button type="button" className="detail-action" onClick={openImportImage}>{Icons.download} Add supporting document</button>
            <button type="button" className="detail-action primary" onClick={openShareOwner}>{Icons.send} Share with owner</button>
            <button type="button" className="detail-action" onClick={openExportReport}>{Icons.file} Export report</button>
            <button type="button" className={`detail-action${record.status === 'Archived' ? ' primary' : ' archive'}`} disabled={archiveSaving} onClick={togglePatientArchive}>
              {record.status === 'Archived' ? <>{Icons.refresh} {archiveSaving ? 'Restoring…' : 'Restore patient'}</> : <>{Icons.archive} {archiveSaving ? 'Archiving…' : 'Archive patient'}</>}
            </button>
          </div>
        </div>

        {archiveError && <div className="patient-archive-error" role="alert">{archiveError}</div>}
        {['urgent', 'warning'].map(priority => {
          const group = patientAlerts.filter(alert => alert.priority === priority);
          return group.length > 0 && (
            <section key={priority} className={`detail-alert-banner${priority === 'urgent' ? ' is-urgent' : ''}`} aria-label={priority === 'urgent' ? 'Urgent medical alerts' : 'Medical alerts'}>
              <div className="detail-alert-label">{priority === 'urgent' ? 'Urgent medical alerts' : 'Medical alerts'}</div>
              <ul>{group.map((alert, index) => (
                <li key={index}>
                  <strong>{medicalAlertCategories[alert.category] || 'Allergy'} · {alert.trigger}</strong>
                  {alert.source !== 'unspecified' && <> · {medicalAlertSources[alert.source]}</>}
                  {alert.details && <div>{alert.details}</div>}
                </li>
              ))}</ul>
            </section>
          );
        })}

        <section className="detail-summary overview-stats-band" aria-label="Patient status overview">
          {[
            {
              label: 'Last visit',
              value: formatDateText(lastVisitDate, undefined, 'No visits recorded'),
              note: lastVisitReason === 'Clinic appointment' ? '' : lastVisitReason,
            },
            {
              label: 'Next appointment',
              value: nextAppointmentText || 'No appointment scheduled',
              note: nextAppointmentText && (storedSummary ? storedSummary.next_appointment_reason : record.appointmentType),
            },
            {
              label: 'Latest weight',
              value: weightText || 'No weight recorded',
              note: [weightMeasuredDate && `Measured ${weightMeasuredDate}`, weightTarget && `Target ${weightTarget}`].filter(Boolean).join(' · '),
            },
            {
              label: 'Last vaccination',
              value: !storedSummary && vaccinationsLoading ? 'Loading…' : !storedSummary && vaccinationsError ? 'Vaccinations unavailable'
                : formatDateText(lastVaccineDate, undefined, 'No vaccinations recorded'),
              note: lastVaccineDate && (storedSummary || (!vaccinationsLoading && !vaccinationsError))
                ? [lastVaccineName, nextDose && `Next dose due ${formatDateText(nextDose)}`].filter(Boolean).join(' · ')
                : '',
            },
          ].map(metric => (
            <article className="overview-stats-cell" key={metric.label}>
              <div className="overview-stats-label">{metric.label}</div>
              <strong className="overview-stats-value is-text">{metric.value}</strong>
              {metric.note && <small className="overview-stats-note">{metric.note}</small>}
            </article>
          ))}
        </section>

        <nav className="detail-tabs" aria-label="Patient record sections">
          {tabs.map(tab => <button key={tab} type="button" aria-current={activeTab === tab ? 'page' : undefined} className={`detail-tab${activeTab === tab ? ' active' : ''}`} onClick={() => setActiveTab(tab)}>{tab === 'Diagnosis' ? 'Diagnoses' : tab}</button>)}
        </nav>

        {activeTab === 'Diagnosis' ? (
          <PatientDiagnosisPanel patient={record} renderPlan={(planId, onClose) => <TreatmentPlansTab user={currentUser} patientName={record.name} standalonePlanRequest={{ planId }} onStandalonePlanClose={onClose} />} renderLabs={() => <LabResultsTab patientName={record.name} patientRecord={record} user={currentUser} />} renderTreatmentRequest={({ initialPlan, portalTarget, onClose, onSaved }) => <TreatmentPlansTab user={currentUser} patientName={record.name} createOnly initialPlan={initialPlan} portalTarget={portalTarget} onCreateClose={onClose} onCreated={onSaved} />} patientId={record.databasePetId} patientName={record.name} user={currentUser} renderLabRequest={(onClose, diagnosisId) => <LabResultsTab diagnosisId={diagnosisId} patientName={record.name} patientRecord={record} user={currentUser} requestOnly onRequestClose={onClose} />} />
        ) : activeTab === 'Medications' ? (
          <div className="detail-integrated-tab"><PatientMedicationsPanel patientId={record.databasePetId} patientName={record.name} user={currentUser} /></div>
        ) : activeTab === 'Treatment Records' ? (
          <div className="detail-integrated-tab"><PatientTreatmentRecordsPanel patientId={record.databasePetId} patientName={record.name} user={currentUser} /></div>
        ) : activeTab === 'Lab Results' ? (
          <div className="detail-integrated-tab"><LabResultsTab patientName={record.name} patientRecord={record} user={currentUser} /></div>
        ) : activeTab === 'Billing History' ? (
          <section className="detail-panel">
            <div className="detail-panel-heading">Billing History</div>
            <p className="detail-summary-note">Invoices and recorded payments for {record.name}.</p>
            {billingHistoryLoading ? <div className="detail-summary-note">Loading billing history…</div>
              : billingHistoryError ? <div className="detail-summary-note" role="alert">{billingHistoryError}</div>
                : billingHistory.length ? (
                  <div className="vaccine-records-wrap">
                    <table className="vaccine-records-table patient-history-table billing-history-table">
                      <thead><tr><th>Date</th><th>Invoice</th><th>Items</th><th>Total</th><th>Paid</th><th>Status</th><th aria-label="Open invoice" /></tr></thead>
                      <tbody>{billingHistory.map(invoice => {
                        const currency = invoice.currency || 'PHP';
                        const money = value => new Intl.NumberFormat('en-PH', { style: 'currency', currency }).format(Number(value) || 0);
                        const items = Array.isArray(invoice.items) ? invoice.items : [];
                        return <tr key={invoice.id} onClick={event => {
                          event.currentTarget.querySelector('button')?.focus();
                          setSelectedBillingInvoiceId(invoice.id);
                        }}>
                          <td>{formatDateText(invoice.issued_at, undefined, invoice.issued_at)}</td>
                          <td><button type="button" className="patient-document-link" aria-haspopup="dialog" aria-label={`View invoice ${invoiceNumber(invoice)}`}>{invoiceNumber(invoice)}</button></td>
                          <td>{items.length ? items.map(item => item.description).filter(Boolean).join(', ') : 'Invoice items'}</td>
                          <td>{money(invoice.total)}</td>
                          <td>{money(invoice.amount_paid)}</td>
                          <td><StatusIndicator status={invoice.status || 'Issued'} /></td>
                          <td aria-hidden="true"><span className="vaccine-row-arrow">›</span></td>
                        </tr>;
                      })}</tbody>
                    </table>
                  </div>
                ) : <div className="detail-summary-note">No billing records are available for this patient.</div>}
            {selectedBillingInvoice && <PatientBillingHistoryDrawer
              key={selectedBillingInvoice.id}
              invoice={selectedBillingInvoice}
              patient={record}
              user={currentUser}
              onClose={() => setSelectedBillingInvoiceId(null)}
            />}
          </section>
        ) : activeTab === 'Overview' ? (
          <div className="detail-columns detail-overview-columns">
            <div className="detail-column">
              <section className="detail-panel">
                <div className="detail-panel-heading">Patient Information</div>
                <div className="detail-information">
                  <div><div className="detail-field-label">Pet name</div><div className="detail-field-value">{record.name}</div></div>
                  <div><div className="detail-field-label">Species</div><div className="detail-field-value">{record.species}</div></div>
                  <div><div className="detail-field-label">Gender</div><div className="detail-field-value">{record.gender || 'Not recorded'}</div></div>
                  <div><div className="detail-field-label">Breed</div><div className="detail-field-value">{record.breed}</div></div>
                  <div><div className="detail-field-label">Date of birth</div><div className="detail-field-value">{toDateInput(record.birthDate) || 'Not recorded'}</div></div>
                  <div><div className="detail-field-label">Weight</div><div className="detail-field-value">{record.weight || 'Not recorded'}</div></div>
                  <div><div className="detail-field-label">Color</div><div className="detail-field-value">{record.colorName || 'Not recorded'}</div></div>
                  <div><div className="detail-field-label">Known allergies</div><div className="detail-field-value">{record.medicalAlerts?.length ? record.medicalAlerts.join(', ') : record.allergies && record.allergies !== 'Not recorded' ? record.allergies : record.alert || 'None reported'}</div></div>
                  <div><div className="detail-field-label">Age</div><div className="detail-field-value">{record.age || 'Not recorded'}</div></div>
                  <div><div className="detail-field-label">Microchip ID</div><div className="detail-field-value">{record.microchip || 'Not recorded'}</div></div>
                  <div><div className="detail-field-label">Patient ID</div><div className="detail-field-value">{record.id}</div></div>
                </div>
              </section>
              <section className="detail-panel">
                <div className="detail-panel-heading">Owner Information<button type="button" className="detail-edit" onClick={openOwnerEdit}>{Icons.edit} Edit</button></div>
                <div className="detail-owner">
                  <span className="detail-owner-avatar">{Icons.user}</span>
                  <div className="detail-owner-info"><strong>{record.owner}</strong><span>{record.phone || 'Phone not recorded'}</span><span>{record.email || 'Email not recorded'}</span></div>
                  <div className="detail-owner-info"><span>{record.address || 'Address not recorded'}</span><button type="button" className="detail-edit" onClick={() => setOwnerProfileOpen(true)}>View owner profile {Icons.arrowRight}</button></div>
                </div>
              </section>
            </div>

            <div className="detail-column">
              <section className="detail-panel">
                <div className="detail-panel-heading">Upcoming Appointments<button type="button" className="detail-edit" onClick={() => detailAction('View appointments')}>View all</button></div>
                {record.nextAppointment !== 'None scheduled' ? (() => {
                  const upcomingDate = record.nextAppointmentTime ? new Date(record.nextAppointmentTime) : null;
                  const dayName = upcomingDate && !Number.isNaN(upcomingDate.getTime()) ? upcomingDate.toLocaleDateString(undefined, { weekday: 'short' }) : '';
                  const timeText = upcomingDate && !Number.isNaN(upcomingDate.getTime()) ? upcomingDate.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : 'Time not recorded';
                  return <div className="detail-appointment"><div className="detail-appointment-date">{record.nextAppointment}<br />{dayName}</div><div><div className="detail-appointment-name">{record.appointmentType || 'Appointment'}</div><div className="detail-appointment-meta">{timeText}</div><div className="detail-appointment-meta">{record.nextAppointmentPractitioner || record.veterinarian || 'Clinic team'}</div></div><StatusIndicator status={record.nextAppointmentStatus || 'Scheduled'} /></div>;
                })() : <div className="detail-summary-note">No upcoming appointments scheduled.</div>}
              </section>
              <section className="detail-panel">
                <div className="detail-panel-heading">Recent Visits<button type="button" className="detail-edit" onClick={() => setActiveTab('Visits & Check-ups')}>View all</button></div>
                <div className="detail-visits">{recentVisits.map(visit => (
                  <button key={`${visit.date}-${visit.title}`} type="button" className={`detail-visit-button${selectedVisit?.date === visit.date && selectedVisit?.title === visit.title ? ' selected' : ''}`} aria-expanded={selectedVisit?.date === visit.date && selectedVisit?.title === visit.title} onClick={() => openVisit(visit)}>
                    <span>{formatDateText(visit.date, undefined, visit.date)}</span>
                    <span><strong>{visit.title}</strong><small>{visit.doctor}</small></span>
                    <span className="visit-type-pill">{visit.visitType || (/vaccin|rabies/i.test(visit.title) ? 'Vaccination' : /follow/i.test(visit.title) ? 'Follow-up' : 'Check-up')}</span>
                    <StatusIndicator status={visit.status || 'Completed'} className="visit-list-status" />
                    <span className="detail-visit-chevron" aria-hidden="true">›</span>
                  </button>
                ))}</div>
              </section>
              <PatientIntakeSummary patientId={record.databasePetId} user={currentUser} onDiagnosis={()=>setActiveTab('Diagnosis')}/>
            </div>
          </div>
        ) : (
          <section className="detail-panel">
            <div className={`detail-panel-heading${activeTab === 'Vaccinations' ? ' patient-vaccination-heading' : ''}`}>
              <span>{activeTab}</span>
            </div>
            {activeTab === 'Visits & Check-ups' && <div className="patient-visit-filter-bar">
              <label className="medication-search patient-visit-search">
                {Icons.search}
                <input type="search" aria-label="Search visits, services, or veterinarians" placeholder="Search visit, service, or veterinarian..." value={visitSearch} onChange={event => setVisitSearch(event.target.value)} />
              </label>
              <select aria-label="Filter visits by type" value={visitTypeFilter} onChange={event => setVisitTypeFilter(event.target.value)}>
                <option value="all">All Types</option>
                {visitTypeOptions.map(type => <option key={type} value={type.toLowerCase()}>{type}</option>)}
              </select>
              <select aria-label="Filter visits by status" value={visitStatusFilter} onChange={event => setVisitStatusFilter(event.target.value)}>
                <option value="all">All Statuses</option>
                {visitStatusOptions.map(status => <option key={status} value={status}>{status.replace(/-/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase())}</option>)}
              </select>
              <div className="patient-visit-date-filter" ref={visitDateFilterRef}>
                <button type="button" className="patient-visit-date-trigger" aria-label="Choose visit date range" aria-expanded={visitDateRangeOpen} onClick={() => setVisitDateRangeOpen(open => !open)}>
                  {Icons.calendar}
                  <span>{visitDateFrom || visitDateTo ? `${visitDateFrom || 'Any date'} – ${visitDateTo || 'Any date'}` : 'Select date range'}</span>
                </button>
                {visitDateRangeOpen && <div className="patient-visit-date-popover system-date-range-popover" role="group" aria-label="Visit date range" ref={visitDatePopoverRef}>
                  <DateRangePopoverFields
                    dateFrom={visitDateFrom}
                    dateTo={visitDateTo}
                    onDateFromChange={setVisitDateFrom}
                    onDateToChange={setVisitDateTo}
                    sortOrder={visitSortOrder}
                    onSortOrderChange={setVisitSortOrder}
                    onClear={() => { setVisitDateFrom(''); setVisitDateTo(''); }}
                    onDone={() => setVisitDateRangeOpen(false)}
                  />
                </div>}
              </div>
            </div>}
            {activeTab === 'Vaccinations' && <>
              <div className="lab-status-row patient-vaccination-status-row patient-record-status-row">
                <div className="lab-status-filters" role="tablist" aria-label="Vaccination status">
                  {['All', 'Overdue', 'Due soon', 'Completed'].map(label => (
                    <button key={label} type="button" role="tab" className={vaccinationFilter === label ? 'active' : ''} aria-selected={vaccinationFilter === label} onClick={() => setVaccinationFilter(label)}>
                      {label}<span>{vaccinationStatusCounts[label]}</span>
                    </button>
                  ))}
                </div>
                <button type="button" className="detail-edit patient-primary-add" disabled={!record.databasePetId} onClick={() => { setAddVaccinationError(''); setAddVaccinationOpen(true); }}>{Icons.plus} Add Vaccination</button>
              </div>
              <div className="patient-vaccination-search-row">
                <label className="medication-search patient-vaccination-search">
                  {Icons.search}
                  <input type="search" aria-label="Search vaccinations" placeholder="Search vaccine, product or batch..." value={vaccinationSearch} onChange={event => setVaccinationSearch(event.target.value)} />
                </label>
              </div>
            </>}
            {activeTab === 'Files & Documents' && detailRows.length > 0 && patientDocumentsError && <p className="detail-summary-note" role="alert">{patientDocumentsError}</p>}
            {activeTab === 'Admission History' && <p className="detail-summary-note">Hospital stays for this pet, including the reason for admission, admission and discharge dates, attending veterinarian, progress, and outcome.</p>}
            {activeTab === 'Files & Documents' && !detailRows.length && patientDocumentsLoading ? <div className="detail-summary-note">Loading documents from the clinic database…</div>
              : activeTab === 'Files & Documents' && !detailRows.length && patientDocumentsError ? <div className="detail-summary-note" role="alert">{patientDocumentsError}</div>
                : activeTab === 'Admission History' && admissionRecordsLoading ? <div className="detail-summary-note">Loading admission history from the clinic database…</div>
                : activeTab === 'Admission History' && admissionRecordsError ? <div className="detail-summary-note" role="alert">{admissionRecordsError}</div>
                : activeTab === 'Visits & Check-ups' && (visitsLoading || admissionRecordsLoading) ? <div className="detail-summary-note">Loading visit, check-up, and admission records from the clinic database…</div>
                : activeTab === 'Visits & Check-ups' && (visitsError || admissionRecordsError) ? <div className="detail-summary-note" role="alert">{visitsError || admissionRecordsError}</div>
                : activeTab === 'Service Completion' && !detailRows.length && (visitsLoading || billingHistoryLoading) ? <div className="detail-summary-note">Loading visit and billing records from the clinic database…</div>
              : activeTab === 'Service Completion' && !detailRows.length && (visitsError || billingHistoryError) ? <div className="detail-summary-note" role="alert">{visitsError || billingHistoryError}</div>
                : activeTab === 'Vaccinations' && vaccinationsLoading ? <div className="detail-summary-note">Loading vaccination records from the clinic database…</div>
                  : activeTab === 'Vaccinations' && vaccinationsError ? <div className="detail-summary-note" role="alert">{vaccinationsError}</div>
                    : (activeTab === 'Vaccinations' ? vaccinationRows.some(item => !item.archived) : detailRows.length > 0) ? (
              activeTab === 'Service Completion' ? (
                <div className="vaccine-records-wrap">
                  <table className="vaccine-records-table patient-history-table billing-history-table">
                    <thead><tr><th>Completed</th><th>Service</th><th>Type</th><th>Veterinarian</th><th>Status</th><th aria-label="Open service details" /></tr></thead>
                    <tbody>{detailRows.map(entry => <tr key={entry.id || `${entry.date}-${entry.title}`} onClick={() => openVisit(entry, true)}>
                      <td>{formatDateText(entry.date, undefined, 'Not recorded')}</td>
                      <td><button type="button" className="patient-document-link" aria-haspopup="dialog" aria-label={`View service details for ${entry.title || entry.reason || 'Clinic service'}`}>{entry.title || entry.reason || 'Clinic service'}</button></td>
                      <td>{entry.visitType || 'Service'}</td>
                      <td>{entry.doctor || 'Not recorded'}</td>
                      <td><StatusIndicator status="Completed" className="visit-list-status" /></td>
                      <td aria-hidden="true"><span className="vaccine-row-arrow">›</span></td>
                    </tr>)}</tbody>
                  </table>
                </div>
              ) : activeTab === 'Visits & Check-ups' ? (
                <div className="vaccine-records-wrap">
                  <table className="vaccine-records-table patient-history-table">
                    <thead><tr><th>Date</th><th>Visit / Reason</th><th>Type</th><th>Veterinarian</th><th>Status</th></tr></thead>
                    <tbody>{filteredVisitRows.length ? filteredVisitRows.map(entry => <tr
                      key={entry.id || `${entry.date}-${entry.title}`}
                      tabIndex={0}
                      aria-label={`View ${entry.title} visit details`}
                      aria-haspopup="dialog"
                      aria-expanded={selectedVisit?.date === entry.date && selectedVisit?.title === entry.title}
                      onClick={() => openVisit(entry)}
                      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openVisit(entry); } }}
                    >
                      <td>{formatDateText(entry.date, undefined, entry.date)}</td>
                      <td><strong>{entry.title}</strong></td>
                      <td>{entry.visitType || (/vaccin|rabies/i.test(entry.title) ? 'Vaccination' : /follow/i.test(entry.title) ? 'Follow-up' : 'Check-up')}</td>
                      <td>{entry.doctor || 'Not recorded'}</td>
                      <td><StatusIndicator status={entry.status || 'Completed'} className="visit-list-status" /></td>
                    </tr>) : <tr><td className="records-empty" colSpan="5">No visits match the selected filters.</td></tr>}</tbody>
                  </table>
                </div>
              ) : activeTab === 'Vaccinations' ? (
                vaccinationsLoading ? <div className="detail-summary-note">Loading vaccination records from the clinic database…</div>
                  : vaccinationsError ? <div className="detail-summary-note" role="alert">{vaccinationsError}</div>
                  : vaccinationRows.some(item => !item.archived) ? (
                  <>
                    {overdueVaccinationRows.length > 0 && <div className="vaccine-overdue-notice" role="status" aria-live="polite">
                      <span><strong>{overdueVaccinationRows.length} {overdueVaccinationRows.length === 1 ? 'vaccine is' : 'vaccines are'} overdue:</strong> {overdueVaccinationRows.map(item => item.title).join(' and ')}. Let {record.owner.split(' ')[0]} know so {record.owner.split(' ')[0] === 'you' ? 'you can' : 'they can'} book a visit.</span>
                      <button type="button" className="vaccine-overdue-action" onClick={contactOwner}>Contact owner</button>
                    </div>}
                    <div className="vaccine-records-wrap">
                    <table className="vaccine-records-table">
                      <thead><tr><th>Date given</th><th>Vaccine</th><th>Dose</th><th>Next due</th><th>Due status</th><th>Verification</th><th>Sharing</th><th aria-hidden="true"></th></tr></thead>
                      <tbody>
                        {filteredVaccinationRows.map(item => (
                          <tr
                            key={item.id}
                            className={selectedVaccinationId === item.id ? 'selected' : ''}
                            tabIndex={item.isScheduledAppointment ? undefined : 0}
                            aria-label={item.isScheduledAppointment ? `${item.title} vaccination appointment` : `View ${item.title} vaccination details`}
                            aria-haspopup={item.isScheduledAppointment ? undefined : 'dialog'}
                            onClick={() => { if (!item.isScheduledAppointment) setSelectedVaccinationId(item.id); }}
                            onKeyDown={event => {
                              if (item.isScheduledAppointment) return;
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                setSelectedVaccinationId(item.id);
                              }
                            }}
                          >
                            <td>{item.isScheduledAppointment || item.status === 'scheduled' ? `Scheduled · ${formatVaccinationTableDate(item.isScheduledAppointment ? item.nextDue : item.date || item.date_given)}` : formatVaccinationTableDate(item.date)}</td>
                            <td><strong className="vaccine-name">{item.title}</strong><span className="vaccine-secondary">{item.isScheduledAppointment || item.status === 'scheduled' ? [item.manufacturer, item.lotNumber, item.expiryDate ? `Expires ${formatDateText(item.expiryDate)}` : '', 'Not administered'].filter(Boolean).join(' · ') : [item.manufacturer, item.lotNumber].filter(value => value && value !== 'Not recorded').join(' · ') || 'Manufacturer / lot not recorded'}</span></td>
                            <td>{item.dose || '—'}</td>
                            <td>{formatVaccinationTableDate(item.nextDue)}</td>
                            <td><span className={`vaccine-due-state ${item.isSuperseded ? 'superseded' : item.isOverdue ? 'overdue' : item.isScheduledAppointment || item.status === 'scheduled' ? 'unknown' : item.isUpToDate ? 'up-to-date' : 'unknown'}`}><span className="vaccine-status-dot" />{item.isSuperseded ? 'Superseded' : item.isOverdue ? 'Due' : item.isScheduledAppointment || item.status === 'scheduled' ? 'Scheduled' : item.isUpToDate ? 'Up to date' : 'Not recorded'}</span></td>
                            <td>{item.isScheduledAppointment || item.status === 'scheduled' ? 'Not administered' : <span className={`vaccine-verification-state ${item.clinicVerified ? 'verified' : 'pending'}`}><span className="vaccine-status-dot" />{item.clinicVerified ? 'Clinic verified' : 'Pending verification'}</span>}</td>
                            <td>{item.isScheduledAppointment ? '—' : <span className={`vaccine-share-state${item.shared ? ' shared' : ''}`}>{item.shared ? '✓ Shared' : 'Not shared'}</span>}</td>
                            <td aria-hidden="true">{item.isScheduledAppointment ? null : <span className="vaccine-row-arrow">›</span>}</td>
                          </tr>
                        ))}
                        {filteredVaccinationRows.length === 0 && <tr><td colSpan={7}>No vaccinations match this filter.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  </>
                ) : <div className="detail-summary-note">No vaccination records are available for this patient.</div>
              ) : activeTab === 'Admission History' ? (
                <div className="vaccine-records-wrap">
                  <table className="vaccine-records-table patient-history-table patient-history-static-table">
                    <thead><tr><th>Admitted</th><th>Admission</th><th>Discharged</th><th>Veterinarian</th><th>Outcome / Progress</th><th>Status</th></tr></thead>
                    <tbody>{detailRows.map((admission, index) => {
                    const admitted = admission.admitted_at || admission.admissionDate || admission.admitted || admission.date || 'Date not recorded';
                    const discharged = admission.discharged_at || admission.dischargeDate || admission.discharge || 'Not discharged';
                    const veterinarian = admission.veterinarian || admission.doctor || admission.attendingVeterinarian || 'Not recorded';
                    const progress = admission.progress || admission.hospitalizationProgress || admission.notes;
                    const outcome = admission.outcome || admission.dischargeOutcome || admission.status || 'Not recorded';
                    return <tr key={admission.id || `${admitted}-${admission.title || admission.reason || index}`}>
                      <td>{formatDateText(admitted, undefined, admitted)}</td>
                      <td><strong>{admission.reason || admission.diagnosis || admission.title || 'Clinic admission'}</strong>{admission.dischargeSummary && <span className="vaccine-secondary">{admission.dischargeSummary}</span>}</td>
                      <td>{formatDateText(discharged, undefined, discharged)}</td>
                      <td>{veterinarian}</td>
                      <td>{outcome}{progress && <span className="vaccine-secondary">{progress}</span>}</td>
                      <td><StatusIndicator status={admission.status || (admission.discharged_at || admission.dischargeDate || admission.discharge ? 'Discharged' : 'Admitted')} /></td>
                    </tr>;
                  })}</tbody>
                  </table>
                </div>
              ) : (
                <div className="vaccine-records-wrap">
                  <table className="vaccine-records-table patient-history-table patient-history-static-table patient-document-table">
                    <thead><tr><th>Document</th><th>Type</th><th>Added</th><th>Added by</th><th aria-label="View document"></th></tr></thead>
                    <tbody>{detailRows.map(entry => <tr key={entry.id || `${entry.date}-${entry.title}`} onClick={() => openPatientDocument(entry)}>
                      <td><button type="button" className="patient-document-link" aria-haspopup="dialog">{entry.title || entry.fileName || 'Patient document'}</button></td>
                      <td>{entry.fileType || 'Not recorded'}</td>
                      <td>{formatDateText(entry.date, undefined, 'Not recorded')}</td>
                      <td>{entry.doctor || 'Not recorded'}</td>
                      <td><span className="patient-document-open" aria-hidden="true"><span className="vaccine-row-arrow">›</span></span></td>
                    </tr>)}</tbody>
                  </table>
                </div>
              )
            ) : <div className="detail-summary-note">{activeTab === 'Visits & Check-ups' ? 'No visit or check-up records are available for this patient.' : activeTab === 'Service Completion' ? 'No completed services are recorded for this patient.' : activeTab === 'Admission History' ? 'No inpatient admissions are recorded for this patient.' : activeTab === 'Files & Documents' ? 'No supporting documents have been added to this patient record.' : `No ${activeTab.toLowerCase()} records are available for this patient.`}</div>}
          </section>
        )}
        {documentViewer && (
          <>
            <div className="record-side-panel-backdrop" onClick={closeDocumentViewer} />
            <aside className="visit-detail-panel" role="dialog" aria-modal="false" aria-label={`${documentViewer.title} details`}>
              <header className="visit-detail-header">
                <div><div className="visit-detail-title-row"><h2>{documentViewer.title}</h2></div>{documentViewer.fileName && documentViewer.fileName !== documentViewer.title && <div className="visit-detail-meta">{documentViewer.fileName}</div>}</div>
                <button type="button" className="visit-detail-close" onClick={closeDocumentViewer}>Close</button>
              </header>
              <div className="visit-detail-body">
                <section className="visit-detail-section">
                  <h3>Document Details</h3>
                  <dl className="document-file-details">
                    {documentViewer.fileType && <div><dt>Type</dt><dd>{documentViewer.fileType}</dd></div>}
                    {documentViewer.date && <div><dt>Added</dt><dd>{formatDateText(documentViewer.date, undefined, 'Not recorded')}</dd></div>}
                    {documentViewer.doctor && <div><dt>Added by</dt><dd>{documentViewer.doctor}</dd></div>}
                    {documentViewer.linkedTo && <div><dt>Linked record</dt><dd>{documentViewer.linkedTo}</dd></div>}
                  </dl>
                </section>
                <section className="visit-detail-section">
                  <h3>Preview</h3>
                  <div className="document-viewer-content">
                    {documentViewerLoading ? <p>Loading document…</p>
                      : documentViewerError ? <p role="alert">{documentViewerError}</p>
                        : documentViewer.contentType?.startsWith('image/') ? <img src={documentViewer.url} alt={documentViewer.title} />
                          : documentViewer.contentType?.startsWith('application/pdf') ? <iframe src={documentViewer.url} title={documentViewer.title} />
                            : <p>Preview is unavailable for this file type.</p>}
                  </div>
                  {documentViewer.url && <a className="patient-document-link" href={documentViewer.url} download={documentViewer.fileName || documentViewer.title}>Download file</a>}
                </section>
              </div>
            </aside>
          </>
        )}
        {selectedVisit && selectedVisitDetails && (
          <div className="record-side-panel-backdrop" onClick={() => setSelectedVisit(null)} />
        )}
        {selectedVisit && selectedVisitDetails && (
          <aside id="visit-detail-panel" className={`visit-detail-panel${useServiceDrawerLayout ? ' visit-checkup-panel' : ''}`} data-visit-status={String(selectedVisit.status || '').toLowerCase()} role="dialog" aria-modal="false" aria-label={selectedVisit.fromServiceCompletion ? 'Service details' : `${record.name} visit details`}>
            <header className="visit-detail-header">
              <div>
                <div className="visit-detail-title-row"><h2>{selectedVisit.title}</h2><StatusIndicator status={selectedVisitDisplayStatus} className="visit-detail-status" /></div>
                <div className="visit-detail-meta">{[formatDateText(selectedVisit.date, undefined, 'Date not recorded'), selectedVisit.doctor].filter(Boolean).join(' · ')}</div>
              </div>
              <button type="button" className="visit-detail-close" aria-label={selectedVisit.fromServiceCompletion ? 'Close service details' : 'Close visit details'} onClick={() => setSelectedVisit(null)}>Close</button>
            </header>
            <div className="visit-detail-body">
              <section className="visit-detail-section visit-information-section">
                <h3>{selectedVisit.fromServiceCompletion ? 'Service Details' : 'Visit Details'}</h3>
                <div className="visit-detail-rows">
                  <div><span>Attending veterinarian</span><strong>{selectedVisit.doctor || 'Not recorded'}</strong></div>
                  <div><span>{selectedVisit.fromServiceCompletion ? 'Service type' : 'Appointment type'}</span><strong>{selectedVisit.visitType || 'Not recorded'}</strong></div>
                  <div><span>{selectedVisit.fromServiceCompletion ? 'Completed on' : 'Visit date'}</span><strong>{formatDateText(selectedVisit.date, 'en-US', 'Not recorded')}</strong></div>
                  <div><span>{selectedVisit.fromServiceCompletion ? 'Service status' : 'Visit status'}</span>{useServiceDrawerLayout
                    ? <span className="visit-status-cell"><strong className="visit-panel-status">{selectedVisitStatusLabel}</strong></span>
                    : <strong className="visit-panel-status">{selectedVisitStatusLabel}</strong>}</div>
                </div>
              </section>
              <section className="visit-detail-section visit-pricing-section">
                <h3>Service &amp; Pricing</h3>
                <dl className="visit-service-pricing">
                  <div><dt>Service</dt><dd>{selectedVisit.serviceName || selectedVisit.title || 'Not recorded'}</dd></div>
                  <div><dt>Clinic price</dt><dd>{selectedVisitAmount == null ? <em>Not recorded</em> : new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(selectedVisitAmount)}</dd></div>
                </dl>
              </section>
              <details className="visit-detail-section visit-detail-disclosure" open>
                <summary><span><strong>Related Records</strong><small>{visitLinksLoading ? 'Loading records linked to this visit…'
                  : visitLinkCounts ? 'Counts show records linked to this visit. Select a category to open its patient tab.'
                    : 'Visit-specific counts are unavailable.'}</small></span></summary>
                <div className="visit-related-records">
                  {[
                    ['Vaccinations', 'vaccinations'],
                    ['Treatment Records', 'treatments'],
                    ['Medications', 'medications'],
                    ['Lab Results', 'labs'],
                    ['Admission History', 'admissions'],
                    ['Files & Documents', 'files'],
                  ].map(([tab, key]) => {
                    const count = visitLinkCounts?.[key];
                    return (
                      <button key={tab} type="button" onClick={() => { setSelectedVisit(null); setActiveTab(tab); }}>
                        <span>{tab}</span><span aria-label={count == null ? 'Count unavailable' : `${count} linked to visit`}>{count ?? '—'}</span>
                      </button>
                    );
                  })}
                </div>
              </details>
              <details className="visit-detail-section visit-detail-disclosure visit-attachments-section">
                <summary><span><strong>Attachments</strong><small>{visitAttachmentStatus}</small></span></summary>
                {selectedVisitAttachments.length ? selectedVisitAttachments.map(file => (
                  <div className="visit-attachment" key={`${file.date}-${file.title}`}>
                    {file.data ? <a href={file.data} download={file.fileName || file.title}>{file.title}</a>
                      : file.downloadEndpoint ? <button type="button" onClick={() => openPatientDocument(file)}>{file.title}</button>
                        : <span>{file.title}</span>}
                    {file.size ? <small>{file.size}</small> : null}
                  </div>
                )) : null}
                {selectedVisit.labResult && currentUser?.clinic_id && (
                  <>
                    <input ref={visitAttachmentInputRef} type="file" accept="application/pdf,image/jpeg,image/png" onChange={uploadVisitLabAttachment} hidden />
                    <button type="button" className="visit-add-file" onClick={() => visitAttachmentInputRef.current?.click()} disabled={visitAttachmentUploading}>
                      {visitAttachmentUploading ? 'Uploading…' : '＋ Add file'}
                    </button>
                    {visitAttachmentError && <p className="detail-summary-note" role="alert">{visitAttachmentError}</p>}
                  </>
                )}
              </details>
              {selectedVisit.fromServiceCompletion && selectedVisitInvoice ? (
                <section className="visit-owner-sharing">
                  <div className="visit-owner-sharing-copy">
                    <strong>Billing</strong>
                    <p>{invoiceNumber(selectedVisitInvoice)} · <StatusIndicator status={selectedVisitInvoice.status} /></p>
                  </div>
                  <button type="button" onClick={openSelectedVisitBilling}>View Invoice</button>
                </section>
              ) : (selectedVisitCanBeBilled || selectedVisitCompletionSucceeded) && currentUser?.clinic_id && (
                <section className="visit-detail-section visit-service-completion">
                  <h3>{selectedVisitCompletionSucceeded ? 'Service completed' : 'Complete service'}</h3>
                  <p className="visit-detail-empty">{selectedVisitCompletionSucceeded
                    ? 'The service has been completed and sent to Billing.'
                    : 'Confirm the service was performed. This will complete the visit and issue an invoice for Billing.'}</p>
                  <div className="completion-controls">
                    <div className="visit-detail-field">
                      <span>{selectedVisitCompletionSucceeded ? 'Billed service' : 'Service to bill'}</span>
                      <div className="visit-service-readonly">
                        {visitBillingCatalogLoading ? 'Loading clinic price…'
                          : selectedVisitBillingItem
                            ? `${selectedVisitBillingItem.name} · ${selectedVisitBillingItem.item_type.replace('_', ' ')} · ${new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(Number(selectedVisitBillingItem.unit_price) || 0)}`
                            : 'No unambiguous clinic price match is available.'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="detail-action primary"
                      disabled={!selectedVisitCompletionSucceeded && (!selectedVisitBillingItem || visitCompletionSaving || billingHistoryLoading || Boolean(billingHistoryError))}
                      onClick={selectedVisitCompletionSucceeded ? openSelectedVisitBilling : confirmVisitServiceComplete}
                    >
                      {selectedVisitCompletionSucceeded
                        ? 'View Billing Page'
                        : visitCompletionSaving ? 'Completing service…' : 'Confirm Service Completed'}
                    </button>
                  </div>
                  {visitBillingCatalogError && <p className="detail-summary-note" role="alert">{visitBillingCatalogError}</p>}
                  {billingHistoryError && <p className="detail-summary-note" role="alert">{billingHistoryError}</p>}
                  {visitCompletionError && <p className="detail-summary-note" role="alert">{visitCompletionError}</p>}
                </section>
              )}
              <div className="visit-owner-sharing">
                <div className="visit-owner-sharing-copy">
                  <strong>Share with Owner</strong>
                  <p>Choose which saved records to make available to {record.owner} in PetWatch.</p>
                </div>
                <button type="button" onClick={openShareOwner}>Manage Sharing</button>
              </div>
            </div>
          </aside>
        )}
        {selectedVaccination && <VaccinationRecordDrawer
          record={selectedVaccination}
          sourceLabel="Vaccinations"
          isShared={selectedVaccination.shared}
          isMock={selectedVaccination.isMock}
          onClose={() => setSelectedVaccinationId(null)}
          onVerify={() => setVerifyVaccinationId(selectedVaccination.id)}
          onShare={() => openShareOwner(`vaccine:${selectedVaccination.id}`)}
        />}
        {verificationVaccination && <VaccinationVerificationDialog
          record={verificationVaccination}
          user={currentUser}
          onClose={() => setVerifyVaccinationId(null)}
          onVerified={applyVerifiedVaccination}
          onStickerUploaded={uploaded => setVaccinationRecords(previous => previous.map(item => Number(item.id) === Number(uploaded.id) ? {
            ...item,
            stickerUrl: uploaded.sticker_url || '',
            stickerFilename: uploaded.sticker_filename || '',
            clinicVerified: false,
            verifiedBy: '',
            verifiedAt: '',
          } : item))}
        />}
        {addVaccinationOpen && <div className="patient-edit-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setAddVaccinationOpen(false); }}>
          <form className="patient-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="add-vaccination-title" onSubmit={submitPatientVaccination}>
            <header className="patient-edit-header">
              <div><h2 id="add-vaccination-title">Add vaccination</h2><p>Record a vaccination for {record.name}.</p></div>
              <button type="button" className="patient-edit-close" aria-label="Close" onClick={() => setAddVaccinationOpen(false)}>×</button>
            </header>
            <div className="patient-edit-body">
              <div className="patient-edit-grid">
                <label className="patient-edit-field wide">Vaccine / product <span className="patient-edit-required">*</span><input name="vaccine_name" required maxLength={160} /></label>
                <label className="patient-edit-field">Date given <span className="patient-edit-required">*</span><LabDateTimePicker name="date_given" mode="date" required /></label>
                <label className="patient-edit-field">Next due<LabDateTimePicker name="next_due" mode="date" /></label>
                <label className="patient-edit-field">Dose<input name="dose" maxLength={80} /></label>
                <label className="patient-edit-field">Manufacturer<input name="manufacturer" maxLength={120} /></label>
                <label className="patient-edit-field wide">Batch / lot number<input name="batch_number" maxLength={120} /></label>
                {addVaccinationError && <div className="patient-edit-error" role="alert">{addVaccinationError}</div>}
              </div>
            </div>
            <footer className="patient-edit-footer">
              <button type="button" onClick={() => setAddVaccinationOpen(false)} disabled={addVaccinationSaving}>Cancel</button>
              <button type="submit" disabled={addVaccinationSaving}>{addVaccinationSaving ? 'Saving…' : 'Save vaccination'}</button>
            </footer>
          </form>
        </div>}
        {shareOwnerOpen && (
          <div className="patient-edit-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setShareOwnerOpen(false); }}>
            <form className="patient-edit-dialog share-owner-dialog" role="dialog" aria-modal="true" aria-labelledby="share-owner-title" onSubmit={saveOwnerShareSelection}>
              <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '13px 14px 10px', borderBottom: '1px solid #e0e8e6' }}>
                <div>
                  <h2 id="share-owner-title" style={{ margin: 0, color: '#173d37', fontSize: 18, lineHeight: 1.25 }}>Share with {record.owner}</h2>
                  <p style={{ margin: '4px 0 0', color: '#526b64', fontSize: 12 }}>Choose exactly which of {record.name}'s records to share.</p>
                </div>
                <button type="button" aria-label="Close share with owner" onClick={() => setShareOwnerOpen(false)} style={{ display: 'grid', flex: '0 0 34px', width: 34, height: 34, placeItems: 'center', border: 0, borderRadius: 8, background: '#f0f5f3', color: '#173d37', cursor: 'pointer' }}>
                  <span style={{ display: 'grid', width: 16, height: 16, placeItems: 'center' }}>{Icons.close}</span>
                </button>
              </header>
              <div className="share-owner-body">
                <div className="share-owner-link-status" role="status">
                  <div>
                    <strong>Share records from the clinic database</strong>
                    <p>Saved visits, vaccinations, and prescriptions appear automatically. Select what to share, or add a doctor update. The selected items will appear in the PetWatch account linked to this owner email.</p>
                  </div>
                </div>
                <section className="share-owner-record-section">
                  <div className="share-owner-section-heading">
                    <h3>Records to share</h3>
                    <div className="share-owner-section-actions">
                      <button type="button" disabled={shareRecordsLoading || !databasePetId} onClick={() => setAddDoctorUpdateOpen(previous => !previous)}>
                        {addDoctorUpdateOpen ? 'Close update form' : '＋ Add doctor update'}
                      </button>
                      <button type="button" disabled={!selectableOwnerRecords.length} onClick={() => setSelectedOwnerRecordIds(allOwnerRecordsSelected ? [] : selectableOwnerRecords.map(item => item.id))}>
                        {allOwnerRecordsSelected ? 'Deselect all' : 'Select all'}
                      </button>
                    </div>
                  </div>
                  <p className="share-owner-instructions">Saved completed visits, vaccinations, and prescriptions load from the clinic database. Vaccinations must be clinic-verified before they can be shared. Select eligible items or add a doctor update with its own title and details.</p>
                  {addDoctorUpdateOpen && (
                    <div className="share-owner-add-update">
                      <form className="share-owner-add-update-form" onSubmit={addDoctorShareUpdate}>
                        <select aria-label="Update category" value={doctorShareUpdateForm.category} onChange={event => setDoctorShareUpdateForm(previous => ({ ...previous, category: event.target.value }))}>
                          {['Visit update', 'Lab result', 'Vaccination', 'Treatment plan', 'Medication instruction', 'Other update'].map(category => <option key={category}>{category}</option>)}
                        </select>
                        <input required aria-label="Update title" value={doctorShareUpdateForm.title} onChange={event => setDoctorShareUpdateForm(previous => ({ ...previous, title: event.target.value }))} placeholder="Record title (e.g. Follow-up summary)" />
                        <textarea required aria-label="Update details" value={doctorShareUpdateForm.detail} onChange={event => setDoctorShareUpdateForm(previous => ({ ...previous, detail: event.target.value }))} placeholder="Enter the specific information the owner should see." />
                        <div className="share-owner-add-update-actions">
                          <button type="button" onClick={() => setAddDoctorUpdateOpen(false)}>Cancel</button>
                          <button type="submit">Add to share list</button>
                        </div>
                      </form>
                    </div>
                  )}
                  <div className="share-owner-record-list">
                    {shareRecordsLoading && <p style={{ margin: 0, padding: '12px 10px', color: '#607873', fontSize: 13 }}>Loading saved clinic records…</p>}
                    {!shareRecordsLoading && shareRecordsError && <p role="alert" style={{ margin: 0, padding: '12px 10px', color: '#b42318', fontSize: 13 }}>{shareRecordsError}</p>}
                    {shareableOwnerRecords.map(item => (
                      <label key={item.id} className="share-owner-record">
                        <input type="checkbox" checked={selectedOwnerRecordIds.includes(item.id)} disabled={item.type === 'vaccine' && (!item.clinicVerified || item.shared)} onChange={event => setSelectedOwnerRecordIds(previous => event.target.checked ? [...previous, item.id] : previous.filter(id => id !== item.id))} />
                        <span className="share-owner-record-info"><strong>{item.title}</strong><small>{item.category} · {item.detail}{item.type === 'vaccine' ? (item.shared ? ' · Already shared' : item.clinicVerified ? ' · Clinic verified' : ' · Pending verification — cannot share yet') : ''}</small></span>
                        {item.type === 'vaccine' && <StatusIndicator status={item.clinicVerified ? 'Clinic Verified' : 'Pending Verification'} className="share-vaccination-status" />}
                        <time>{item.date ? formatDateText(item.date) : 'Date not recorded'}</time>
                      </label>
                    ))}
                    {!shareRecordsLoading && !shareRecordsError && !shareableOwnerRecords.length && <p style={{ margin: 0, padding: '12px 10px', color: '#607873', fontSize: 13 }}>No saved visits, vaccinations, or prescriptions are linked to this patient yet. Use Add doctor update to enter a shareable update.</p>}
                  </div>
                </section>
                <label className="share-owner-message">
                  Message to owner (optional)
                  <textarea maxLength={600} value={ownerShareMessage} onChange={event => setOwnerShareMessage(event.target.value)} placeholder="Write a message to accompany the selected records." />
                  <span style={{ justifySelf: 'end', color: '#607873', fontSize: 11, fontWeight: 400 }}>{ownerShareMessage.length}/600</span>
                </label>
                <label className="share-owner-notify">
                  <input type="checkbox" checked={ownerShareNotify} onChange={event => setOwnerShareNotify(event.target.checked)} />
                  <span><strong>Request a push notification</strong><small>Push notification delivery is not connected yet.</small></span>
                </label>
              </div>
              <footer className="share-owner-footer">
                <button type="button" onClick={() => setShareOwnerOpen(false)}>Cancel</button>
                <button type="submit" disabled={!selectedOwnerRecordIds.length || !databasePetId || shareRecordsLoading || shareSaving}>{shareSaving ? 'Sharing…' : `Share ${selectedOwnerRecordIds.length} selected`}</button>
              </footer>
            </form>
          </div>
        )}
        {exportReportOpen && (
          <div className="patient-edit-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setExportReportOpen(false); }}>
            <form className="patient-edit-dialog export-report-dialog" role="dialog" aria-modal="true" aria-labelledby="export-report-title" onSubmit={generatePatientReport}>
              <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, padding: '17px 18px 13px', borderBottom: '1px solid #e0e8e6' }}>
                <div>
                  <h2 id="export-report-title" style={{ margin: 0, color: '#173d37', fontSize: 21, lineHeight: 1.25 }}>Export report</h2>
                  <p style={{ margin: '5px 0 0', color: '#607873', fontSize: 14 }}>Create a printable record for {record.name}.</p>
                </div>
                <button type="button" aria-label="Close export report" onClick={() => setExportReportOpen(false)} style={{ display: 'grid', flex: '0 0 40px', width: 40, height: 40, placeItems: 'center', border: 0, borderRadius: 10, background: '#f0f5f3', color: '#173d37', cursor: 'pointer' }}>
                  <span style={{ display: 'grid', width: 18, height: 18, placeItems: 'center' }}>{Icons.close}</span>
                </button>
              </header>
              <div className="export-report-body">
                <section className="export-report-section">
                  <div className="export-report-section-heading">
                    <div><h3>What to include</h3><p>Select the sections you want to include in the report.</p></div>
                    <label className="export-report-select-all" style={{ display: 'flex', alignItems: 'center', gap: 7, color: '#173d37', fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      <input type="checkbox" checked={allReportSectionsSelected} onChange={event => setReportSections(Object.fromEntries(exportSectionNames.map(section => [section, event.target.checked])))} />
                      Select all
                    </label>
                  </div>
                  <div className="export-report-check-grid">
                    {exportSectionNames.map(section => (
                      <label key={section} className="export-report-check">
                        <input type="checkbox" checked={reportSections[section]} onChange={event => setReportSections(previous => ({ ...previous, [section]: event.target.checked }))} />
                        {section}
                      </label>
                    ))}
                  </div>
                </section>
                <section className="export-report-section">
                  <div className="export-report-section-heading">
                    <div><h3>Report options</h3><p>Customize the details of your report.</p></div>
                  </div>
                  <div className="export-report-options-grid">
                    <label className="export-report-option-label">
                      Date range
                      <select value={reportDateRange} onChange={event => setReportDateRange(event.target.value)}>
                        <option>All records</option>
                        <option>Past 30 days</option>
                        <option>Past year</option>
                      </select>
                    </label>
                    <div className="export-report-option-label">
                      Output format
                      <div className="export-report-format-buttons">
                        {['PDF', 'Print'].map(format => <button key={format} type="button" aria-pressed={reportFormat === format} onClick={() => setReportFormat(format)}>{format}</button>)}
                      </div>
                    </div>
                  </div>
                  <label className="export-report-notes" style={{ margin: '0 12px 12px' }}>
                    <input type="checkbox" checked={includeInternalNotes} onChange={event => setIncludeInternalNotes(event.target.checked)} />
                    <span><strong>Include internal notes</strong><small>Internal notes may contain sensitive information. Not recommended for owner-facing reports.</small></span>
                  </label>
                </section>
              </div>
              <footer className="export-report-footer">
                <button type="button" onClick={() => setExportReportOpen(false)}>Cancel</button>
                <button type="submit" disabled={!selectedReportSections.length}>{reportFormat === 'Print' ? 'Print report' : 'Generate PDF'}</button>
              </footer>
            </form>
          </div>
        )}
        {importImageOpen && (
          <div className="patient-edit-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setImportImageOpen(false); }}>
            <form
              className="patient-edit-dialog import-supporting-document-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="import-image-title"
              onSubmit={saveImportedFile}
            >
              <header className="import-document-header">
                <div>
                  <h2 id="import-image-title">Add Supporting Document</h2>
                  <p>Add an external clinic record, referral, consent form, discharge document, certificate, insurance file, or other supporting attachment for {record.name}.</p>
                </div>
                <button type="button" className="import-document-close" aria-label="Close import image" onClick={() => setImportImageOpen(false)}>
                  <span>{Icons.close}</span>
                </button>
              </header>
              <div className="import-document-body">
                <input ref={filePickerRef} type="file" accept="image/jpeg,image/png,application/pdf" onChange={selectImportFile} style={{ display: 'none' }} />
                <input ref={cameraPickerRef} type="file" accept="image/*" capture="environment" onChange={selectImportFile} style={{ display: 'none' }} />
                <div className="import-document-dropzone">
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4m-5 5 5-5 5 5M3 20h18" /></svg>
                  <strong>{importFile ? importFile.name : 'Upload Document'}</strong>
                  <span>{importFile ? `${(importFile.size / (1024 * 1024)).toFixed(2)} MB · Ready to import` : 'JPG, PNG or PDF (up to 10 MB)'}</span>
                  <div>
                    <button type="button" className="import-document-primary" onClick={() => cameraPickerRef.current?.click()}>Take Photo</button>
                    <button type="button" className="import-document-secondary" onClick={() => filePickerRef.current?.click()}>Choose File</button>
                  </div>
                </div>
                <div className="import-image-fields">
                  <label>
                    Document Type <span className="import-document-required">*</span>
                    <select value={importType} onChange={event => {
                      const type = event.target.value;
                      setImportType(type);
                      if (type === 'Lab report attachment' || type === 'Diagnostic image') setImportLink('Lab Results');
                      if (type === 'Discharge document') setImportLink('Admission History');
                    }}>
                      {['External veterinary clinic record', 'Referral letter', 'Owner consent form', 'Discharge document', 'Medical certificate', 'General clinical attachment', 'Insurance document', 'Lab report attachment', 'Diagnostic image', 'Other supporting document'].map(type => <option key={type}>{type}</option>)}
                    </select>
                    <small>Lab reports and diagnostic images should be linked to their Lab Results record; the file is stored once and can be surfaced here.</small>
                  </label>
                  <label>
                    Link To <span className="import-document-required">*</span>
                    <select value={importLink} onChange={event => setImportLink(event.target.value)}>
                      {['Patient record', 'Visits & Check-ups', 'Vaccinations', 'Admission History', 'Lab Results', 'Medications', 'Medical History', 'Treatment Records'].map(target => <option key={target}>{target}</option>)}
                    </select>
                  </label>
                </div>
                <label className="import-document-description">
                  Description (Optional)
                  <textarea value={importDescription} onChange={event => setImportDescription(event.target.value)} placeholder="e.g. Annual vaccination card" rows={3} />
                </label>
                <label className="import-document-share">
                  <input type="checkbox" checked={shareImportedFile} onChange={event => setShareImportedFile(event.target.checked)} />
                  <span>
                    <strong>Share with owner after staff review</strong>
                    <small>Stays internal until you approve it.</small>
                  </span>
                </label>
                {importError && <div className="import-document-error" role="alert">{importError}</div>}
              </div>
              <footer className="import-document-footer">
                <button type="button" onClick={() => setImportImageOpen(false)}>Cancel</button>
                <button type="submit" className="import-document-primary">Import</button>
              </footer>
            </form>
          </div>
        )}
        {ownerProfileOpen && (
          <div className="patient-edit-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setOwnerProfileOpen(false); }}>
            <section className="patient-edit-dialog owner-profile-dialog" role="dialog" aria-modal="true" aria-labelledby="owner-profile-title">
              <header className="patient-edit-header owner-profile-header">
                <div><h2 id="owner-profile-title">Owner profile</h2></div>
                <button type="button" className="patient-edit-close" aria-label="Close owner profile" onClick={() => setOwnerProfileOpen(false)}>{Icons.close}</button>
              </header>
              <div className="patient-edit-body owner-profile-body">
                <div className="owner-profile-summary">
                  <div><strong>{record.owner}</strong><span>New client</span></div>
                  <span className="owner-profile-linked">App linked</span>
                </div>
                <div className="owner-profile-fields">
                  <div><span>Mobile</span><strong>{record.phone || 'Phone not recorded'}</strong></div>
                  <div><span>Email</span><strong>{record.email || 'Email not recorded'}</strong></div>
                  <div><span>Address</span><strong>{record.address || 'Address not recorded'}</strong></div>
                  <div><span>Preferred contact</span><strong>{record.preferredContact || 'Phone call'}</strong></div>
                </div>
                <div className="owner-profile-pets-heading">Pets (1)</div>
                <div className="owner-profile-pet">
                  <ClinicAttachmentImage className="owner-profile-pet-avatar" src={record.photo_url} attachmentId={record.photo_attachment_id} user={currentUser} fallback={<img className="owner-profile-pet-avatar" src="/healthy-pets.png" alt={`${record.name} profile`} />} alt={`${record.name} profile`} />
                  <div><strong>{record.name}</strong><span>{record.breed} · {record.id}</span></div>
                  <StatusIndicator status={record.status} className="records-status-system" />
                </div>
              </div>
              <footer className="patient-edit-footer owner-profile-footer">
                <button type="button" onClick={() => setOwnerProfileOpen(false)}>Cancel</button>
                <button type="button" onClick={() => { setOwnerProfileOpen(false); openOwnerEdit(); }}>Edit owner</button>
              </footer>
            </section>
          </div>
        )}
        {ownerEditOpen && ownerForm && (
          <div className="patient-edit-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setOwnerEditOpen(false); }}>
            <form className="patient-edit-dialog owner-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="owner-edit-title" onSubmit={saveOwnerEdit}>
              <header className="patient-edit-header owner-edit-header">
                <div><h2 id="owner-edit-title">Edit owner information</h2><p>Contact details and communication preferences for this owner.</p></div>
                <button type="button" className="patient-edit-close" aria-label="Close edit owner information" onClick={() => setOwnerEditOpen(false)}>{Icons.close}</button>
              </header>
              <div className="patient-edit-body">
                <div className="owner-edit-grid">
                  <label className="owner-edit-field">
                    <span>Full name <span className="owner-edit-required">*</span></span>
                    <input required autoFocus value={ownerForm.name} onChange={event => setOwnerForm({ ...ownerForm, name: event.target.value })} />
                  </label>
                  <label className="owner-edit-field">
                    <span>Mobile number <span className="owner-edit-required">*</span></span>
                    <span className="owner-edit-phone">
                      <select aria-label="Country calling code" value={ownerForm.countryCode} onChange={event => setOwnerForm({ ...ownerForm, countryCode: event.target.value })}>
                        <option value="+63">+63</option><option value="+1">+1</option><option value="+44">+44</option><option value="+61">+61</option>
                      </select>
                      <input required type="tel" value={ownerForm.mobile} onChange={event => setOwnerForm({ ...ownerForm, mobile: event.target.value })} />
                    </span>
                  </label>
                  <label className="owner-edit-field">Alternate phone<input type="tel" placeholder="e.g. 912 345 6789" value={ownerForm.alternatePhone} onChange={event => setOwnerForm({ ...ownerForm, alternatePhone: event.target.value })} /></label>
                  <label className="owner-edit-field">Email<input type="email" value={ownerForm.email} onChange={event => setOwnerForm({ ...ownerForm, email: event.target.value })} /></label>
                  <label className="owner-edit-field wide">Address<textarea value={ownerForm.address} onChange={event => setOwnerForm({ ...ownerForm, address: event.target.value })} /></label>
                  <div className="owner-edit-app wide">
                    <span className="owner-edit-app-icon">{Icons.phone}</span>
                    <div>
                      <strong>Happy Paws app</strong>
                      <span>● &nbsp;Connected</span>
                      <p>Messages, calls and shared records can be sent through the app.</p>
                    </div>
                    <span className="owner-edit-app-arrow" aria-hidden="true">›</span>
                  </div>
                </div>
              </div>
              <footer className="patient-edit-footer">
                <button type="button" onClick={() => setOwnerEditOpen(false)}>Cancel</button>
                <button type="submit">Save changes</button>
              </footer>
            </form>
          </div>
        )}
        {editOpen && editForm && (
          <div className="patient-edit-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setEditOpen(false); }}>
            <form className="patient-edit-dialog patient-edit-pet-dialog" role="dialog" aria-modal="true" aria-labelledby="patient-edit-title" onSubmit={savePatientEdit}>
              <header className="patient-edit-header patient-edit-pet-header">
                <div><h2 id="patient-edit-title">Edit Patient</h2><p>Update {record.name}'s details. Changes are saved to the clinic record.</p></div>
                <button type="button" className="patient-edit-close" aria-label="Close edit patient" onClick={() => setEditOpen(false)}>{Icons.close}</button>
              </header>
              <div className="patient-edit-body patient-edit-pet-body">
                <div className="patient-edit-summary patient-edit-pet-summary">
                  <ClinicAttachmentImage className="patient-edit-pet-photo" src={record.photo_url} attachmentId={record.photo_attachment_id} user={currentUser} alt={`${record.name} profile`} fallback={<span className="patient-edit-pet-placeholder">{(editForm.name || record.name || 'P').slice(0, 1).toUpperCase()}</span>} />
                  <div><div className="patient-edit-summary-name">{editForm.name || record.name}</div><div className="patient-edit-summary-meta">{editForm.breed || record.breed}<span>·</span>{editForm.gender || 'Gender not recorded'}<span>·</span>{editForm.birthDate ? calculateAge(editForm.birthDate) : record.age}</div></div>
                </div>
                <section className="patient-edit-section"><h3>Basic Information</h3><div className="patient-edit-grid">
                  <label className="patient-edit-field"><span>Pet Name <span className="patient-edit-required">*</span></span><input required value={editForm.name} onChange={event => setEditForm({ ...editForm, name: event.target.value })} /></label>
                  <label className="patient-edit-field">Status<span className="patient-edit-status-control"><span className={`patient-edit-status-pill${editForm.status === 'Active' ? ' is-active' : ''}`}>{editForm.status}</span><select aria-label="Patient status" value={editForm.status} onChange={event => setEditForm({ ...editForm, status: event.target.value })}><option>Active</option><option>Archived</option></select></span></label>
                  <label className="patient-edit-field">Species<select required value={editForm.species} onChange={event => setEditForm({ ...editForm, species: event.target.value })}><option>Dog</option><option>Cat</option><option>Rabbit</option><option>Bird</option><option>Other</option></select></label>
                  <label className="patient-edit-field"><span>Breed <span className="patient-edit-required">*</span></span><input required value={editForm.breed} onChange={event => setEditForm({ ...editForm, breed: event.target.value })} /></label>
                  <label className="patient-edit-field">Color<input value={editForm.colorName} onChange={event => setEditForm({ ...editForm, colorName: event.target.value })} /></label>
                  <label className="patient-edit-field">Gender<select value={editForm.gender} onChange={event => setEditForm({ ...editForm, gender: event.target.value })}><option value="">Not recorded</option><option>Female</option><option>Male</option></select></label>
                </div></section>
                <section className="patient-edit-section"><h3>Additional Details</h3><div className="patient-edit-grid">
                  <label className="patient-edit-field"><span>Date of Birth <span className="patient-edit-required">*</span></span><LabDateTimePicker mode="date" required value={editForm.birthDate} onChange={birthDate => setEditForm({ ...editForm, birthDate })} /></label>
                  <label className="patient-edit-field">Spayed / Neutered<select value={editForm.reproductiveStatus} onChange={event => setEditForm({ ...editForm, reproductiveStatus: event.target.value })}><option>Not recorded</option><option>Spayed</option><option>Neutered</option><option>Intact</option></select></label>
                  <label className="patient-edit-field"><span>Weight (kg) <span className="patient-edit-required">*</span></span><input type="number" min="0" step="0.1" required value={editForm.weight} onChange={event => setEditForm({ ...editForm, weight: event.target.value })} /></label>
                  <label className="patient-edit-field">Target Weight (kg)<input type="number" min="0" step="0.1" placeholder="e.g. 4.0" value={editForm.weightTarget} onChange={event => setEditForm({ ...editForm, weightTarget: event.target.value })} /></label>
                </div></section>
                <section className="patient-edit-section"><h3>Identification &amp; Health</h3><div className="patient-edit-grid">
                  <label className="patient-edit-field">Microchip ID<input placeholder="e.g. 985141000123456" value={editForm.microchip} onChange={event => setEditForm({ ...editForm, microchip: event.target.value })} /></label>
                  <label className="patient-edit-field">Patient ID<input value={record.id} disabled /></label>
                  <label className="patient-edit-field wide">Known Allergies<textarea placeholder="Separate allergies with commas." value={editForm.allergies} onChange={event => setEditForm({ ...editForm, allergies: event.target.value })} /></label>
                </div></section>
                <section className="patient-edit-section">
                  <h3>Medical Alerts</h3>
                  <div className="patient-edit-alert-editor">
                    {editForm.clinicalAlerts.map((alert, index) => (
                      <fieldset className="patient-edit-alert-fields" key={index}>
                        <legend>Alert {index + 1}</legend>
                        <div className="patient-edit-grid">
                          <label className="patient-edit-field">Category<select value={alert.category} onChange={event => updateClinicalAlert(index, 'category', event.target.value)}>
                            {Object.entries(medicalAlertCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select></label>
                          <label className="patient-edit-field">Trigger or precaution<input required maxLength={120} value={alert.trigger} onChange={event => updateClinicalAlert(index, 'trigger', event.target.value)} /></label>
                          <label className="patient-edit-field">Priority<select value={alert.priority} onChange={event => updateClinicalAlert(index, 'priority', event.target.value)}>
                            <option value="warning">Warning</option><option value="urgent">Urgent</option>
                          </select></label>
                          <label className="patient-edit-field">Source<select value={alert.source} onChange={event => updateClinicalAlert(index, 'source', event.target.value)}>
                            {Object.entries(medicalAlertSources).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select></label>
                          <label className="patient-edit-field wide">Reaction or care instructions<textarea maxLength={500} value={alert.details} onChange={event => updateClinicalAlert(index, 'details', event.target.value)} /></label>
                        </div>
                        <button type="button" className="records-view patient-edit-alert-action" onClick={() => setEditForm(previous => ({
                          ...previous, clinicalAlerts: previous.clinicalAlerts.filter((_, position) => position !== index),
                        }))}>Remove alert {index + 1}</button>
                      </fieldset>
                    ))}
                    <button type="button" className="records-view" disabled={editForm.clinicalAlerts.length >= 20} onClick={() => setEditForm(previous => ({
                      ...previous, clinicalAlerts: [...previous.clinicalAlerts, { ...newMedicalAlert }],
                    }))}>Add medical alert</button>
                  </div>
                </section>
                {editError && <div className="patient-edit-error" role="alert">{editError}</div>}
              </div>
              <footer className="patient-edit-footer">
                <button type="button" onClick={() => setEditOpen(false)}>Cancel</button>
                <button type="submit">Save changes</button>
              </footer>
            </form>
          </div>
        )}
      </main>
    );
  }
