import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ToastProvider } from './components/ui/Primitives.tsx';
import { Layout } from './components/Layout.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { PublicQuotePage } from './pages/PublicQuotePage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { CustomersPage } from './pages/CustomersPage.tsx';
import { ProductsPage } from './pages/ProductsPage.tsx';
import { AllQuotationsPage } from './pages/AllQuotationsPage.tsx';
import { QuotationBuilderPage } from './pages/QuotationBuilderPage.tsx';
import { QuotationDetailPage } from './pages/QuotationDetailPage.tsx';
import { FollowUpsPage } from './pages/FollowUpsPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { UserManagementPage } from './pages/UserManagementPage.tsx';
import { CompanySettingsPage } from './pages/CompanySettingsPage.tsx';
import { ProfileSettingsPage } from './pages/ProfileSettingsPage.tsx';
import type { CustomerRecord, PageRoute, QuotationRecord } from './types/index.ts';

function WorkspaceApp() {
  const { authRequired, authReady, firebaseUser, profile, profileError, signOut } = useAuth();
  const [route, setRoute] = useState<PageRoute>('dashboard');
  const [activeQuoteId, setActiveQuoteId] = useState<string | null>(null);
  const [builderMode, setBuilderMode] = useState<'create' | 'edit' | 'revise' | 'duplicate'>('create');
  const [builderQuote, setBuilderQuote] = useState<QuotationRecord | null>(null);
  const [builderCustomer, setBuilderCustomer] = useState<CustomerRecord | null>(null);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-sm text-slate-500">Loading QuoteLedger...</p>
      </div>
    );
  }

  if (authRequired && !firebaseUser) {
    return <AuthPage />;
  }

  if (authRequired && (profileError || !profile)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-6 text-center space-y-3">
          <h1 className="text-base font-semibold text-slate-900">Unable to load account</h1>
          <p className="text-xs text-slate-600">{profileError || 'Profile unavailable.'}</p>
          <button
            type="button"
            onClick={signOut}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  if (authRequired && profile && !profile.isActive) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-6 text-center space-y-3">
          <h1 className="text-base font-semibold text-slate-900">Account Disabled</h1>
          <p className="text-sm text-slate-600">
            Your workspace access has been paused by an administrator. Contact your admin to restore access.
          </p>
          <button
            type="button"
            onClick={signOut}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  const startNewQuotation = (cust?: CustomerRecord | null) => {
    setBuilderMode('create');
    setBuilderQuote(null);
    setBuilderCustomer(cust || null);
    setRoute('create-quotation');
  };

  const openQuotationDetail = (id: string) => {
    setActiveQuoteId(id);
    setRoute('quotation-detail');
  };

  const editQuotation = (q: QuotationRecord) => {
    setBuilderMode('edit');
    setBuilderQuote(q);
    setBuilderCustomer(null);
    setRoute('create-quotation');
  };

  const reviseQuotation = (q: QuotationRecord) => {
    setBuilderMode('revise');
    setBuilderQuote(q);
    setBuilderCustomer(null);
    setRoute('create-quotation');
  };

  const duplicateQuotation = (q: QuotationRecord) => {
    setBuilderMode('duplicate');
    setBuilderQuote(q);
    setBuilderCustomer(null);
    setRoute('create-quotation');
  };

  return (
    <Layout
      route={route}
      onNavigate={setRoute}
      onCreateNewQuotation={() => startNewQuotation(null)}
    >
      {route === 'dashboard' && (
        <DashboardPage
          onNavigate={setRoute}
          onOpenQuotation={openQuotationDetail}
          onCreateQuotation={() => startNewQuotation(null)}
        />
      )}
      {route === 'customers' && (
        <CustomersPage
          onOpenQuotation={openQuotationDetail}
          onCreateQuoteForCustomer={(c) => startNewQuotation(c)}
        />
      )}
      {route === 'products' && <ProductsPage />}
      {route === 'quotations' && (
        <AllQuotationsPage
          onOpenQuotation={openQuotationDetail}
          onEditQuotation={editQuotation}
          onDuplicateQuotation={duplicateQuotation}
          onCreateNew={() => startNewQuotation(null)}
        />
      )}
      {route === 'create-quotation' && (
        <QuotationBuilderPage
          mode={builderMode}
          initialQuotation={builderQuote}
          initialCustomer={builderCustomer}
          onCancel={() => setRoute(activeQuoteId ? 'quotation-detail' : 'quotations')}
          onSaved={(id) => openQuotationDetail(id)}
        />
      )}
      {route === 'quotation-detail' && activeQuoteId && (
        <QuotationDetailPage
          quotationId={activeQuoteId}
          onBack={() => setRoute('quotations')}
          onEdit={editQuotation}
          onRevise={reviseQuotation}
          onDuplicate={duplicateQuotation}
        />
      )}
      {route === 'followups' && <FollowUpsPage onOpenQuotation={openQuotationDetail} />}
      {route === 'reports' && <ReportsPage />}
      {route === 'users' && <UserManagementPage />}
      {route === 'company-settings' && <CompanySettingsPage />}
      {route === 'profile' && <ProfileSettingsPage />}
    </Layout>
  );
}

export default function App() {
  // Check for public shareable quotation view (?share=<token>) before requiring sign-in
  const shareToken = new URLSearchParams(window.location.search).get('share');
  if (shareToken && /^[a-zA-Z0-9_-]{16,128}$/.test(shareToken)) {
    return (
      <ErrorBoundary>
        <PublicQuotePage token={shareToken} />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <WorkspaceApp />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
