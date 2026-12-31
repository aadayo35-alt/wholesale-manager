/**
 * Sign-in screen.
 *
 * The form is validated with the same Zod schema the API uses, so the client
 * and the server always agree on the rules.
 */
import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff, Lock, LogIn, Mail, ShieldCheck } from 'lucide-react';
import { loginSchema } from '@wholesale/validation';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, apiGetData } from '@/lib/apiClient';
import { Brand } from '@/components/navigation/Brand';
import { Button } from '@/components/ui/Button';
import type { PublicShopConfig } from '@wholesale/types';

interface LocationState {
  from?: string;
}

export function LoginPage() {
  const { signIn, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  // The public configuration endpoint is readable before signing in, so the
  // login screen can show the correct shop branding for this installation.
  const configQuery = useQuery({
    queryKey: ['public-config'],
    queryFn: () => apiGetData<PublicShopConfig>('/config'),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const shopName = configQuery.data?.shop.name ?? null;

  useEffect(() => {
    document.title = 'Sign in · Wholesale Manager';
  }, []);

  if (!isLoading && isAuthenticated) {
    const state = location.state as LocationState | null;
    return <Navigate to={state?.from ?? '/'} replace />;
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const errors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        errors[key] = [...(errors[key] ?? []), issue.message];
      }
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      await signIn(parsed.data.email, parsed.data.password);
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(caught.message);
        setFieldErrors(caught.fieldErrors);
      } else {
        setError('Unable to sign in. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-100">
      {/* Brand panel - hidden on small screens */}
      <div className="relative hidden w-1/2 flex-col justify-between bg-navy-900 p-12 lg:flex">
        <Brand size="lg" inverted shopName={shopName} />
        <div className="max-w-md">
          <h1 className="text-3xl font-semibold leading-tight text-white">
            Run your wholesale business with confidence.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-navy-200">
            Stock, sales, purchases, receivables and payables - all in one place, stored on your own
            shop computer and available to every device on your Wi-Fi. No internet connection
            required.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-navy-100">
            {[
              'Works entirely offline on your local network',
              'Central database - never exposed to the network',
              'Installable on phones and desktops',
            ].map((item) => (
              <li key={item} className="flex items-center gap-3">
                <ShieldCheck className="h-4 w-4 shrink-0 text-navy-300" />
                {item}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-navy-300">Wholesale Manager - offline business software</p>
      </div>

      {/* Form panel */}
      <div className="flex w-full items-center justify-center px-4 py-10 sm:px-8 lg:w-1/2">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Brand size="md" shopName={shopName} />
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-navy-900">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">
            Enter your staff account to open the shop dashboard.
          </p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="label">
                Email address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="input pl-9"
                  placeholder="you@shop.local"
                  aria-invalid={Boolean(fieldErrors.email)}
                />
              </div>
              {fieldErrors.email ? (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.email[0]}</p>
              ) : null}
            </div>

            <div>
              <label htmlFor="password" className="label">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="input pl-9 pr-10"
                  placeholder="Your password"
                  aria-invalid={Boolean(fieldErrors.password)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {fieldErrors.password ? (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.password[0]}</p>
              ) : null}
            </div>

            {error ? (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
              >
                {error}
              </div>
            ) : null}

            <Button
              type="submit"
              fullWidth
              size="lg"
              loading={submitting}
              leftIcon={<LogIn className="h-4 w-4" />}
            >
              Sign in
            </Button>
          </form>

          <p className="mt-8 text-center text-xs text-slate-400">
            Contact your shop administrator if you cannot sign in.
          </p>
        </div>
      </div>
    </div>
  );
}
