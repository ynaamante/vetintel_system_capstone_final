import { useState, useRef, useEffect } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Building2,
  Users,
  Shield,
  FileText,
  Settings,
  Video,
  Inbox,
  Bell,
  ChevronLeft,
  X,
  LogOut,
  CheckCheck,
  Trash2,
  AlertCircle,
  UserPlus,
  ShieldAlert,
  Info,
} from 'lucide-react';
import { isSystemAdmin } from '../../utils/permissionUtils';
import sidebarLogo from '../../../../admin/public/images/vetintel-sidebar-logo.png';
import './DashboardSidebar.css';

type Notification = {
  id: number;
  type: 'alert' | 'user' | 'security' | 'info';
  title: string;
  message: string;
  time: string;
  read: boolean;
};

// TODO: Fetch from /api/notifications or WebSocket for real-time updates
const initialNotifications: Notification[] = [];

const notificationIcons: Record<Notification['type'], React.ReactNode> = {
  alert: <AlertCircle className="w-5 h-5 text-yellow-500" />,
  user: <UserPlus className="w-5 h-5 text-blue-500" />,
  security: <ShieldAlert className="w-5 h-5 text-red-500" />,
  info: <Info className="w-5 h-5 text-gray-400" />,
};

const navigation = [
  { name: 'Dashboard', path: '/', icon: LayoutDashboard },
  { name: 'Clinic Applications', path: '/clinics', icon: Building2 },
  { name: 'Active Clinics', path: '/active-clinics', icon: Building2 },
  { name: 'Demo Requests', path: '/demo-requests', icon: Video },
  { name: 'Audit Trail', path: '/audit', icon: FileText },
];
const mobileSidebarQuery = '(max-width: 900px)';

