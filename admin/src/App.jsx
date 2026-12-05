import { apiFetch as fetch, clearApiCache } from './utils/apiFetch.js';
import { clearPageState } from './utils/pageStateStore.js';
import { watchClinicEvents } from './utils/clinicEvents';
import { useEffect, useState } from 'react';
import './styles/global.css';
import './styles/doctorTheme.css';
import Sidebar from './components/Sidebar';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import DiseaseMonitoringPage from './pages/DiseaseMonitoringPage';
import ClinicLayout from './pages/clinic/ClinicLayout';
import MySchedulePage from './pages/MySchedulePage';
import PatientIntakesPage from './pages/PatientIntakesPage';
import PatientRecordsPage from './pages/PatientRecordsPage';
import PlaceholderPage from './pages/PlaceholderPage';
import PatientQueuePage from './pages/receptionist/PatientQueuePage';
import AppointmentManagementPage from './pages/receptionist/AppointmentManagementPage';
import PatientRegistrationPage from './pages/receptionist/PatientRegistrationPage';
import BillingPage from './pages/receptionist/BillingPage';
import ClientManagementPage from './pages/receptionist/ClientManagementPage';
import RemindersPage from './pages/receptionist/RemindersPage';
import { RiskMonitoringPage } from './pages/RiskMonitoringPage';
import SettingsPage from './pages/SettingsPage';
import { ReportsPage } from './pages/ReportsPage';
import ClinicOverviewPage from './pages/ClinicOverviewPage';
import RolesPermissionsPage from './pages/RolesPermissionsPage';
import FinancialMonitoringPage from './pages/FinancialMonitoringPage';
import PaymentQrSettings from './pages/PaymentQrSettings';
import GlobalSelectMenus from './components/GlobalSelectMenus';
import AuditTrailPage from './pages/AuditTrailPage';
import ServicesManagementPage from './pages/ServicesManagementPage';
import SharedInboxPage from './pages/SharedInboxPage';
import { Icons } from './icons';
import { canViewFeature } from './utils/permissionUtils';
import './styles/ownerTables.css';
import './styles/ownerPageHeaders.css';

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
import { subscribeToNotifications } from './utils/notifications';

const DEDICATED = [
  'payment-qr-settings',
  'dashboard',
  'disease',
  'clinic',
  'schedule',
  'patient-intakes',
  'patient-queue',
  'appointments',
  'patient-registration',
  'patient-records',
  'billing',
  'client-mgmt',
  'reminders',
  'risk',
  'settings',
  'reports',
  'clinics',
  'roles',
  'financial',
  'inventory',
  'services',
  'audit',
  'inbox',
];

const PAGE_FEATURE_MAP = {
  dashboard: 'Intelligence Dashboard',
  disease: 'Disease Monitoring',
  clinic: 'Local Clinic Records',
  schedule: 'My Schedule',
  'patient-intakes': 'Patient Intakes',
  'patient-queue': 'Patient Queue',
  appointments: 'Appointment Management',
  'patient-registration': 'New Patient Registration',
  'patient-records': 'Patient Records',
  billing: 'Billing & Payments',
  'client-mgmt': 'Client Management',
  reminders: 'Due Dates & Reminders',
  risk: 'Risk Monitoring',
  reports: 'Reports',
  clinics: 'Clinic Overview',
  roles: 'Roles & Permissions',
  financial: 'Financial Monitoring',
  inventory: 'Inventory Management',
  services: 'Services Management',
  audit: 'Audit Trail',
  inbox: 'Shared Inbox',
};

const normalizeRoleName = (role) =>
  String(role || '').trim().toLowerCase().replace(/[-\s]+/g, '_');

const isDoctorRole = (role) => ['doctor', 'assistant_doctor', 'veterinarian'].includes(normalizeRoleName(role));

