import {
  Building2,
  Users,
  UserCheck,
  Clock,
  CheckCircle,
  AlertCircle,
  ChevronRight,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDemoRequestFeed } from '../../../utils/useDemoRequestFeed';

type RecentApplication = {
  id: string;
  name: string;
  owner: string;
  staffCount: string;
  date: string;
  status: string;
};

type DemoRequestSummary = {
  total: number;
  uncontacted: number;
  recent: { id: number; clinic_name: string; status: string }[];
};

export function Dashboard() {
  const navigate = useNavigate();
  const [clinicSummary, setClinicSummary] = useState({
    totalRegisteredClinics: 0,
    newClinicsLast30Days: 0,
    activeClinics: 0,
    pendingApprovals: 0,
    suspendedClinics: 0,
  });
  const [roleCounts, setRoleCounts] = useState({
    doctors: 0,
    newDoctorsLast30Days: 0,
    receptionists: 0,
    newReceptionistsLast30Days: 0,
    totalUsers: 0,
    newUsersLast30Days: 0,
  });
  const [recentApplications, setRecentApplications] = useState<RecentApplication[]>([]);
  const { data: demoRequests, error: demoRequestsError } = useDemoRequestFeed<DemoRequestSummary>('/api/dashboard/demo-requests');

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        const token = localStorage.getItem('vetintel_token');
        const response = await fetch('/api/dashboard/stats', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!response.ok) throw new Error('Failed to load dashboard stats');
        const data = await response.json();
        setClinicSummary(data.clinicSummary || {});
        setRoleCounts(data.roleCounts || {});
      } catch (error) {
        console.error(error);
      }
    };

    fetchDashboardData();
  }, []);

  useEffect(() => {
  const loadRecentApplications = async () => {
    try {
      const token = localStorage.getItem('vetintel_token');

      const response = await fetch('/api/dashboard/clinic-applications', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });

      if (!response.ok) {
        throw new Error('Failed to load recent clinic applications');
      }

      const data = await response.json();

      setRecentApplications(
        (data.applications || []).map((application: any) => ({
          id: String(application.id),
          name: application.name || 'Not provided',
          owner: application.owner || 'Not provided',
          staffCount: String(application.staff_count ?? 'Not provided'),
          date: application.created_at
            ? new Date(application.created_at).toLocaleDateString()
            : 'Not provided',
          status: ({ active: 'Approved', approved: 'Approved', pending_activation: 'Approved', suspended: 'Approved',
            under_review: 'Under Review', needs_information: 'Needs Information', rejected: 'Rejected' } as Record<string, string>)[application.status] || 'Pending',
        }))
      );
    } catch (error) {
      console.error('Failed to fetch recent clinic applications', error);
    }
  };

  loadRecentApplications();
}, []);

  const formatNewMetric = (count: number, unit: string) => {
    if (count === 0) return `No new ${unit} this month`;
    return `+${count} new ${unit} this month`;
  };

  const statusCards = [
    {
      label: 'Total Registered Clinics',
      value: clinicSummary.totalRegisteredClinics,
      icon: Building2,
      color: 'bg-slate-100 text-slate-900',
      delta: formatNewMetric(clinicSummary.newClinicsLast30Days, 'clinics'),
      deltaColor: clinicSummary.newClinicsLast30Days > 0 ? 'text-emerald-600' : 'text-slate-500',
    },
    {
      label: 'Active Clinics',
      value: clinicSummary.activeClinics,
      icon: CheckCircle,
      color: 'bg-emerald-100 text-emerald-700',
      delta: 'Current active clinic count',
      deltaColor: 'text-slate-500',
    },
    {
      label: 'Pending Approvals',
      value: clinicSummary.pendingApprovals,
      icon: Clock,
      color: 'bg-amber-100 text-amber-700',
      delta: 'As of today',
      deltaColor: 'text-slate-500',
    },
    {
      label: 'Suspended Clinics',
      value: clinicSummary.suspendedClinics,
      icon: AlertCircle,
      color: 'bg-red-100 text-red-700',
      delta: 'As of today',
      deltaColor: 'text-slate-500',
    },
  ];

  const summaryCards = [
    {
      label: 'Total Doctors',
      value: roleCounts.doctors,
      icon: UserCheck,
      color: 'bg-violet-100 text-violet-700',
      delta: formatNewMetric(roleCounts.newDoctorsLast30Days, 'doctors'),
      deltaColor: roleCounts.newDoctorsLast30Days > 0 ? 'text-emerald-600' : 'text-slate-500',
    },
    {
      label: 'Total Receptionists',
      value: roleCounts.receptionists,
      icon: Users,
      color: 'bg-indigo-100 text-indigo-700',
      delta: formatNewMetric(roleCounts.newReceptionistsLast30Days, 'receptionists'),
      deltaColor: roleCounts.newReceptionistsLast30Days > 0 ? 'text-emerald-600' : 'text-slate-500',
    },
    {
      label: 'Total Platform Users',
      value: roleCounts.totalUsers,
      icon: Building2,
      color: 'bg-cyan-100 text-cyan-700',
      delta: formatNewMetric(roleCounts.newUsersLast30Days, 'users'),
      deltaColor: roleCounts.newUsersLast30Days > 0 ? 'text-emerald-600' : 'text-slate-500',
    },
  ];

  const statusClass = (status: string) => status === 'Approved' ? 'bg-[#d8f7e9] text-[#078c63]' : status === 'Under Review' ? 'bg-[#dff2fc] text-[#16759f]' : status === 'Needs Information' ? 'bg-[#eee8ff] text-[#7044b6]' : 'bg-[#fff1c9] text-[#c98200]';

  return (
    <div className="p-5 space-y-5 bg-[#f7fbfa] min-h-full">
      <div className="relative isolate grid grid-cols-1 overflow-hidden rounded-xl border border-[#c6e5e1] bg-gradient-to-br from-white via-[#f5fbfa] to-[#e2f4f1] sm:grid-cols-2 xl:grid-cols-4">
        <div aria-hidden="true" className="pointer-events-none absolute bottom-0 right-0 z-0 h-[70%] w-[22%] rounded-tl-[100%] bg-[#c9ebe5]" />
        {[
          { label: 'Total Registered Clinics', value: clinicSummary.totalRegisteredClinics, delta: `+${clinicSummary.newClinicsLast30Days} this month` },
          { label: 'Active Clinics', value: clinicSummary.activeClinics, delta: '+5 this week' },
          { label: 'Pending Applications', value: clinicSummary.pendingApprovals, delta: '3 urgent' },
          { label: 'Demo Requests', value: demoRequests?.total ?? '—', delta: demoRequests ? `${demoRequests.uncontacted} uncontacted` : '' },
        ].map(metric => (
          <div key={metric.label} className="group relative z-10 min-w-0 border-b border-[#c6e5e1] px-4 py-4 last:border-b-0 sm:px-5 xl:border-b-0">
            <p className="text-sm text-[#527b79]">{metric.label}</p>
            <p className="mt-1 text-3xl font-semibold leading-tight text-[#173f40]">{metric.value}</p>
            <p className="mt-1 text-xs text-[#16837d]">{metric.delta}</p>
            <span aria-hidden="true" className="absolute right-0 top-6 bottom-6 hidden w-px bg-[#c6e5e1] group-last:invisible xl:block" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1.8fr_1fr] gap-3">
        <div className="overflow-hidden rounded-xl border border-[#c6e5e1] bg-white shadow-none">
          <div className="flex items-center justify-between border-b border-[#16837d] bg-[#16837d] px-4 py-3">
            <h2 className="text-base font-semibold text-white">Recent Clinic Applications</h2>
            <button onClick={() => navigate('/clinics')} className="text-sm font-semibold text-white transition hover:text-[#c9ebe5]">View all</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#e5f4f1]">
                <tr>{['Clinic Name', 'Owner', 'Staff Req.', 'Submitted', 'Status'].map((heading) => <th className="px-3 py-2.5 text-xs font-semibold text-[#315f5e]" key={heading}>{heading}</th>)}</tr>
              </thead>
              <tbody>
                {recentApplications.map((row) => (
                  <tr className="border-t border-[#e1efed] transition-colors hover:bg-[#f4faf9]" key={row.id}>
                    <td className="px-3 py-2.5 text-sm font-medium text-[#172b24]">{row.name}</td>
                    <td className="px-3 py-2.5 text-sm text-[#40594f]">{row.owner}</td>
                    <td className="px-3 py-2.5 text-sm text-[#40594f]">{row.staffCount}</td>
                    <td className="px-3 py-2.5 text-sm text-[#40594f]">{row.date}</td>
                    <td className="px-3 py-2.5 text-sm">
                      <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(row.status)}`}>{row.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <section aria-labelledby="dashboard-demo-requests" className="overflow-hidden rounded-xl border border-[#c6e5e1] bg-white">
          <div className="flex items-center justify-between border-b border-[#16837d] bg-[#16837d] px-4 py-3">
            <h2 id="dashboard-demo-requests" className="text-base font-semibold text-white">New Demo Requests</h2>
            <Link to="/demo-requests" aria-label="View all demo requests" className="rounded-sm text-sm font-semibold text-white hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">View all</Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#e5f4f1]">
                <tr>
                  {['Clinic Name', 'Status'].map(heading => <th scope="col" className="px-3 py-2.5 text-xs font-semibold text-[#315f5e]" key={heading}>{heading}</th>)}
                  <th scope="col" className="w-12"><span className="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody>
                {demoRequests?.recent.map(request => (
                  <tr className="relative border-t border-[#e1efed] hover:bg-[#f4faf9] focus-within:bg-[#f4faf9]" key={request.id}>
                    <th scope="row" className="break-words px-3 py-2.5 text-sm font-semibold text-[#173f40]">{request.clinic_name}</th>
                    <td className="px-3 py-2.5">
                      <span className="inline-flex whitespace-nowrap rounded-full bg-[#e5f4f1] px-2.5 py-1 text-xs font-semibold text-[#105f5a]">{request.status}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Link
                        to={`/demo-requests?request=${request.id}`}
                        aria-label={`View demo request for ${request.clinic_name}`}
                        className="inline-flex items-center text-[#16837d] after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-offset-[-2px] focus-visible:after:outline-[#16837d]"
                      ><ChevronRight className="h-4 w-4" aria-hidden="true" /></Link>
                    </td>
                  </tr>
                ))}
                {!demoRequests?.recent.length && (
                  <tr className="border-t border-[#e1efed]">
                    <td colSpan={3} className="px-4 py-5 text-sm text-[#40594f]">
                      <span role="status">{demoRequestsError ? 'Demo requests could not be loaded.' : demoRequests ? 'No demo requests yet.' : 'Loading demo requests…'}</span>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="hidden">
        {statusCards.map((card) => <span key={card.label}>{card.value}</span>)}
        {summaryCards.map((card) => <span key={card.label}>{card.value}</span>)}
      </div>
    </div>
  );
}
