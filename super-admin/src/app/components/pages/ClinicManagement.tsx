import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { jsPDF } from 'jspdf';
import {
  Search,
  ChevronRight,
  Building2,
  MoreVertical,
  Eye,
  CheckSquare,
  Pause,
  PlayCircle,
  Edit,
  Users,
  X,
  Mail,
  Phone,
  MapPin,
  Plus,
} from 'lucide-react';
import { Toast } from '../ui/Toast';
import ClinicApplicationDetails from './ClinicApplicationDetails';
import type { ApplicationReviewStatus, ClinicApplication } from './ClinicApplicationDetails';

const applicationStatuses = {
  pending: { label: 'Pending', colors: 'bg-[#fff1c9] text-[#876000]' },
  under_review: { label: 'Under Review', colors: 'bg-[#dff2fc] text-[#155c7b]' },
  approved: { label: 'Approved', colors: 'bg-[#d8f7e9] text-[#076648]' },
  rejected: { label: 'Rejected', colors: 'bg-[#ffe0e0] text-[#a32b2b]' },
  needs_information: { label: 'Needs Information', colors: 'bg-[#eee8ff] text-[#5c349b]' },
};
type ApplicationStatus = ApplicationReviewStatus;
type ClinicStatus = ApplicationStatus | 'active' | 'suspended' | 'pending_activation';

function applicationStatus(clinic: ClinicRecord): ApplicationStatus {
  if (clinic.application?.status) return clinic.application.status;
  const { status } = clinic;
  return status === 'active' || status === 'suspended' || status === 'pending_activation' ? 'approved' : status;
}

const statusColors = {
  active: 'bg-green-100 text-green-700',
  pending: 'bg-yellow-100 text-yellow-700',
  suspended: 'bg-red-100 text-red-700',
  rejected: 'bg-red-100 text-red-700',
  approved: applicationStatuses.approved.colors,
  under_review: applicationStatuses.under_review.colors,
  needs_information: applicationStatuses.needs_information.colors,
  pending_activation: applicationStatuses.approved.colors,
};

export type ClinicRecord = {
  id: number;
  name: string;
  owner: string;
  email?: string;
  ownerEmail?: string;
  phone?: string;
  address?: string;
  registrationDate: string;
  doctors: number;
  receptionists: number;
  totalStaff: number;
  status: ClinicStatus;
  application?: ClinicApplication;
};

type ClinicResponse = Pick<ClinicRecord, 'id' | 'name' | 'email' | 'phone' | 'address'> & {
  owner?: string;
  created_at?: string;
  doctors?: number | string;
  receptionists?: number | string;
  total_users?: number | string;
  status?: string;
  metadata?: { status?: string; application?: ClinicRecord['application'] };
};

const submissionDate = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila', year: 'numeric', month: 'short', day: 'numeric',
});

function mapClinic(clinic: ClinicResponse): ClinicRecord {
  const status = (clinic.status || clinic.metadata?.status || 'active').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const submittedAt = clinic.created_at ? Date.parse(clinic.created_at) : NaN;
  return {
    id: clinic.id,
    name: clinic.metadata?.application?.clinicName || clinic.name,
    owner: clinic.owner || 'Unknown',
    email: clinic.email,
    ownerEmail: clinic.metadata?.application?.ownerEmail,
    phone: clinic.phone,
    address: clinic.address,
    registrationDate: Number.isFinite(submittedAt) ? submissionDate.format(submittedAt) : '—',
    doctors: Number(clinic.doctors) || 0,
    receptionists: Number(clinic.receptionists) || 0,
    totalStaff: Number(clinic.total_users) || 0,
    application: clinic.metadata?.application,
    status: Object.prototype.hasOwnProperty.call(statusColors, status) ? status as ClinicStatus : clinic.metadata?.application ? 'pending' : 'active',
  };
}

function isApplication(clinic: ClinicRecord) {
  return Boolean(clinic.application) || Object.prototype.hasOwnProperty.call(applicationStatuses, clinic.status);
}