const getFirstAllowedPage = (permissions, role) => {
  const allPages = Object.keys(PAGE_FEATURE_MAP);
  if(isDoctorRole(role)&&canViewFeature(permissions,role,'My Schedule'))return 'schedule';
  if(canViewFeature(permissions,role,'Appointment Management'))return 'appointments';



  for (const page of allPages) {
    const feature = PAGE_FEATURE_MAP[page];

    if (feature && canAccessPage(page, permissions, role)) {
      return page;
    }
  }

  return 'settings';
};

const canAccessPage = (pageKey, permissions, role) => {
  if (pageKey === 'settings') return true;
  if (pageKey === 'payment-qr-settings') return ['owner', 'clinic_owner'].includes(normalizeRoleName(role));
  if(['schedule','patient-intakes','patient-records','reminders'].includes(pageKey)&&!isDoctorRole(role)&&normalizeRoleName(role)!=='super_admin')return false;
  const feature = PAGE_FEATURE_MAP[pageKey];
  return feature ? canViewFeature(permissions, role, feature) : false;
};

const loadRolePermissions = async (roleName,token) => {
  if(!roleName||!token)return null;
  const response=await fetch(`${API_URL}/me`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store'});
  if(!response.ok)return null;
  return (await response.json()).permissions||{};
};
export default function App() {
  const [user, setUser] = useState(null);
  useEffect(() => { if (user?.token && user?.clinic_id) return watchClinicEvents(user); return undefined; }, [user?.token, user?.clinic_id]);
  const [page, setPage] = useState('dashboard');
  const [monitoringFilters, setMonitoringFilters] = useState({});
  const [generatedReports, setGeneratedReports] = useState([]);
  const navigateSurveillance = (nextPage, filters) => { if (filters) setMonitoringFilters(filters); setPage(nextPage); };
  const [clinicInitialTab, setClinicInitialTab] = useState('dashboard');
  const [clinicInitialInvoiceId, setClinicInitialInvoiceId] = useState(null);
  const [inboxPatientRequest, setInboxPatientRequest] = useState(null);
  const [inboxConversationRequest, setInboxConversationRequest] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => (
    typeof window !== 'undefined' && window.innerWidth <= 900
  ));
  const [permissionsLoaded, setPermissionsLoaded] = useState(false);
  const [toast, setToast] = useState(null);
  const permissionToken=user?.token;
  useEffect(()=>{
    if(!permissionToken)return undefined;
    const storage = sessionStorage.getItem('vetintel_token') === permissionToken ? sessionStorage : localStorage;
    const controller=new AbortController();
    const refresh=async()=>{
      if(document.hidden)return;
      try{
        const response=await fetch(`${API_URL}/me`,{headers:{Authorization:`Bearer ${permissionToken}`},signal:controller.signal,cache:'no-store'});
        if (!response.ok) {
          if (response.status === 401 && storage.getItem('vetintel_token') === permissionToken) {
            storage.removeItem('vetintel_token');
            storage.removeItem('vetintel_user');
            setUser(current => current?.token === permissionToken ? null : current);
          }
          return;
        }
        const me=await response.json();
        if(controller.signal.aborted)return;
        setUser(current=>{
          if(!current||current.token!==permissionToken)return current;
          if(JSON.stringify(current.permissions)===JSON.stringify(me.permissions)&&current.role===me.role)return current;
          clearApiCache();
          clearPageState();
          const next={...current,...me};storage.setItem('vetintel_user',JSON.stringify(next));return next;
        });
        setPage(current=>canAccessPage(current,me.permissions,me.role)?current:getFirstAllowedPage(me.permissions,me.role));
      }catch{/* Retry on the next refresh. */}
    };
    const timer=window.setInterval(refresh,15000);
    window.addEventListener('focus',refresh);
    window.addEventListener('vetintel:permissions-updated',refresh);
    return()=>{controller.abort();window.clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('vetintel:permissions-updated',refresh);};
  },[permissionToken]);

  useEffect(() => subscribeToNotifications(setToast), []);
  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const demoOwnerId = ['clinic_owner', 'owner'].includes(normalizeRoleName(user?.role)) ? user?.id : null;
  const demoClinicId = user?.clinic_id;
  useEffect(() => {
    if (!demoOwnerId || !demoClinicId || !permissionToken || !permissionsLoaded) return undefined;

    const controller = new AbortController();
    const storageKey = `vetintel_demo_popups_${demoClinicId}_${demoOwnerId}`;
    const shown = new Set();
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
      if (Array.isArray(saved)) saved.forEach(id => shown.add(id));
    } catch { /* The popup can still be shown without browser storage. */ }

    const loadDemoSchedules = async () => {
      if (document.hidden) return;
      try {
        const response = await fetch(`${API_URL}/notifications?type=demo_schedule`, {
          headers: { Authorization: `Bearer ${permissionToken}` },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) return;
        const schedules = await response.json();
        if (controller.signal.aborted || document.hidden) return;
        const fresh = schedules.filter(schedule => !shown.has(schedule.id));
        if (!fresh.length) return;
        fresh.forEach(schedule => shown.add(schedule.id));
        try { sessionStorage.setItem(storageKey, JSON.stringify([...shown].slice(-50))); } catch { /* Keep deduplication in memory. */ }
        setToast(fresh.length === 1 ? fresh[0] : {
          title: 'VetIntel Demos Scheduled',
          text: `You have ${fresh.length} new demo schedules. Open Notifications to see the details.`,
        });
      } catch { /* Retry on the next refresh. */ }
    };

    loadDemoSchedules();
    const timer = window.setInterval(loadDemoSchedules, 30_000);
    window.addEventListener('vetintel:demo-schedule', loadDemoSchedules);
    document.addEventListener('visibilitychange', loadDemoSchedules);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('vetintel:demo-schedule', loadDemoSchedules);
      document.removeEventListener('visibilitychange', loadDemoSchedules);
    };
  }, [demoOwnerId, demoClinicId, permissionToken, permissionsLoaded]);

  useEffect(() => {
    if (page !== 'clinic') {
      setClinicInitialTab('dashboard');
      setClinicInitialInvoiceId(null);
    }
  }, [page]);

  useEffect(() => {
    const toggleSidebar = () => setSidebarCollapsed(current => !current);
    window.addEventListener('vetintel-toggle-sidebar', toggleSidebar);
    return () => window.removeEventListener('vetintel-toggle-sidebar', toggleSidebar);
  }, []);

  useEffect(() => {
    if (page !== 'patient-records') setInboxPatientRequest(null);
  }, [page]);

  useEffect(() => {
    const storage = sessionStorage.getItem('vetintel_token') ? sessionStorage : localStorage;
    const token = storage.getItem('vetintel_token');

    if (!token) {
      return;
    }

    const storedUser = storage.getItem('vetintel_user');

    if (storedUser) {
      try {
        JSON.parse(storedUser);
      } catch {
        storage.removeItem('vetintel_user');
        storage.removeItem('vetintel_token');
        return;
      }
    }

    fetch(`${API_URL}/me`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Unauthorized');
        return response.json();
      })
      .then((me) => {
        const userWithToken = { ...me, token };

        setUser(userWithToken);
        setPermissionsLoaded(false);

        if (me.role) {
          loadRolePermissions(me.role, token)
            .then((permissions) => {
              if (permissions) {
                const updated = { ...userWithToken, permissions };

                setUser(updated);
                storage.setItem('vetintel_user', JSON.stringify(updated));
                setPage(getFirstAllowedPage(permissions, me.role));
              }

              setPermissionsLoaded(true);
            })
            .catch(() => {
              setPermissionsLoaded(true);
            });
        } else {
          setPermissionsLoaded(true);
          storage.setItem('vetintel_user', JSON.stringify(me));
        }
      })
      .catch(() => {
        storage.removeItem('vetintel_user');
        storage.removeItem('vetintel_token');
        setUser(null);
        setPermissionsLoaded(true);
      });
  }, []);

  function handleLogin(userData, rememberMe) {
    clearApiCache();
    clearPageState();
    setMonitoringFilters({});
    setGeneratedReports([]);
    const { token, ...rest } = userData;
    const userWithToken = { ...rest, token };

    const storage = rememberMe ? localStorage : sessionStorage;
    const otherStorage = rememberMe ? sessionStorage : localStorage;
    otherStorage.removeItem('vetintel_token');
    otherStorage.removeItem('vetintel_user');
    storage.setItem('vetintel_token', token);
    storage.setItem('vetintel_user', JSON.stringify(rest));

    setUser(userWithToken);
    setPermissionsLoaded(false);
    setPage('dashboard');

    if (rest.role) {
      loadRolePermissions(rest.role, token)
        .then((permissions) => {
          if (permissions) {
            const updated = { ...userWithToken, permissions };

            setUser(updated);
            storage.setItem('vetintel_user', JSON.stringify(updated));
            setPage(getFirstAllowedPage(permissions, rest.role));
          }

          setPermissionsLoaded(true);
        })
        .catch(() => {
          setPermissionsLoaded(true);
        });
    } else {
      setPermissionsLoaded(true);
    }
  }

  async function handleLogout() {
    if (user?.token) {
      const apiUrl=(import.meta.env.VITE_API_URL||'http://localhost:3000/api').replace(/\/+$/,'');
      const controller=new AbortController();
      const timer=window.setTimeout(()=>controller.abort(),1500);
      try { await fetch(`${apiUrl}/session/logout`,{method:'POST',headers:{Authorization:`Bearer ${user.token}`},signal:controller.signal}); } catch {} finally { window.clearTimeout(timer); }
    }
    clearApiCache();
    clearPageState();
    setMonitoringFilters({});
    setGeneratedReports([]);
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch {
      // Ignore unavailable storage.
    }

    setUser(null);
    setPage('dashboard');

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => registrations.forEach((registration) => registration.unregister()))
        .catch(() => {});
    }

    try {
      window.location.replace(window.location.origin + window.location.pathname);
    } catch {
      window.location.reload();
    }
  }

  const role = normalizeRoleName(user?.role);
  const ownerContent = ['owner', 'clinic_owner'].includes(role);
  const doctorContent = isDoctorRole(role);
  const staffContent = doctorContent || role === 'receptionist';
  const clinicThemeActive = ownerContent || staffContent;
  useEffect(() => {
    document.body.classList.toggle('clinic-theme-active', clinicThemeActive);
    return () => document.body.classList.remove('clinic-theme-active');
  }, [clinicThemeActive]);

  if (!user) {
    return <LoginPage onLogin={handleLogin} />;
  }

  if (!permissionsLoaded) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100vh',
          color: '#64748b',
        }}
      >
        Loading permissions…
      </div>
    );
  }

  const currentPage = canAccessPage(page, user.permissions || null, user.role)
    ? page
    : getFirstAllowedPage(user.permissions || null, user.role);

  if (currentPage !== page) {
    setPage(currentPage);
  }

  return (
    <div style={{ position: 'fixed', inset: 0, display: 'flex', overflow: 'hidden' }}>
      <GlobalSelectMenus />
      <Sidebar
        active={page}
        setPage={setPage}
        user={user}
        onLogout={handleLogout}
        collapsed={sidebarCollapsed}
        onNavigate={() => {
          if (typeof window !== 'undefined' && window.innerWidth <= 900) setSidebarCollapsed(true);
        }}
      />

      <main key={JSON.stringify([page, user.token, user.id, user.clinic_id, user.role, user.permissions])} className={`admin-content ${ownerContent ? 'owner-content' : ''} ${doctorContent ? 'doctor-content' : ''} ${staffContent ? 'staff-content' : ''} ${clinicThemeActive ? 'clinic-theme-content themed-page-headers' : ''} ${page === 'inbox' ? 'inbox-content' : ''} ${page === 'clinics' ? 'owner-overview-content' : ''}`}>
        {page === 'dashboard' && <DashboardPage user={user} initialFilters={monitoringFilters} onFiltersChange={setMonitoringFilters} onNavigate={navigateSurveillance} />}
        {page === 'disease' && <DiseaseMonitoringPage user={user} initialFilters={monitoringFilters} onFiltersChange={setMonitoringFilters} onNavigate={navigateSurveillance} />}
        {page === 'clinic' && <ClinicLayout user={user} initialTab={clinicInitialTab} initialInvoiceId={clinicInitialInvoiceId} onNavigate={(nextPage, context) => { if (nextPage === 'patient-records') setInboxPatientRequest(context); if (nextPage === 'clinic') { setClinicInitialTab(context?.tab || 'dashboard'); setClinicInitialInvoiceId(context?.invoiceId || null); } setPage(nextPage); }} />}
        {page === 'schedule' && <MySchedulePage user={user} />}
        {page === 'patient-intakes' && <PatientIntakesPage user={user} />}

        {page === 'patient-queue' && <PatientQueuePage user={user} />}
        {page === 'appointments' && <AppointmentManagementPage user={user} />}
        {page === 'patient-registration' && <PatientRegistrationPage user={user} />}
        {page === 'billing' && <BillingPage user={user} />}
        {page === 'client-mgmt' && <ClientManagementPage user={user} />}
        {page === 'reminders' && <RemindersPage user={user} onNavigate={(nextPage, context) => { if (nextPage === 'patient-records') setInboxPatientRequest(context); setPage(nextPage); }} />}
        {page === 'patient-records' && <PatientRecordsPage
          user={user}
          onNavigate={(nextPage, conversation) => {
            if (nextPage === 'inbox') setInboxConversationRequest(conversation);
            if (nextPage === 'clinic') {
              setClinicInitialTab(conversation?.tab || 'dashboard');
              setClinicInitialInvoiceId(conversation?.invoiceId || null);
            }
            setPage(nextPage);
          }}
          initialPatient={inboxPatientRequest}
        />}

        {page === 'risk' && <RiskMonitoringPage user={user} initialFilters={monitoringFilters} onFiltersChange={setMonitoringFilters} onNavigate={navigateSurveillance} />}
        {page === 'settings' && <SettingsPage user={user} onUserChange={setUser} />}
        {page === 'reports' && <ReportsPage user={user} initialFilters={monitoringFilters} generatedReports={generatedReports} onReportsChange={setGeneratedReports} />}

        {page === 'clinics' && <ClinicOverviewPage user={user} onNavigate={setPage} />}
        {page === 'roles' && <RolesPermissionsPage user={user} />}
        {page === 'financial' && <FinancialMonitoringPage user={user} onNavigate={setPage} />}
        {page === 'payment-qr-settings' && <PaymentQrSettings user={user} standalone onNavigate={setPage} />}
        {['services', 'inventory'].includes(page) && (
          <ServicesManagementPage
            user={user}
            initialTab={page === 'inventory' ? 'inventory' : 'services'}
            setPage={setPage}
          />
        )}
        {page === 'audit' && <AuditTrailPage user={user} />}
        {page === 'inbox' && <SharedInboxPage
          user={user}
          initialConversationRequest={inboxConversationRequest}
          onNavigate={(nextPage, patient) => {
            if (nextPage === 'patient-records') setInboxPatientRequest(patient);
            setPage(nextPage);
          }}
        />}

        {!DEDICATED.includes(page) && <PlaceholderPage user={user} />}
      </main>
      {toast && (
        <div role="status" aria-live="polite" style={{
          position: 'fixed', top: 24, right: 24, zIndex: 2000, display: 'flex',
          alignItems: 'center', gap: 10, minWidth: 300, maxWidth: 420, padding: '16px 18px',
          background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10,
          boxShadow: '0 8px 24px rgba(15,23,42,.14)', color: '#111827',
        }}>
          <span style={{ width: 17, height: 17, display: 'flex', color: '#111827' }}>{Icons.check}</span>
          <div>
            <strong style={{ display: 'block', fontSize: '.86rem' }}>{toast.title}</strong>
            {toast.text && <span style={{ display: 'block', marginTop: 3, color: '#475569', fontSize: '.78rem' }}>{toast.text}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
