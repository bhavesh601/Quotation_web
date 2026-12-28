import React, { useState } from 'react';
import {
  BarChart3,
  Building2,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plus,
  ShieldCheck,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { PageRoute } from '../types/index.ts';

interface NavItem {
  id: PageRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  group: 'main' | 'workspace' | 'admin';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'main' },
  { id: 'quotations', label: 'All Quotations', icon: FileText, group: 'main' },
  { id: 'create-quotation', label: 'Create Quotation', icon: FilePlus2, group: 'main' },
  { id: 'customers', label: 'Customers', icon: Users, group: 'workspace' },
  { id: 'products', label: 'Products & Services', icon: Package, group: 'workspace' },
  { id: 'followups', label: 'Follow-ups', icon: CalendarClock, group: 'workspace' },
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3, group: 'workspace' },
  { id: 'users', label: 'User Management', icon: ShieldCheck, adminOnly: true, group: 'admin' },
  { id: 'company-settings', label: 'Company Settings', icon: Building2, adminOnly: true, group: 'admin' },
  { id: 'profile', label: 'Profile Settings', icon: UserCircle2, group: 'admin' },
];

const ROUTE_TITLES: Record<PageRoute, string> = {
  dashboard: 'Dashboard',
  customers: 'Customers',
  products: 'Products & Services',
  quotations: 'All Quotations',
  'create-quotation': 'Create Quotation',
  'quotation-detail': 'Quotation Details',
  followups: 'Follow-ups',
  reports: 'Reports & Analytics',
  users: 'User Management',
  'company-settings': 'Company Settings',
  profile: 'Profile Settings',
};

export function Layout({
  route,
  onNavigate,
  onCreateNewQuotation,
  children,
}: {
  route: PageRoute;
  onNavigate: (r: PageRoute) => void;
  onCreateNewQuotation: () => void;
  children: React.ReactNode;
}) {
  const { authRequired, profile, company, isAdmin, signOut } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);
  const groups: Array<{ key: 'main' | 'workspace' | 'admin'; label: string }> = [
    { key: 'main', label: 'Quotations' },
    { key: 'workspace', label: 'Operations' },
    { key: 'admin', label: 'Administration' },
  ];

  const handleNav = (r: PageRoute) => {
    setMobileOpen(false);
    if (r === 'create-quotation') {
      onCreateNewQuotation();
    } else {
      onNavigate(r);
    }
  };

  const renderNavList = (isCollapsed: boolean) => (
    <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
      {groups.map((g) => {
        const items = visibleItems.filter((i) => i.group === g.key);
        if (items.length === 0) return null;
        return (
          <div key={g.key}>
            {!isCollapsed && (
              <p className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400 tracking-wide">
                {g.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {items.map((item) => {
                const Icon = item.icon;
                const active =
                  route === item.id ||
                  (route === 'quotation-detail' && item.id === 'quotations');
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleNav(item.id)}
                      title={isCollapsed ? item.label : undefined}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm font-medium transition-colors ${
                        active
                          ? 'bg-blue-50 text-blue-800'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      } ${isCollapsed ? 'justify-center' : ''}`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-700' : 'text-slate-400'}`} />
                      {!isCollapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print hidden lg:flex flex-col bg-white border-r border-slate-200 shrink-0 sticky top-0 h-screen transition-all duration-150 ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div className="h-14 px-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="flex items-center gap-2.5 min-w-0"
          >
            <div className="w-7 h-7 rounded bg-blue-700 flex items-center justify-center font-display font-bold text-xs text-white shrink-0">
              Q
            </div>
            {!collapsed && (
              <span className="font-display font-semibold text-sm text-slate-900 truncate whitespace-nowrap">
                QuoteLedger
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {renderNavList(collapsed)}

        <div className="border-t border-slate-200 p-2.5">
          {!collapsed && (
            <div className="px-2.5 py-2 mb-1">
              <p className="text-xs font-semibold text-slate-800 truncate">{profile?.displayName || 'Workspace Admin'}</p>
              <p className="text-[11px] text-slate-500 truncate">
                {isAdmin ? 'Admin' : 'Employee'} · {company.companyName}
              </p>
            </div>
          )}
          {authRequired && (
            <button
              type="button"
              onClick={signOut}
              title="Sign out"
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors ${
                collapsed ? 'justify-center' : ''
              }`}
            >
              <LogOut className="w-4 h-4 text-slate-400 shrink-0" />
              {!collapsed && <span>Sign out</span>}
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-white h-full flex flex-col border-r border-slate-200">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-display font-semibold text-sm text-slate-900">QuoteLedger</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavList(false)}
            {authRequired && (
              <div className="border-t border-slate-200 p-3">
                <button
                  type="button"
                  onClick={signOut}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium text-slate-600 hover:bg-slate-100"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 rounded"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 truncate max-w-[180px]">
                {company.companyName}
              </span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate whitespace-nowrap">
                {ROUTE_TITLES[route]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {route !== 'create-quotation' && (
              <button
                type="button"
                onClick={onCreateNewQuotation}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>New Quotation</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