export function ClinicManagement() {
  const [activeTab] = useState<'overview' | 'detailed'>('overview');
  const [selectedStatus, setSelectedStatus] = useState<ClinicStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showActionMenu, setShowActionMenu] = useState<number | null>(null);
  const [showSuspendModal, setShowSuspendModal] = useState(false);
  const [suspensionReason, setSuspensionReason] = useState('');
  const [suspending, setSuspending] = useState(false);
  const [selectedClinic, setSelectedClinic] = useState<number | null>(null);
  const [clinics, setClinics] = useState<ClinicRecord[]>([]);
  const [applicationsLoading, setApplicationsLoading] = useState(true);
  const [applicationsLoadError, setApplicationsLoadError] = useState(false);
  const [editingClinic, setEditingClinic] = useState<ClinicRecord | null>(null);
  const [editForm, setEditForm] = useState({ name: '', owner: '', email: '', phone: '', address: '' });
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [viewingClinic, setViewingClinic] = useState<ClinicRecord | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [clinicToDelete, setClinicToDelete] = useState<number | null>(null);
  const [createClinicForm, setCreateClinicForm] = useState({
    name: '',
    owner: '',
    applicantRole: '',
    email: '',
    phone: '',
    address: '',
    staff: '',
    notes: '',
  });
  const [toast, setToast] = useState<string | null>(null);

  const exportToCSV = () => {
    if (clinics.length === 0) {
      setToast('No clinics to export');
      setTimeout(() => setToast(null), 3000);
      return;
    }

    const headers = ['ID', 'Name', 'Owner', 'Email', 'Phone', 'Address', 'Status', 'Total Staff', 'Registration Date'];
    const csvContent = [
      headers.join(','),
      ...clinics.map(clinic =>
        [
          clinic.id,
          `"${clinic.name}"`,
          `"${clinic.owner}"`,
          `"${clinic.email || ''}"`,
          `"${clinic.phone || ''}"`,
          `"${clinic.address || ''}"`,
          clinic.status,
          clinic.totalStaff,
          clinic.registrationDate,
        ].join(',')
      ),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `clinic-report-${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    // Log export to audit trail
    fetch('/api/clinics/export/log', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': localStorage.getItem('userId') || '1',
      },
      body: JSON.stringify({ format: 'CSV' }),
    }).catch((err) => console.error('Failed to log export:', err));
    
    setToast('Report exported successfully');
    setTimeout(() => setToast(null), 3000);
  };

  const exportToPDF = () => {
    if (clinics.length === 0) {
      setToast('No clinics to export');
      setTimeout(() => setToast(null), 3000);
      return;
    }

    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 30;
    const contentWidth = pageWidth - margin * 2;

    const brand: [number, number, number] = [8, 91, 166];
    const cardBg: [number, number, number] = [247, 250, 255];
    const textDark: [number, number, number] = [17, 24, 39];
    const textGray: [number, number, number] = [75, 85, 99];
    const badgeActive: [number, number, number] = [34, 197, 94];
    const badgePending: [number, number, number] = [234, 179, 8];
    const badgeSuspended: [number, number, number] = [239, 68, 68];

    const headerHeight = 128;
    doc.setFillColor(...brand);
    doc.rect(0, 0, pageWidth, headerHeight, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(28);
    doc.setTextColor(255, 255, 255);
    doc.text('VetIntel', margin, 48);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text('Clinic performance and status summary', margin, 68);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.text('Clinic Report', pageWidth - margin, 50, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(238, 242, 255);
    doc.text(`Generated: ${new Date().toLocaleString()}`, pageWidth - margin, 68, { align: 'right' });

    const statusCounts = {
      active: clinics.filter((c) => c.status === 'active').length,
      pending: clinics.filter((c) => c.status === 'pending').length,
      suspended: clinics.filter((c) => c.status === 'suspended').length,
    };

    let y = headerHeight + 24;
    const metricBoxHeight = 66;
    const metricWidth = (contentWidth - 16) / 3;

    ['active', 'pending', 'suspended'].forEach((status, index) => {
      const x = margin + index * (metricWidth + 8);
      doc.setFillColor(...cardBg);
      doc.roundedRect(x, y, metricWidth, metricBoxHeight, 12, 12, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(x, y, metricWidth, metricBoxHeight, 12, 12, 'S');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(...textDark);
      doc.text(String(statusCounts[status as 'active' | 'pending' | 'suspended']), x + 14, y + 26);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...textGray);
      doc.text(`${status.charAt(0).toUpperCase() + status.slice(1)}`, x + 14, y + 44);
    });

    y += metricBoxHeight + 24;

    clinics.forEach((clinic, index) => {
      if (y + 190 > pageHeight - 80) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(...textGray);
        doc.text(`Page ${doc.getCurrentPageInfo().pageNumber}`, pageWidth - margin, pageHeight - 30, { align: 'right' });
        doc.addPage();
        y = margin;
      }

      const cardHeight = 178;
      doc.setFillColor(...cardBg);
      doc.roundedRect(margin, y, contentWidth, cardHeight, 16, 16, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(margin, y, contentWidth, cardHeight, 16, 16, 'S');

      const titleBoxWidth = 90;
      doc.setFillColor(...brand);
      doc.roundedRect(margin + 16, y + 16, titleBoxWidth, 28, 10, 10, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(255, 255, 255);
      doc.text(`Clinic ${String(index + 1).padStart(2, '0')}`, margin + 16 + titleBoxWidth / 2, y + 34, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.setTextColor(...textDark);
      doc.text(clinic.name, margin + 120, y + 34);

      const labelX = margin + 26;
      const valueX = margin + 112;
      const labelX2 = margin + contentWidth / 2 + 10;
      const valueX2 = labelX2 + 90;
      let rowY = y + 64;
      const rowGap = 18;

      const drawPair = (label: string, value: string | number, x: number, vx: number) => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(...textGray);
        doc.text(label, x, rowY);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(...textDark);
        doc.text(`${value}`, vx, rowY);
      };

      drawPair('ID', clinic.id, labelX, valueX);
      drawPair('Address', clinic.address || 'N/A', labelX2, valueX2);
      rowY += rowGap;
      drawPair('Owner', clinic.owner, labelX, valueX);
      drawPair('Email', clinic.email || 'N/A', labelX2, valueX2);
      rowY += rowGap;
      drawPair('Phone', clinic.phone || 'N/A', labelX, valueX);
      drawPair('Registration', clinic.registrationDate, labelX2, valueX2);
      rowY += rowGap;
      drawPair('Total Staff', clinic.totalStaff, labelX, valueX);
      drawPair('Status', clinic.status.toUpperCase(), labelX2, valueX2);

      const badgeColor = clinic.status === 'active' ? badgeActive : clinic.status === 'pending' ? badgePending : badgeSuspended;
      doc.setFillColor(...badgeColor);
      doc.roundedRect(pageWidth - margin - 104, y + 20, 88, 24, 12, 12, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(255, 255, 255);
      doc.text(clinic.status.toUpperCase(), pageWidth - margin - 60, y + 36, { align: 'center' });

      y += cardHeight + 20;
    });

    const footerY = pageHeight - 48;
    doc.setFillColor(...brand);
    doc.rect(0, footerY, pageWidth, 48, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(255, 255, 255);
    doc.text('www.vetintel.com', margin, footerY + 18);
    doc.text('info@vetintel.com', margin, footerY + 32);
    doc.text('123-456-7890', pageWidth - margin, footerY + 25, { align: 'right' });
    doc.setTextColor(255, 255, 255);
    doc.text(`Page ${doc.getCurrentPageInfo().pageNumber}`, pageWidth - margin, footerY + 32, { align: 'right' });

    const filename = `clinic-report-${new Date().toISOString().split('T')[0]}.pdf`;
    doc.save(filename);
    
    // Log export to audit trail
    fetch('/api/clinics/export/log', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': localStorage.getItem('userId') || '1',
      },
      body: JSON.stringify({ format: 'PDF' }),
    }).catch((err) => console.error('Failed to log export:', err));
    
    setToast('Report exported successfully');
    setTimeout(() => setToast(null), 3000);
  };

  void exportToCSV;
  void exportToPDF;

  // Fetch clinics from API on mount
  useEffect(() => {
    const fetchClinics = async () => {
      try {
      const token = localStorage.getItem('vetintel_token');
      const response = await fetch('/api/clinics', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
            });
        if (!response.ok) throw new Error('Failed to fetch clinics');
        const data: ClinicResponse[] = await response.json();
        setClinics(data.map(mapClinic).filter(isApplication));
      } catch (error) {
        console.error('Failed to fetch clinic applications:', error);
        setApplicationsLoadError(true);
      } finally {
        setApplicationsLoading(false);
      }
    };

    fetchClinics();
  }, []);

  function openEditModal(clinic: ClinicRecord) {
    setEditForm({ name: clinic.name, owner: clinic.owner, email: clinic.email ?? '', phone: clinic.phone ?? '', address: clinic.address ?? '' });
    setEditingClinic(clinic);
    setShowActionMenu(null);
  }

  async function saveEdit() {
    if (!editingClinic) return;

    try {
      const token = localStorage.getItem('vetintel_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const response = await fetch(`/api/clinics/${editingClinic.id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          name: editForm.name,
          owner: editForm.owner,
          email: editForm.email,
          phone: editForm.phone,
          address: editForm.address,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        setToast(errorData.error || 'Failed to update clinic');
        setTimeout(() => setToast(null), 3000);
        return;
      }

      const updatedClinic = await response.json();
      setClinics(prev => prev.map(c =>
        c.id === updatedClinic.id
          ? {
              ...c,
              name: updatedClinic.name,
              owner: updatedClinic.owner || c.owner,
              email: updatedClinic.email,
              phone: updatedClinic.phone,
              address: updatedClinic.address,
              status: updatedClinic.status || c.status,
            }
          : c
      ));
      setEditingClinic(null);
      setToast('Clinic information updated successfully.');
      setTimeout(() => setToast(null), 3000);
    } catch (error) {
      console.error('Failed to update clinic:', error);
      setToast('Failed to update clinic');
      setTimeout(() => setToast(null), 3000);
    }
  }

  const search = searchQuery.trim().toLowerCase();
  const filteredClinics = clinics.filter(clinic => (
    (selectedStatus === 'all' || (activeTab === 'overview' ? applicationStatus(clinic) : clinic.status) === selectedStatus)
    && [clinic.name, clinic.application?.ownerName || clinic.owner, clinic.ownerEmail].some(value => value?.toLowerCase().includes(search))
  ));
  const statusFilters = [
    { value: 'all' as const, label: 'All', count: clinics.length },
    ...(Object.keys(applicationStatuses) as ApplicationStatus[]).map(value => ({
      value,
      label: applicationStatuses[value].label,
      count: clinics.filter(clinic => applicationStatus(clinic) === value).length,
    })),
  ];
  const handleSuspend = async () => {
    if (!selectedClinic || !suspensionReason.trim() || suspending) return;
    setSuspending(true);

    try {
      const token = localStorage.getItem('vetintel_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const response = await fetch(`/api/clinics/${selectedClinic}/access`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: 'suspended', reason: suspensionReason.trim() }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        setToast(errorData.error || 'Failed to suspend clinic');
        setTimeout(() => setToast(null), 3000);
        return;
      }

      const updatedClinic = await response.json();
      setClinics((prev) => prev.map((clinic) =>
        clinic.id === updatedClinic.id
          ? { ...clinic, status: updatedClinic.status || 'suspended' }
          : clinic
      ));
      setShowSuspendModal(false);
      setSelectedClinic(null);
      setToast('Clinic suspended successfully');
      setTimeout(() => setToast(null), 3000);
    } catch (error) {
      console.error('Failed to suspend clinic:', error);
      setToast('Failed to suspend clinic');
      setTimeout(() => setToast(null), 3000);
    } finally {
      setSuspending(false);
    }
  };

  const handleReactivate = async (clinicId: number) => {
    try {
      const token = localStorage.getItem('vetintel_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const response = await fetch(`/api/clinics/${clinicId}/access`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: 'active' }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        setToast(errorData.error || 'Failed to reactivate clinic');
        setTimeout(() => setToast(null), 3000);
        return;
      }

      const updatedClinic = await response.json();
      setClinics((prev) => prev.map((clinic) =>
        clinic.id === updatedClinic.id
          ? { ...clinic, status: updatedClinic.status || 'active' }
          : clinic
      ));
      setToast('Clinic reactivated successfully');
      setTimeout(() => setToast(null), 3000);
    } catch (error) {
      console.error('Failed to reactivate clinic:', error);
      setToast('Failed to reactivate clinic');
      setTimeout(() => setToast(null), 3000);
    }
  };

  async function handleCreateClinic() {
    const { name, owner, applicantRole, email, phone, address, staff, notes } = createClinicForm;
    if (![name, owner, applicantRole, email, phone, address].every(value => value.trim())) {
      setToast('Enter the clinic name, address, applicant name, position, email, and phone number');
      setTimeout(() => setToast(null), 3000);
      return;
    }
    const staffCount = staff ? Number(staff) : null;
    if (staffCount !== null && (!Number.isSafeInteger(staffCount) || staffCount < 1)) {
      setToast('Enter a whole number greater than zero for staff accounts');
      setTimeout(() => setToast(null), 3000);
      return;
    }

    try {
      const token = localStorage.getItem('vetintel_token');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const response = await fetch('/api/clinic-applications', {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: name.trim(), address: address.trim(), clinicEmail: email.trim(),
          ownerName: owner.trim(), ownerEmail: email.trim(), ownerPhone: phone.trim(), phone: phone.trim(), applicantRole,
          staffCount, notes: notes.trim() }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        setToast(errorData.error || 'Failed to add clinic');
        setTimeout(() => setToast(null), 3000);
        return;
      }

      const newClinic: ClinicResponse = await response.json();
      setClinics(prev => [mapClinic(newClinic), ...prev]);
      setSelectedStatus('pending');
      setSearchQuery('');
      setCreateClinicForm({ name: '', owner: '', applicantRole: '', email: '', phone: '', address: '', staff: '', notes: '' });
      setShowCreateModal(false);
      setToast('Clinic application submitted.');
      setTimeout(() => setToast(null), 3000);
    } catch (error) {
      console.error('Failed to create clinic:', error);
      setToast('Failed to add clinic');
      setTimeout(() => setToast(null), 3000);
    }
  }

  const handleDeleteClinic = async () => {
    if (!clinicToDelete) return;
    try {
      const token = localStorage.getItem('vetintel_token');
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      const response = await fetch(`/api/clinics/${clinicToDelete}`, {
        method: 'DELETE',
        headers,
      });
      if (!response.ok) {
        const err = await response.json().catch(() => null);
        setToast(err?.error || 'Failed to archive clinic');
        setTimeout(() => setToast(null), 3000);
        return;
      }

      setClinics((prev) => prev.filter((c) => c.id !== clinicToDelete));
      setClinicToDelete(null);
      setShowDeleteConfirm(false);
      setToast('Clinic archived successfully');
      setTimeout(() => setToast(null), 3000);
    } catch (error) {
      console.error('Failed to delete clinic:', error);
      setToast('Failed to delete clinic');
      setTimeout(() => setToast(null), 3000);
    }
  };

  return (
    <div className="p-5 space-y-5 bg-[#f7fbfa] min-h-full">
      <div className="relative isolate overflow-hidden rounded-xl border border-[#c6e5e1] bg-gradient-to-br from-white via-[#f5fbfa] to-[#e2f4f1]">
        <div aria-hidden="true" className="pointer-events-none absolute bottom-0 right-0 z-0 h-[78%] w-[22%] rounded-tl-[100%] bg-[#c9ebe5]" />
        <div className="relative z-10 flex items-center gap-2 overflow-x-auto px-2.5 py-2">
          {statusFilters.map(({ value, label, count }) => (
            <button
              key={value}
              onClick={() => setSelectedStatus(value)}
              aria-pressed={selectedStatus === value}
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${selectedStatus === value ? 'border-[#16837d] bg-[#16837d] text-white shadow-sm' : 'border-[#c6e5e1] bg-white/80 text-[#315f5e] hover:border-[#9ecfc8] hover:bg-[#e8f6f3]'}`}
            >
              {label}<span className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${selectedStatus === value ? 'bg-white/20 text-white' : 'bg-[#e5f4f1] text-[#527b79]'}`}>{count}</span>
            </button>
          ))}
        </div>
        <div className="relative z-10 flex items-center justify-between gap-3 px-2.5 pb-2">
          <div className="relative min-w-[220px] max-w-[600px] flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#58a49b]" />
            <input type="text" aria-label="Search clinic applications" placeholder="Search clinic, applicant, or email..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full rounded-full border border-[#c6e5e1] bg-white/80 py-2 pl-8 pr-3 text-xs text-[#173f40] placeholder:text-[#829e9b] outline-none transition focus:border-[#16837d] focus:ring-0" />
          </div>
          <button onClick={() => setShowCreateModal(true)} className="inline-flex shrink-0 items-center rounded-full bg-[#16837d] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#105f5a]"><Plus className="mr-1 h-3.5 w-3.5" />New Application</button>
        </div>
      </div>

      {/* Clinics Overview Tab */}
      {activeTab === 'overview' && (
        <>
          {/* Clinics Overview Table */}
          <div className="bg-white rounded-lg border border-[#c6e5e1] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-[#16837d] border-b border-[#16837d]">
                  <tr>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-white">
                      Clinic Name
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-white">
                      Applicant Name
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-white">
                      Contact Email
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-white">
                      Staff Accounts
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-white">Submitted</th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-white">Status</th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-white" aria-label="Clinic details" />
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-[#e1efed]">
                  {filteredClinics.map(clinic => {
                    const status = applicationStatuses[applicationStatus(clinic)];
                    return <tr
                      key={clinic.id}
                      tabIndex={0}
                      aria-label={`Open application details for ${clinic.name}`}
                      onClick={() => setViewingClinic(clinic)}
                      onKeyDown={event => {
                        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                          event.preventDefault();
                          setViewingClinic(clinic);
                        }
                      }}
                      className="cursor-pointer transition-colors hover:bg-[#f4faf9] focus-visible:bg-[#f4faf9] focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#16837d]"
                    >
                      <td className="px-3 py-3 whitespace-nowrap text-sm font-medium text-[#172b24]">
                        <Link
                          to={`/clinics/${clinic.id}`}
                          onClick={event => event.stopPropagation()}
                          className="hover:text-[#16837d]"
                        >
                          {clinic.name}
                        </Link>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-sm text-[#526B62]">
                        {clinic.application?.ownerName || clinic.owner}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-sm text-[#526B62]">
                        {clinic.ownerEmail || '—'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-sm text-[#526B62]">
                        {clinic.application?.staffCount ?? '—'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-sm text-[#526B62]">
                        {clinic.registrationDate}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className={"rounded-full px-2 py-1 text-xs font-medium " + status.colors}>{status.label}</span>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-center">
                        <button
                          type="button"
                          onClick={event => { event.stopPropagation(); setViewingClinic(clinic); }}
                          aria-label={"Open application details for " + clinic.name}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#16837d] transition hover:bg-[#e5f4f1]"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>;
                  })}
                  {!filteredClinics.length && <tr><td colSpan={7} className="px-3 py-8 text-center text-sm text-[#526B62]">{applicationsLoading ? 'Loading clinic applications...' : applicationsLoadError ? 'Unable to load clinic applications.' : 'No clinic applications match this view.'}</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Detailed View Tab */}
      {activeTab === 'detailed' && (
        <>
          {/* Filters and Search */}
          <div className="bg-white rounded-lg border border-gray-200 p-4">
        <div className="flex flex-col md:flex-row gap-4">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              placeholder="Search by clinic name or owner..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setSelectedStatus('all')}
              className={`px-4 py-2 rounded-lg text-sm font-medium ${
                selectedStatus === 'all'
                  ? 'bg-blue-100 text-blue-700'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              All ({clinics.length})
            </button>
            <button
              onClick={() => setSelectedStatus('active')}
              className={`px-4 py-2 rounded-lg text-sm font-medium ${
                selectedStatus === 'active'
                  ? 'bg-green-100 text-green-700'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Active
            </button>
            <button
              onClick={() => setSelectedStatus('pending')}
              className={`px-4 py-2 rounded-lg text-sm font-medium ${
                selectedStatus === 'pending'
                  ? 'bg-yellow-100 text-yellow-700'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Pending
            </button>
            <button
              onClick={() => setSelectedStatus('suspended')}
              className={`px-4 py-2 rounded-lg text-sm font-medium ${
                selectedStatus === 'suspended'
                  ? 'bg-red-100 text-red-700'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Suspended
            </button>
          </div>
        </div>
      </div>

      {/* Clinics Table */}
      <div className="bg-white rounded-lg border border-gray-200 overflow-visible">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Clinic Name
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Clinic Owner
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Registration Date
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Doctors
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Receptionists
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Total Staff
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Status
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {filteredClinics.map((clinic) => (
                <tr key={clinic.id} className="hover:bg-gray-50">
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center">
                      <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center flex-shrink-0">
                        <Building2 className="w-5 h-5 text-blue-700" />
                      </div>
                      <div className="ml-4">
                        <div className="text-sm font-medium text-gray-900">
                          {clinic.name}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {clinic.owner}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                    {clinic.registrationDate}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {clinic.doctors}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {clinic.receptionists}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {clinic.totalStaff}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-medium ${
                        statusColors[clinic.status]
                      }`}
                    >
                      {clinic.status.charAt(0).toUpperCase() +
                        clinic.status.slice(1)}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                      <div className="relative inline-block text-left">
                        <button
                          onClick={() => setShowActionMenu(showActionMenu === clinic.id ? null : clinic.id)}
                          className="text-gray-400 hover:text-gray-600 focus:outline-none"
                        >
                          <MoreVertical className="w-5 h-5" />
                        </button>
                        {showActionMenu === clinic.id && (
                          <div className="absolute right-0 top-full mt-2 min-w-[12rem] bg-white rounded-lg shadow-lg border border-gray-200 py-1 z-50">
                              <Link
                                to={`/clinics/${clinic.id}`}
                                className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                                onClick={() => setShowActionMenu(null)}
                              >
                                <Eye className="w-4 h-4" />
                                View Details
                              </Link>
                              {clinic.status === 'pending' && (
                                <button
                                  onClick={() => {
                                    setViewingClinic(clinic);
                                    setShowActionMenu(null);
                                  }}
                                  className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                                >
                                  <CheckSquare className="w-4 h-4" />
                                  Approve Clinic
                                </button>
                              )}
                              {clinic.status === 'active' && (
                                <button
                                  onClick={() => {
                                    setSelectedClinic(clinic.id);
                                    setSuspensionReason('');
                                    setShowSuspendModal(true);
                                    setShowActionMenu(null);
                                  }}
                                  className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                                >
                                  <Pause className="w-4 h-4" />
                                  Suspend Clinic
                                </button>
                              )}
                              {clinic.status === 'suspended' && (
                                <button
                                  onClick={() => {
                                    handleReactivate(clinic.id);
                                    setShowActionMenu(null);
                                  }}
                                  className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                                >
                                  <PlayCircle className="w-4 h-4" />
                                  Reactivate Clinic
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  openEditModal(clinic);
                                  setShowActionMenu(null);
                                }}
                                className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                              >
                                <Edit className="w-4 h-4" />
                                Edit Information
                              </button>
                              <button
                                onClick={() => {
                                  setClinicToDelete(clinic.id);
                                  setShowDeleteConfirm(true);
                                  setShowActionMenu(null);
                                }}
                                className="w-full flex items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-gray-100"
                              >
                                <X className="w-4 h-4" />
                                Delete Clinic
                              </button>
                            </div>
                        )}
                      </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      {/* Toast */}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && clinicToDelete !== null && (
        <div className="fixed inset-0 bg-gray-900/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4">
            <div className="p-6">
              <h2 className="text-xl font-semibold text-gray-900 text-center">Archive Clinic</h2>
              <p className="text-sm text-gray-600 text-center mt-2">Are you sure you want to archive this clinic? Archived clinics are hidden from lists.</p>
              <div className="flex gap-3 mt-6">
                <button
                  onClick={() => { setShowDeleteConfirm(false); setClinicToDelete(null); }}
                  className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteClinic}
                  className="flex-1 px-4 py-2 bg-yellow-600 text-white rounded-lg hover:bg-yellow-700"
                >
                  Archive
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Clinic Modal */}
      {showCreateModal && createPortal(
        <div className="clinic-application-modal fixed inset-0 z-[100] flex items-center justify-center bg-[#173f40]/60 p-4">
          <div className="flex h-[min(560px,calc(100vh-2rem))] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="relative flex flex-none items-center justify-between overflow-hidden border-b border-[#16837d] bg-[#16837d] px-6 py-5">
              <h2 className="relative text-xl font-bold text-white">New Clinic Application</h2>
              <button
                onClick={() => setShowCreateModal(false)}
                className="relative text-white transition hover:text-[#c9ebe5]"
                aria-label="Close new clinic application"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto bg-[#f7fbfa] px-6 pt-3 pb-5">
              <section>
                <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-[#16837d]">Clinic Information</h3>
                <label className="mb-1.5 block text-sm font-medium text-[#527b79]">Clinic Name <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={createClinicForm.name}
                  onChange={e => setCreateClinicForm(p => ({ ...p, name: e.target.value }))}
                  className="w-full rounded-xl border border-[#b9dcd6] bg-white px-4 py-2.5 text-base text-[#173f40] placeholder:text-[#829e9b] focus:border-[#16837d] focus:outline-none focus:ring-0"
                  placeholder="e.g. Sunrise Veterinary Clinic"
                />
                <label className="mb-1.5 mt-4 block text-sm font-medium text-[#527b79]">Clinic Address <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={createClinicForm.address}
                  onChange={e => setCreateClinicForm(p => ({ ...p, address: e.target.value }))}
                  className="w-full rounded-xl border border-[#b9dcd6] bg-white px-4 py-2.5 text-base text-[#173f40] placeholder:text-[#829e9b] focus:border-[#16837d] focus:outline-none focus:ring-0"
                  placeholder="Street, City, Province"
                />
              </section>

              <section>
                <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-[#16837d]">Applicant Information</h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[#527b79]">Applicant Name <span className="text-red-500">*</span></label>
                    <input
                      type="text"
                      value={createClinicForm.owner}
                      onChange={e => setCreateClinicForm(p => ({ ...p, owner: e.target.value }))}
                      className="w-full rounded-xl border border-[#b9dcd6] bg-white px-4 py-2.5 text-base text-[#173f40] placeholder:text-[#829e9b] focus:border-[#16837d] focus:outline-none focus:ring-0"
                      placeholder="Dr. Full Name"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[#527b79]">Email Address <span className="text-red-500">*</span></label>
                    <input
                      type="email"
                      value={createClinicForm.email}
                      onChange={e => setCreateClinicForm(p => ({ ...p, email: e.target.value }))}
                      className="w-full rounded-xl border border-[#b9dcd6] bg-white px-4 py-2.5 text-base text-[#173f40] placeholder:text-[#829e9b] focus:border-[#16837d] focus:outline-none focus:ring-0"
                      placeholder="owner@clinic.com"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[#527b79]">Phone Number <span className="text-red-500">*</span></label>
                    <input
                      type="text"
                      value={createClinicForm.phone}
                      onChange={e => setCreateClinicForm(p => ({ ...p, phone: e.target.value }))}
                      className="w-full rounded-xl border border-[#b9dcd6] bg-white px-4 py-2.5 text-base text-[#173f40] placeholder:text-[#829e9b] focus:border-[#16837d] focus:outline-none focus:ring-0"
                      placeholder="+63 9XX XXX XXXX"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[#527b79]">Estimated Staff Accounts</label>
                    <input
                      type="number"
                      min="1"
                      value={createClinicForm.staff}
                      onChange={e => setCreateClinicForm(p => ({ ...p, staff: e.target.value }))}
                      className="w-full rounded-xl border border-[#b9dcd6] bg-white px-4 py-2.5 text-base text-[#173f40] placeholder:text-[#829e9b] focus:border-[#16837d] focus:outline-none focus:ring-0"
                      placeholder="e.g. 5"
                    />
                  </div>
                  <label className="block text-sm font-medium text-[#527b79]">Position / Role
                    <select className="mt-1 w-full rounded-xl border border-[#b9dcd6] bg-white px-4 py-2.5 text-[#173f40]"
                      value={createClinicForm.applicantRole} onChange={event => setCreateClinicForm(form => ({ ...form, applicantRole: event.target.value }))}>
                      <option value="">Select position</option><option>Clinic Owner</option><option>Authorized Clinic Representative</option>
                    </select>
                  </label>
                </div>
              </section>

              <section>
                <label className="mb-1.5 block text-sm font-medium text-[#527b79]">Additional Notes</label>
                <textarea
                  rows={3}
                  value={createClinicForm.notes}
                  maxLength={2000}
                  onChange={e => setCreateClinicForm(p => ({ ...p, notes: e.target.value }))}
                  className="w-full resize-none rounded-xl border border-[#b9dcd6] bg-white px-4 py-2.5 text-base text-[#173f40] placeholder:text-[#829e9b] focus:border-[#16837d] focus:outline-none focus:ring-0"
                  placeholder="Any additional information about this clinic..."
                />
              </section>
            </div>

            <div className="flex flex-none items-center gap-4 border-t border-[#c6e5e1] bg-[#e5f4f1] px-6 py-3">
              <button onClick={handleCreateClinic} className="rounded-xl bg-[#16837d] px-5 py-3 text-base font-bold text-white shadow-sm transition hover:bg-[#105f5a]">
                Submit Application
              </button>
              <button onClick={() => setShowCreateModal(false)} className="rounded-xl px-5 py-3 text-base font-semibold text-[#16837d] transition hover:bg-white">
                Cancel
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {viewingClinic && createPortal(
        <ClinicApplicationDetails id={viewingClinic.id} name={viewingClinic.name} submitted={viewingClinic.registrationDate}
          onClose={() => setViewingClinic(null)} onUpdated={(status, application, clinicStatus) => setClinics(current => current.map(clinic =>
            clinic.id === viewingClinic.id ? { ...clinic, application: { ...application, status }, ownerEmail: application.ownerEmail,
              status: Object.prototype.hasOwnProperty.call(statusColors, clinicStatus) ? clinicStatus as ClinicStatus : clinic.status } : clinic))} />,
        document.body,
      )}

      {/* Edit Information Modal */}
      {editingClinic && (
        <div className="fixed inset-0 bg-gray-900/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-100 rounded-lg">
                  <Edit className="w-5 h-5 text-blue-600" />
                </div>
                <h2 className="text-lg font-semibold text-gray-900">Edit Clinic Information</h2>
              </div>
              <button onClick={() => setEditingClinic(null)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Clinic Name</label>
                <div className="relative">
                  <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="text"
                    value={editForm.name}
                    onChange={e => setEditForm(p => ({ ...p, name: e.target.value }))}
                    className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Clinic Owner</label>
                <div className="relative">
                  <Users className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="text"
                    value={editForm.owner}
                    onChange={e => setEditForm(p => ({ ...p, owner: e.target.value }))}
                    className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Email Address</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="email"
                    value={editForm.email}
                    onChange={e => setEditForm(p => ({ ...p, email: e.target.value }))}
                    className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Phone Number</label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="text"
                    value={editForm.phone}
                    onChange={e => setEditForm(p => ({ ...p, phone: e.target.value }))}
                    className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Address</label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-3 w-4 h-4 text-gray-400" />
                  <textarea
                    rows={2}
                    value={editForm.address}
                    onChange={e => setEditForm(p => ({ ...p, address: e.target.value }))}
                    className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                  />
                </div>
              </div>
            </div>
            <div className="flex gap-3 px-6 pb-6">
              <button
                onClick={() => setEditingClinic(null)}
                className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 text-sm"
              >
                Cancel
              </button>
              <button
                onClick={saveEdit}
                className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Suspend Modal */}
      {showSuspendModal && (
        <div className="fixed inset-0 bg-gray-900/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4">
            <div className="p-6">
              <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mx-auto">
                <Pause className="w-6 h-6 text-red-600" />
              </div>
              <h2 className="text-xl font-semibold text-gray-900 text-center mt-4">
                Suspend Clinic
              </h2>
              <p className="text-sm text-gray-600 text-center mt-2">
                Are you sure you want to suspend this clinic? They will lose
                access to the platform immediately.
              </p>
              <div className="mt-4">
                <label htmlFor="clinic-management-suspension-reason" className="block text-sm font-medium text-gray-700 mb-2">
                  Reason for suspension
                </label>
                <textarea
                  id="clinic-management-suspension-reason"
                  required
                  maxLength={2000}
                  value={suspensionReason}
                  onChange={event => setSuspensionReason(event.target.value)}
                  disabled={suspending}
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                  placeholder="Enter reason..."
                />
              </div>
              <div className="flex gap-3 mt-6">
                <button
                  onClick={() => setShowSuspendModal(false)}
                  disabled={suspending}
                  className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSuspend}
                  disabled={suspending || !suspensionReason.trim()}
                  className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50"
                >
                  {suspending ? 'Suspending…' : 'Suspend'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