export function DashboardLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const isSettingsActive = location.pathname.startsWith('/settings');
  const isInboxActive = location.pathname.startsWith('/inbox');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia(mobileSidebarQuery).matches
  ));
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>(initialNotifications);
  const [activeFilter, setActiveFilter] = useState<'all' | 'unread'>('all');
  const [user, setUser] = useState<{ name: string; email: string; role: string; avatar?: string } | null>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const media = window.matchMedia(mobileSidebarQuery);
    const updateSidebar = () => setSidebarCollapsed(media.matches);
    media.addEventListener('change', updateSidebar);
    return () => media.removeEventListener('change', updateSidebar);
  }, []);

  const closeMobileSidebar = () => {
    if (window.matchMedia(mobileSidebarQuery).matches) setSidebarCollapsed(true);
  };

  useEffect(() => {
    const token = localStorage.getItem('vetintel_token');
    if (!token) {
      navigate('/login');
      return;
    }

    const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
    fetch(`${API_URL}/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(res => {
        if (!res.ok) throw new Error('Unauthorized');
        return res.json();
      })
      .then(data => {
        if (!isSystemAdmin(data.role)) {
          throw new Error('Unauthorized');
        }
        let storedUser: { avatar?: string; name?: string; email?: string } = {};
        try {
          storedUser = JSON.parse(localStorage.getItem('vetintel_user') || '{}');
        } catch {
          storedUser = {};
        }
        setUser({ ...data, ...storedUser });
      })
      .catch(() => {
        localStorage.removeItem('vetintel_token');
        localStorage.removeItem('vetintel_user');
        navigate('/login');
      });
  }, [navigate]);

  useEffect(() => {
    const refreshUser = () => {
      try {
        const stored = JSON.parse(localStorage.getItem('vetintel_user') || 'null');
        if (stored) setUser(prev => ({ ...prev, ...stored }));
      } catch {
        // Keep the authenticated API user when local profile data is unavailable.
      }
    };
    window.addEventListener('vetintel-user-updated', refreshUser);
    return () => window.removeEventListener('vetintel-user-updated', refreshUser);
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setShowNotifications(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const unreadCount = notifications.filter(n => !n.read).length;

  const markAllRead = () =>
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));

  const markRead = (id: number) =>
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));

  const deleteNotification = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setNotifications(prev => prev.filter(n => n.id !== id));
  };

  const visibleNotifications = activeFilter === 'unread'
    ? notifications.filter(n => !n.read)
    : notifications;

  const handleLogout = () => {
    localStorage.clear();
    sessionStorage.clear();
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations()
        .then(regs => regs.forEach(r => r.unregister()))
        .catch(() => {});
    }
    navigate('/login');
  };

  if (!user) {
    return <div className="flex items-center justify-center h-screen">Loading...</div>;
  }

  const initials = (user.name || 'SA')
    .split(' ')
    .map(n => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
  const activeNavigation = navigation.find(item =>
    item.path === '/' ? location.pathname === '/' : location.pathname.startsWith(item.path),
  );
  const pageTitle = location.pathname === '/' ? 'Dashboard Overview'
    : isInboxActive ? 'Inbox'
    : isSettingsActive ? 'Settings'
    : activeNavigation?.name || 'Super Admin Portal';

  return (
    <div className="flex h-screen bg-[#f7fbfa] text-[#174b4c]">
      {!sidebarCollapsed && (
        <div className="super-admin-sidebar-backdrop" onClick={closeMobileSidebar} aria-hidden="true" />
      )}

      <aside
        className={`super-admin-sidebar${sidebarCollapsed ? ' is-collapsed' : ''}`}
        aria-label="Super Admin sidebar"
        onKeyDown={event => { if (event.key === 'Escape') closeMobileSidebar(); }}
      >
        <div className="super-admin-sidebar-brand">
          {!sidebarCollapsed && <img src={sidebarLogo} alt="VetIntel" />}
          <button
            type="button"
            className="super-admin-sidebar-toggle"
            onClick={() => setSidebarCollapsed(current => !current)}
            aria-label={sidebarCollapsed ? 'Expand navigation menu' : 'Collapse navigation menu'}
            title={sidebarCollapsed ? 'Expand navigation menu' : 'Collapse navigation menu'}
            aria-expanded={!sidebarCollapsed}
          >
            {sidebarCollapsed ? <span aria-hidden="true">V</span> : <ChevronLeft aria-hidden="true" />}
          </button>
        </div>

        <nav className="super-admin-sidebar-nav" aria-label="Super Admin navigation">
          {!sidebarCollapsed && <div className="super-admin-sidebar-context">Super Admin</div>}
          {navigation.map((item) => {
            const isActive =
              item.path === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={closeMobileSidebar}
                className="super-admin-sidebar-link"
                aria-current={isActive ? 'page' : undefined}
                aria-label={sidebarCollapsed ? item.name : undefined}
                title={sidebarCollapsed ? item.name : undefined}
              >
                <item.icon aria-hidden="true" />
                {!sidebarCollapsed && item.name}
              </Link>
            );
          })}
        </nav>

        <div className="super-admin-sidebar-footer">
          <Link
            to="/inbox"
            onClick={closeMobileSidebar}
            className="super-admin-sidebar-link"
            aria-current={isInboxActive ? 'page' : undefined}
            aria-label={sidebarCollapsed ? 'Inbox' : undefined}
            title={sidebarCollapsed ? 'Inbox' : undefined}
          >
            <Inbox aria-hidden="true" />
            {!sidebarCollapsed && 'Inbox'}
          </Link>
          <div className="super-admin-sidebar-settings">
            <Link to="/settings" onClick={closeMobileSidebar} className="super-admin-sidebar-link"
              aria-current={isSettingsActive ? 'page' : undefined}
              aria-label={sidebarCollapsed ? 'Settings' : undefined}
              title={sidebarCollapsed ? 'Settings' : undefined}>
              <Settings aria-hidden="true" />
              {!sidebarCollapsed && 'Settings'}
            </Link>
          </div>
          <div className="super-admin-sidebar-account">
            {!sidebarCollapsed && <>
              <div className="super-admin-sidebar-avatar" aria-hidden="true">
                {user.avatar ? <img src={user.avatar} alt="" /> : initials}
              </div>
              <div className="super-admin-sidebar-identity">
                <p title={user.name}>{user.name || 'Super Admin'}</p>
                <p>Super Admin</p>
              </div>
            </>}
            <button type="button" onClick={handleLogout} className="super-admin-sidebar-signout" aria-label="Sign out" title="Sign out">
              <LogOut aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="min-w-0 flex-1 flex flex-col overflow-hidden">
        {/* Top navigation */}
        <header className="h-14 bg-[#d8efec] border-b border-[#bfe1dc] flex items-center justify-between px-5">
          <div className="text-sm font-semibold text-[#172b24]">{pageTitle}</div>

          {/* Right side actions */}
          <div className="flex items-center gap-4">
            {/* Notification Bell */}
            <div className="relative" ref={notifRef}>
              <button
                onClick={() => setShowNotifications(!showNotifications)}
                className="relative text-[#527b79] transition-colors hover:text-[#105f5a]"
              >
                <Bell className="w-6 h-6" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#16837d] text-xs text-white flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-96 rounded-xl border border-[#c6e5e1] bg-white shadow-xl z-50 overflow-hidden">
                  {/* Header */}
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[#c6e5e1]">
                    <h3 className="font-semibold text-[#173f40]">Notifications</h3>
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          onClick={markAllRead}
                          className="flex items-center gap-1 text-xs text-[#16837d] hover:text-[#105f5a]"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          Mark all read
                        </button>
                      )}
                      <button
                        onClick={() => setShowNotifications(false)}
                        className="text-[#829e9b] hover:text-[#105f5a] ml-2"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Filter tabs */}
                  <div className="flex border-b border-[#c6e5e1]">
                    {(['all', 'unread'] as const).map(f => (
                      <button
                        key={f}
                        onClick={() => setActiveFilter(f)}
                        className={`flex-1 py-2 text-sm capitalize ${activeFilter === f ? 'border-b-2 border-[#16837d] text-[#105f5a] font-medium' : 'text-[#527b79] hover:text-[#105f5a]'}`}
                      >
                        {f === 'unread' ? `Unread (${unreadCount})` : 'All'}
                      </button>
                    ))}
                  </div>

                  {/* List */}
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#e5f4f1]">
                    {visibleNotifications.length === 0 ? (
                      <div className="py-10 text-center text-sm text-[#829e9b]">
                        No notifications
                      </div>
                    ) : (
                      visibleNotifications.map(n => (
                        <div
                          key={n.id}
                          onClick={() => markRead(n.id)}
                          className={`flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-[#f7fbfa] transition-colors ${!n.read ? 'bg-[#f1faf8]' : ''}`}
                        >
                          <div className="mt-0.5 shrink-0">{notificationIcons[n.type]}</div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <p className={`text-sm ${!n.read ? 'font-semibold text-[#173f40]' : 'font-medium text-[#527b79]'}`}>
                                {n.title}
                              </p>
                              <button
                                onClick={(e) => deleteNotification(n.id, e)}
                                className="shrink-0 text-[#829e9b] hover:text-[#c43636] mt-0.5"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <p className="text-xs text-[#527b79] mt-0.5 leading-snug">{n.message}</p>
                            <p className="text-xs text-[#829e9b] mt-1">{n.time}</p>
                          </div>
                          {!n.read && (
                            <span className="mt-1.5 shrink-0 w-2 h-2 rounded-full bg-[#16837d]" />
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {/* Footer */}
                  {notifications.length > 0 && (
                    <div className="px-4 py-2 border-t border-[#c6e5e1] text-center">
                      <button
                        onClick={() => { setNotifications([]); setShowNotifications(false); }}
                        className="text-xs text-[#829e9b] hover:text-red-500 transition-colors"
                      >
                        Clear all notifications
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
