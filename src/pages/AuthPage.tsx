import React, { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { inputCls, labelCls } from '../components/ui/Primitives.tsx';

type Mode = 'login' | 'register' | 'reset';

export function AuthPage() {
  const { signInWithGoogle, signInWithEmail, registerWithEmail, sendResetEmail } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleGoogle = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
      } else if (mode === 'register') {
        if (!name.trim()) throw new Error('Please enter your full name.');
        if (password.length < 6) throw new Error('Password must be at least 6 characters.');
        await registerWithEmail(name, email, password);
      } else {
        await sendResetEmail(email);
        setInfo('Password reset link sent if an account exists for that email address.');
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw.includes('auth/operation-not-allowed')) {
        setError(
          'Email/Password sign-in is not yet enabled in Firebase Console. Use Google Sign-In above, or enable Email/Password under Firebase Console → Authentication → Sign-in method.'
        );
      } else if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
        setError('Invalid email or password.');
      } else if (raw.includes('auth/email-already-in-use')) {
        setError('An account with this email already exists. Try signing in.');
      } else {
        setError(raw.replace(/^Firebase:\s*/, ''));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-12">
      {/* Left Brand Column */}
      <div className="hidden lg:flex lg:col-span-5 bg-slate-900 text-slate-100 flex-col justify-between p-12">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded bg-blue-600 flex items-center justify-center font-display font-bold text-sm text-white">
              Q
            </div>
            <span className="font-display font-semibold text-lg tracking-tight text-white">
              QuoteLedger
            </span>
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-white mt-14 leading-tight text-balance">
            Commercial quotations, GST accuracy, and catalogue governance in one workspace.
          </h1>
          <p className="text-slate-400 text-sm leading-relaxed mt-4 max-w-md">
            Built for B2B sales and operations teams managing multi-state Indian GST pricing, centralized master product pricing, revisions, PDFs, and customer follow-ups.
          </p>

          <ul className="mt-10 space-y-3.5 text-sm text-slate-300">
            {[
              'Admin-controlled master product catalogue with immutable price history',
              'Snapshot line items preserve past quotation totals after price updates',
              'Exact integer-paise CGST, SGST, and IGST tax calculations',
              'Server-generated multi-page A4 PDF quotations & shareable approval links',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-slate-500">
          QuoteLedger Commercial Software · Role-Based Access Enabled
        </p>
      </div>

      {/* Right Auth Form Column */}
      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="flex lg:hidden items-center gap-2.5 mb-8">
            <div className="w-7 h-7 rounded bg-blue-700 flex items-center justify-center font-display font-bold text-sm text-white">
              Q
            </div>
            <span className="font-display font-semibold text-lg tracking-tight text-slate-900">
              QuoteLedger
            </span>
          </div>

          <h2 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            {mode === 'login'
              ? 'Sign in to QuoteLedger'
              : mode === 'register'
                ? 'Create employee account'
                : 'Reset password'}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {mode === 'login'
              ? 'Access your quotations, customers, and master catalogue.'
              : mode === 'register'
                ? 'Register with your business email to join your workspace.'
                : 'Enter your account email to receive a password reset link.'}
          </p>

          <div className="mt-6 bg-white border border-slate-200 rounded-lg p-6">
            {mode !== 'reset' && (
              <>
                <button
                  type="button"
                  onClick={handleGoogle}
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 bg-white border border-slate-300 rounded-md text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors disabled:opacity-50"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                  Continue with Google
                </button>

                <div className="relative my-5">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-white px-2.5 text-slate-400">or with email</span>
                  </div>
                </div>
              </>
            )}

            {error && (
              <div className="mb-4 px-3 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md leading-relaxed">
                {error}
              </div>
            )}
            {info && (
              <div className="mb-4 px-3 py-2.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md leading-relaxed">
                {info}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className={labelCls} htmlFor="auth-name">
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Priya Deshmukh"
                    className={inputCls}
                  />
                </div>
              )}

              <div>
                <label className={labelCls} htmlFor="auth-email">
                  Work Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className={inputCls}
                />
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700" htmlFor="auth-password">
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          setError(null);
                          setInfo(null);
                        }}
                        className="text-xs text-blue-700 hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className={inputCls}
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
              >
                <span>
                  {loading
                    ? 'Please wait...'
                    : mode === 'login'
                      ? 'Sign in'
                      : mode === 'register'
                        ? 'Create account'
                        : 'Send reset link'}
                </span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          </div>

          <div className="mt-4 text-center text-xs text-slate-600">
            {mode === 'login' ? (
              <>
                New to the workspace?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                    setInfo(null);
                  }}
                  className="text-blue-700 font-medium hover:underline"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setInfo(null);
                  }}
                  className="text-blue-700 font-medium hover:underline"
                >
                  Back to sign in
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
