import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Shield,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useOnlineStatus } from '../hooks/usePWAInstall.ts';
import {
  ApiError,
  fetchBootstrapStatus,
  fetchGoogleAuthUrl,
  postForgotPassword,
  postResetPassword,
  postVerifyGoogleIdToken,
} from '../services/api.ts';
import { OFFLINE_PIN_REGEX } from '../services/offlineAuthVault.ts';
import {
  DEMO_CUSTOMER_ACCOUNTS,
  DEMO_RESTAURANT_ACCOUNTS,
} from '../shared/demoAccounts.ts';
import type { DemoAccountKey } from '../shared/demoAccounts.ts';
import { ANGOLA_CITIES_SUGGESTIONS } from '../shared/geo.ts';
import { FREE_TRIAL_DAYS } from '../shared/health.ts';
import {
  bootstrapSuperAdminSchema,
  completeGoogleOnboardingSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from '../shared/validation.ts';
import type { AuthUser, BootstrapStatusResponse } from '../types/auth.ts';

type AuthTab = 'login' | 'register' | 'bootstrap' | 'forgot' | 'reset';
type AccountType = 'customer' | 'restaurant';

function resolveRedirectTarget(
  user: AuthUser,
  redirectParam: string | null,
): string {
  if (redirectParam && redirectParam.startsWith('/') && !/^\/[\\/]/.test(redirectParam)) {
    return redirectParam;
  }
  if (user.globalRole === 'SUPER_ADMIN' || user.memberships.length > 0) {
    return '/painel';
  }
  return '/meus-pedidos';
}

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.14H1.02v3.14C3.05 21.2 7.21 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.03 14.01c-.25-.73-.39-1.52-.39-2.33s.14-1.6.39-2.33V6.21H1.02C.37 7.51 0 8.97 0 11.68s.37 4.17 1.02 5.47l4.01-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.62c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.14 15.3 0 12 0 7.21 0 3.05 2.8 1.02 6.89l4.01 3.14C6.01 6.81 8.76 4.62 12 4.62Z"
      />
    </svg>
  );
}

export function AuthPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isOnline = useOnlineStatus();
  const {
    user,
    isAuthenticated,
    initializingSession,
    offlineVaultSummary,
    offlineFallbackRecommended,
    sessionSyncNotice,
    login,
    loginDemo,
    register,
    loginWithGoogleResult,
    completeOnboarding,
    bootstrapSuperAdmin,
    unlockOfflineSession,
    disableOfflineAccess,
    dismissSessionSyncNotice,
    logout,
  } = useAuth();

  const modoParam = searchParams.get('modo');
  const etapaParam = searchParams.get('etapa');
  const initialTab: AuthTab =
    modoParam === 'registar'
      ? 'register'
      : modoParam === 'recuperar'
        ? etapaParam === 'codigo'
          ? 'reset'
          : 'forgot'
        : 'login';
  const initialAccountType: AccountType =
    searchParams.get('tipo') === 'cliente' ? 'customer' : 'restaurant';
  const offlineParam = searchParams.get('offline') === '1';
  const redirectParam = searchParams.get('redirect');

  const [activeTab, setActiveTab] = useState<AuthTab>(initialTab);
  const [accountType, setAccountType] = useState<AccountType>(initialAccountType);
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatusResponse | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [restaurantName, setRestaurantName] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');

  // Offline PIN unlock state
  const [preferOfflineUnlock, setPreferOfflineUnlock] = useState(
    () => offlineParam || !isOnline || offlineFallbackRecommended,
  );
  const [offlinePin, setOfflinePin] = useState('');
  const [showOfflinePin, setShowOfflinePin] = useState(false);
  const [unlockingOffline, setUnlockingOffline] = useState(false);
  const [lockCountdownSec, setLockCountdownSec] = useState(0);

  // Post-Google account configuration (onboarding) state
  const [onboardingAccountType, setOnboardingAccountType] = useState<AccountType>('restaurant');
  const [onboardingName, setOnboardingName] = useState('');
  const [onboardingPhone, setOnboardingPhone] = useState('');
  const [onboardingPin, setOnboardingPin] = useState('');
  const [showOnboardingPin, setShowOnboardingPin] = useState(false);
  const [onboardingRestaurantName, setOnboardingRestaurantName] = useState('');
  const [onboardingCity, setOnboardingCity] = useState('Luanda');
  const [onboardingNeighborhood, setOnboardingNeighborhood] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [demoBusyKey, setDemoBusyKey] = useState<DemoAccountKey | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const googleVerifyingRef = useRef(false);
  const rememberMeRef = useRef(rememberMe);
  rememberMeRef.current = rememberMe;
  const needsOnboarding = Boolean(isAuthenticated && user && user.onboardingCompleted === false);
  const hasUsableOfflineVault = Boolean(offlineVaultSummary && !offlineVaultSummary.isExpired);

  useEffect(() => {
    if (hasUsableOfflineVault && (offlineParam || !isOnline || offlineFallbackRecommended)) {
      setPreferOfflineUnlock(true);
    }
  }, [hasUsableOfflineVault, offlineParam, isOnline, offlineFallbackRecommended]);

  useEffect(() => {
    if (!offlineVaultSummary?.lockedUntil) {
      setLockCountdownSec(0);
      return;
    }
    const updateCountdown = () => {
      const remainingMs = Date.parse(offlineVaultSummary.lockedUntil!) - Date.now();
      setLockCountdownSec(remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0);
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [offlineVaultSummary?.lockedUntil]);

  useEffect(() => {
    if (initializingSession) return;
    if (isAuthenticated && user && user.onboardingCompleted !== false) {
      navigate(resolveRedirectTarget(user, redirectParam), { replace: true });
    }
  }, [initializingSession, isAuthenticated, user, redirectParam, navigate]);

  useEffect(() => {
    if (user && user.onboardingCompleted === false) {
      setOnboardingName((prev) => prev || user.name || '');
      setOnboardingPhone((prev) => prev || user.phone || '');
    }
  }, [user]);

  useEffect(() => {
    if (!isOnline) {
      return;
    }
    let active = true;
    fetchBootstrapStatus()
      .then((status) => {
        if (active) setBootstrapStatus(status);
      })
      .catch(() => {
        if (active) {
          setBootstrapStatus({
            databaseConfigured: false,
            hasSuperAdmin: false,
            canBootstrapSuperAdmin: false,
            googleAuthEnabled: false,
          });
        }
      });
    return () => {
      active = false;
    };
  }, [isOnline]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return;
      }
      if (!popupRef.current || event.source !== popupRef.current) {
        return;
      }
      const data = event.data as
        | {
            type?: string;
            token?: string;
            user?: AuthUser;
            idToken?: string;
            state?: string;
            message?: string;
          }
        | null
        | undefined;
      if (!data || typeof data.type !== 'string') {
        return;
      }

      if (data.type === 'FLOWMENU_GOOGLE_ID_TOKEN' && data.idToken && data.state) {
        googleVerifyingRef.current = true;
        setGoogleBusy(true);
        setErrorMessage(null);
        void postVerifyGoogleIdToken({
          idToken: data.idToken,
          state: data.state,
          rememberMe: rememberMeRef.current,
        })
          .then((res) => {
            const signedInUser = loginWithGoogleResult({
              token: res.token,
              user: res.user,
            });
            if (signedInUser.onboardingCompleted !== false) {
              navigate(resolveRedirectTarget(signedInUser, redirectParam), { replace: true });
            }
          })
          .catch((err: unknown) => {
            setErrorMessage(
              err instanceof ApiError
                ? err.message
                : 'Não foi possível validar a conta Google no servidor.',
            );
          })
          .finally(() => {
            googleVerifyingRef.current = false;
            setGoogleBusy(false);
          });
        return;
      }

      if (data.type === 'FLOWMENU_GOOGLE_AUTH_SUCCESS' && data.token && data.user) {
        setGoogleBusy(false);
        setErrorMessage(null);
        const signedInUser = loginWithGoogleResult({
          token: data.token,
          user: data.user,
        });
        if (signedInUser.onboardingCompleted !== false) {
          navigate(resolveRedirectTarget(signedInUser, redirectParam), { replace: true });
        }
        return;
      }

      if (data.type === 'FLOWMENU_GOOGLE_AUTH_ERROR') {
        setGoogleBusy(false);
        setErrorMessage(data.message ?? 'Não foi possível concluir a autenticação com Google.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [loginWithGoogleResult, navigate, redirectParam]);

  useEffect(() => {
    if (!googleBusy) return;
    const poll = window.setInterval(() => {
      if (popupRef.current && popupRef.current.closed && !googleVerifyingRef.current) {
        setGoogleBusy(false);
      }
    }, 500);
    return () => {
      window.clearInterval(poll);
    };
  }, [googleBusy]);

  function switchTab(next: AuthTab): void {
    setActiveTab(next);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function handleGoogleLogin(): Promise<void> {
    setErrorMessage(null);
    setGoogleBusy(true);
    try {
      const { url } = await fetchGoogleAuthUrl({
        rememberMe,
        origin: window.location.origin,
      });
      const width = 520;
      const height = 660;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
      const popup = window.open(
        url,
        'flowmenu_google_oauth',
        `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`,
      );
      if (!popup) {
        setGoogleBusy(false);
        setErrorMessage(
          'O seu navegador bloqueou a janela do Google. Permita popups para este site e tente novamente.',
        );
        return;
      }
      popupRef.current = popup;
    } catch (err: unknown) {
      setGoogleBusy(false);
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível iniciar a autenticação com Google.',
      );
    }
  }

  async function handleDemoLogin(accountKey: DemoAccountKey): Promise<void> {
    if (!isOnline || submitting || googleBusy || demoBusyKey !== null) return;
    setErrorMessage(null);
    setDemoBusyKey(accountKey);
    try {
      const loggedUser = await loginDemo({ accountKey, rememberMe });
      navigate(resolveRedirectTarget(loggedUser, redirectParam), { replace: true });
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível iniciar a conta de demonstração.',
      );
    } finally {
      setDemoBusyKey(null);
    }
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (activeTab === 'forgot') {
      const parsed = forgotPasswordSchema.safeParse({ email });
      if (!parsed.success) {
        setErrorMessage(parsed.error.issues[0]?.message ?? 'Introduza um email válido.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await postForgotPassword(parsed.data.email);
        setSuccessMessage(res.message);
      } catch (err: unknown) {
        setErrorMessage(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível registar o pedido de recuperação.',
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (activeTab === 'reset') {
      const parsed = resetPasswordSchema.safeParse({
        email,
        code: recoveryCode,
        password,
      });
      if (!parsed.success) {
        setErrorMessage(parsed.error.issues[0]?.message ?? 'Dados de recuperação inválidos.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await postResetPassword(parsed.data);
        setPassword('');
        setRecoveryCode('');
        setActiveTab('login');
        setSuccessMessage(res.message);
      } catch (err: unknown) {
        setErrorMessage(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível actualizar a palavra-passe.',
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (activeTab === 'login') {
      const parsed = loginSchema.safeParse({ email, password, rememberMe });
      if (!parsed.success) {
        setErrorMessage(parsed.error.issues[0]?.message ?? 'Dados de entrada inválidos.');
        return;
      }
      setSubmitting(true);
      try {
        const loggedUser = await login(parsed.data);
        if (loggedUser.onboardingCompleted !== false) {
          navigate(resolveRedirectTarget(loggedUser, redirectParam), { replace: true });
        }
      } catch (err: unknown) {
        setErrorMessage(err instanceof ApiError ? err.message : 'Não foi possível iniciar sessão.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (activeTab === 'register') {
      const parsed = registerSchema.safeParse({
        name,
        email,
        phone: phone.trim() || undefined,
        password,
        restaurantName:
          accountType === 'restaurant' ? restaurantName.trim() || undefined : undefined,
        rememberMe,
      });
      if (!parsed.success) {
        setErrorMessage(parsed.error.issues[0]?.message ?? 'Dados de registo inválidos.');
        return;
      }
      setSubmitting(true);
      try {
        const createdUser = await register(parsed.data);
        navigate(resolveRedirectTarget(createdUser, redirectParam), { replace: true });
      } catch (err: unknown) {
        setErrorMessage(err instanceof ApiError ? err.message : 'Não foi possível criar a conta.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const parsed = bootstrapSuperAdminSchema.safeParse({ name, email, password });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Dados do Super Admin inválidos.');
      return;
    }
    setSubmitting(true);
    try {
      const adminUser = await bootstrapSuperAdmin(parsed.data);
      navigate(resolveRedirectTarget(adminUser, redirectParam), { replace: true });
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Não foi possível criar o primeiro Super Admin.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompleteOnboarding(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);

    const parsed = completeGoogleOnboardingSchema.safeParse({
      accountType: onboardingAccountType,
      name: onboardingName,
      phone: onboardingPhone,
      pin: onboardingPin,
      restaurantName:
        onboardingAccountType === 'restaurant' ? onboardingRestaurantName.trim() : undefined,
      city: onboardingCity.trim() || 'Luanda',
      neighborhood: onboardingNeighborhood.trim() || undefined,
    });

    if (!parsed.success) {
      setErrorMessage(
        parsed.error.issues[0]?.message ?? 'Preencha todos os dados obrigatórios da conta.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const updatedUser = await completeOnboarding({
        accountType: parsed.data.accountType,
        name: parsed.data.name,
        phone: parsed.data.phone,
        pin: parsed.data.pin,
        restaurantName: parsed.data.restaurantName || undefined,
        city: parsed.data.city || 'Luanda',
        neighborhood: parsed.data.neighborhood || undefined,
      });
      navigate(resolveRedirectTarget(updatedUser, redirectParam), { replace: true });
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Não foi possível guardar a configuração da conta.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUnlockOffline(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    dismissSessionSyncNotice();

    const cleanPin = offlinePin.trim();
    if (!OFFLINE_PIN_REGEX.test(cleanPin)) {
      setErrorMessage('Introduza o seu PIN offline de 4 a 6 dígitos numéricos.');
      return;
    }

    setUnlockingOffline(true);
    try {
      const res = await unlockOfflineSession(cleanPin);
      if (res.ok) {
        setOfflinePin('');
        navigate(resolveRedirectTarget(res.payload.user, redirectParam), { replace: true });
        return;
      }
      setOfflinePin('');
      setErrorMessage(res.message);
      if (res.reason === 'WIPED_MAX_ATTEMPTS' || res.reason === 'EXPIRED') {
        setPreferOfflineUnlock(false);
      }
    } finally {
      setUnlockingOffline(false);
    }
  }

  async function handleForgetOfflineDevice(): Promise<void> {
    setErrorMessage(null);
    await disableOfflineAccess();
    setOfflinePin('');
    setPreferOfflineUnlock(false);
  }

  const showOfflineUnlockCard = Boolean(hasUsableOfflineVault && preferOfflineUnlock);
  const offlineExpiresDateLabel = offlineVaultSummary
    ? new Date(offlineVaultSummary.expiresAt).toLocaleDateString('pt-PT', {
        day: '2-digit',
        month: 'short',
      })
    : null;

  return (
    <div className="min-h-screen bg-[#F4F6F5] text-[#0F1F18] flex flex-col">
      <header className="bg-white border-b border-[#DDE4E0]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <Link
            to="/"
            className="text-lg font-bold tracking-tight text-[#0B3B2B] whitespace-nowrap shrink-0"
          >
            FlowMenu
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-[#475850] hover:text-[#0B3B2B] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar ao início</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        {initializingSession ? (
          <div className="w-full max-w-md bg-white border border-[#DDE4E0] rounded-xl p-6 text-center text-sm font-medium text-[#556960]">
            A verificar sessão activa...
          </div>
        ) : needsOnboarding && user ? (
          <div className="w-full max-w-md bg-white border border-[#DDE4E0] rounded-xl p-6 sm:p-8 space-y-6">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                <CheckCircle2 className="w-4 h-4" />
                <span>Conta Google ligada: {user.email}</span>
              </div>
              <h1 className="text-2xl font-bold text-[#0F1F18] tracking-tight">
                Completar Configuração da Conta
              </h1>
              <p className="text-xs text-[#556960] leading-relaxed">
                Falta apenas definir o seu PIN de segurança, contacto e dados principais para activar a conta no FlowMenu.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOnboardingAccountType('restaurant')}
                className={`px-3 py-2.5 text-xs font-semibold rounded-lg border text-center cursor-pointer transition-colors ${
                  onboardingAccountType === 'restaurant'
                    ? 'border-[#0B3B2B] bg-[#F0FDF4] text-[#0B3B2B]'
                    : 'border-[#DDE4E0] bg-white text-[#475850] hover:bg-[#F8FAF9]'
                }`}
              >
                Sou Restaurante
              </button>
              <button
                type="button"
                onClick={() => setOnboardingAccountType('customer')}
                className={`px-3 py-2.5 text-xs font-semibold rounded-lg border text-center cursor-pointer transition-colors ${
                  onboardingAccountType === 'customer'
                    ? 'border-[#0B3B2B] bg-[#F0FDF4] text-[#0B3B2B]'
                    : 'border-[#DDE4E0] bg-white text-[#475850] hover:bg-[#F8FAF9]'
                }`}
              >
                Sou Cliente (Pedidos)
              </button>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="p-3.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-xs font-medium text-[#991B1B]"
              >
                {errorMessage}
              </div>
            )}

            <form onSubmit={(e) => void handleCompleteOnboarding(e)} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="onboarding-name" className="block text-xs font-semibold text-[#2A3B33]">
                  Nome completo *
                </label>
                <input
                  id="onboarding-name"
                  type="text"
                  autoComplete="name"
                  required
                  value={onboardingName}
                  onChange={(e) => setOnboardingName(e.target.value)}
                  placeholder="Ex.: Edvânio Tomás"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="onboarding-phone" className="block text-xs font-semibold text-[#2A3B33]">
                  Número de Telefone / WhatsApp *
                </label>
                <input
                  id="onboarding-phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  value={onboardingPhone}
                  onChange={(e) => setOnboardingPhone(e.target.value)}
                  placeholder="+244 923 000 000"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="onboarding-pin" className="block text-xs font-semibold text-[#2A3B33]">
                  PIN de Segurança (4 a 6 dígitos) *
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#556960] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="onboarding-pin"
                    type={showOnboardingPin ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]{4,6}"
                    maxLength={6}
                    required
                    value={onboardingPin}
                    onChange={(e) => setOnboardingPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Ex.: 1234"
                    className="w-full pl-9 pr-10 py-2.5 text-sm font-mono tracking-widest bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOnboardingPin((prev) => !prev)}
                    aria-label={showOnboardingPin ? 'Ocultar PIN' : 'Mostrar PIN'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#556960] hover:text-[#0F1F18] cursor-pointer"
                  >
                    {showOnboardingPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-[#556960]">
                  O PIN é guardado de forma encriptada para proteger acções sensíveis da conta.
                </p>
              </div>

              {onboardingAccountType === 'restaurant' && (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="onboarding-restaurant"
                      className="block text-xs font-semibold text-[#2A3B33]"
                    >
                      Nome do restaurante *
                    </label>
                    <input
                      id="onboarding-restaurant"
                      type="text"
                      required
                      value={onboardingRestaurantName}
                      onChange={(e) => setOnboardingRestaurantName(e.target.value)}
                      placeholder="Ex.: Cantina da Baía"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label htmlFor="onboarding-city" className="block text-xs font-semibold text-[#2A3B33]">
                        Cidade
                      </label>
                      <input
                        id="onboarding-city"
                        type="text"
                        list="angola-cities-onboarding"
                        value={onboardingCity}
                        onChange={(e) => setOnboardingCity(e.target.value)}
                        placeholder="Luanda"
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A]"
                      />
                      <datalist id="angola-cities-onboarding">
                        {ANGOLA_CITIES_SUGGESTIONS.map((city) => (
                          <option key={city} value={city} />
                        ))}
                      </datalist>
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="onboarding-neighborhood"
                        className="block text-xs font-semibold text-[#2A3B33]"
                      >
                        Bairro (opcional)
                      </label>
                      <input
                        id="onboarding-neighborhood"
                        type="text"
                        value={onboardingNeighborhood}
                        onChange={(e) => setOnboardingNeighborhood(e.target.value)}
                        placeholder="Ex.: Talatona"
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A]"
                      />
                    </div>
                  </div>

                  <p className="text-xs text-[#15803D] font-medium leading-relaxed">
                    Inclui <strong>0 Kz de implantação</strong> e{' '}
                    <strong>{FREE_TRIAL_DAYS} dias grátis</strong> no plano Pro para testar imediatamente.
                  </p>
                </>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {submitting ? 'A finalizar configuração...' : 'Concluir e Entrar'}
              </button>
            </form>

            <div className="pt-2 border-t border-[#EEF2F0] flex justify-center">
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#556960] hover:text-[#991B1B] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Usar outra conta</span>
              </button>
            </div>
          </div>
        ) : showOfflineUnlockCard && offlineVaultSummary ? (
          <div
            data-testid="offline-unlock-card"
            className="w-full max-w-md bg-white border border-[#DDE4E0] rounded-xl p-6 sm:p-8 space-y-5"
          >
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B3B2B]">
                {!isOnline ? (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-[#D97706]" />
                    <span>Sem ligação à internet · Cofre Encriptado</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>Acesso Rápido Offline com PIN</span>
                  </>
                )}
              </div>
              <h1 className="text-2xl font-bold text-[#0F1F18] tracking-tight">
                Desbloquear Sessão
              </h1>
              <p className="text-xs text-[#556960] leading-relaxed">
                Introduza o PIN de 4 a 6 dígitos configurado neste dispositivo para consultar os seus dados sem precisar de internet.
              </p>
            </div>

            <div className="bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-[#0F1F18] truncate">
                  {offlineVaultSummary.accountHintName}
                </p>
                <span className="text-[11px] font-semibold text-[#0B3B2B] shrink-0">
                  {offlineVaultSummary.accountRoleLabel}
                </span>
              </div>
              <p className="text-xs font-mono text-[#556960] truncate">
                {offlineVaultSummary.maskedEmail}
              </p>
              <p className="text-[11px] text-[#556960]">
                Válido até {offlineExpiresDateLabel} · {offlineVaultSummary.remainingAttempts}{' '}
                {offlineVaultSummary.remainingAttempts === 1
                  ? 'tentativa restante'
                  : 'tentativas restantes'}
              </p>
            </div>

            {sessionSyncNotice && (
              <div
                role="status"
                className="p-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-xs text-[#92400E]"
              >
                {sessionSyncNotice}
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                data-testid="offline-unlock-error"
                className="p-3.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-xs font-medium text-[#991B1B]"
              >
                {errorMessage}
              </div>
            )}

            <form onSubmit={(e) => void handleUnlockOffline(e)} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="offline-unlock-pin" className="block text-xs font-semibold text-[#2A3B33]">
                  PIN do dispositivo (4 a 6 dígitos)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#556960] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="offline-unlock-pin"
                    type={showOfflinePin ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]{4,6}"
                    maxLength={6}
                    autoFocus
                    required
                    disabled={lockCountdownSec > 0 || unlockingOffline}
                    value={offlinePin}
                    onChange={(e) => setOfflinePin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••"
                    className="w-full pl-9 pr-10 py-2.5 text-base font-mono tracking-[0.35em] bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A] disabled:bg-[#F4F6F5]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOfflinePin((prev) => !prev)}
                    aria-label={showOfflinePin ? 'Ocultar PIN' : 'Mostrar PIN'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#556960] hover:text-[#0F1F18] cursor-pointer"
                  >
                    {showOfflinePin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={unlockingOffline || lockCountdownSec > 0}
                data-testid="offline-unlock-submit"
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {lockCountdownSec > 0
                  ? `Bloqueado temporariamente (${lockCountdownSec}s)`
                  : unlockingOffline
                    ? 'A desencriptar...'
                    : 'Desbloquear Sessão Offline'}
              </button>
            </form>

            <div className="pt-3 border-t border-[#EEF2F0] flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setPreferOfflineUnlock(false);
                }}
                className="font-semibold text-[#0B3B2B] hover:underline cursor-pointer"
              >
                Entrar com email / Google
              </button>
              <button
                type="button"
                onClick={() => void handleForgetOfflineDevice()}
                className="inline-flex items-center gap-1 font-medium text-[#991B1B] hover:underline cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Esquecer dispositivo</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            className={
              activeTab === 'login' && bootstrapStatus?.demoAccountsEnabled
                ? 'w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
                : 'w-full max-w-md'
            }
          >
            <div
              className={`${
                activeTab === 'login' && bootstrapStatus?.demoAccountsEnabled ? 'lg:col-span-6' : 'w-full'
              } bg-white border border-[#DDE4E0] rounded-xl p-6 sm:p-8 space-y-6`}
            >
            <div className="space-y-1">
              <p className="text-xs font-medium text-[#556960]">FlowBusiness · Acesso Seguro</p>
              <h1 className="text-2xl font-bold text-[#0F1F18] tracking-tight">
                {activeTab === 'login'
                  ? 'Entrar no FlowMenu'
                  : activeTab === 'register'
                    ? accountType === 'customer'
                      ? 'Criar Conta de Cliente'
                      : 'Criar Conta de Restaurante'
                    : activeTab === 'forgot'
                      ? 'Recuperar Palavra-passe'
                      : activeTab === 'reset'
                        ? 'Definir Nova Palavra-passe'
                        : 'Configurar Super Admin'}
              </h1>
            </div>

            {sessionSyncNotice && (
              <div
                role="status"
                className="p-3.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-xs text-[#92400E]"
              >
                {sessionSyncNotice}
              </div>
            )}

            {hasUsableOfflineVault && offlineVaultSummary && (
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setPreferOfflineUnlock(true);
                }}
                data-testid="switch-to-offline-unlock-btn"
                className="w-full px-3.5 py-3 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] hover:bg-[#DCFCE7] text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0B3B2B]">
                    Desbloquear com PIN Offline ({offlineVaultSummary.maskedEmail})
                  </p>
                  <p className="text-[11px] text-[#166534] truncate">
                    Cofre encriptado pronto neste dispositivo {!isOnline ? '(sem internet)' : ''}
                  </p>
                </div>
                <KeyRound className="w-4 h-4 text-[#16A34A] shrink-0" />
              </button>
            )}

            {!isOnline && !hasUsableOfflineVault && (
              <div className="p-3.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-xs text-[#92400E] flex items-start gap-2.5">
                <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                <div>
                  <p className="font-semibold">Sem ligação à internet</p>
                  <p className="mt-0.5 leading-relaxed">
                    Para iniciar sessão pela primeira vez neste dispositivo é necessária ligação à internet. Depois pode activar o acesso rápido offline com PIN.
                  </p>
                </div>
              </div>
            )}

            {bootstrapStatus && !bootstrapStatus.databaseConfigured && isOnline && (
              <div className="p-4 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-xs text-[#92400E] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                <div>
                  <p className="font-semibold">Base de dados PostgreSQL por configurar</p>
                  <p className="mt-1 leading-relaxed">
                    Configure <code className="font-mono">DATABASE_URL</code> (Neon) e{' '}
                    <code className="font-mono">JWT_SECRET</code> nas variáveis de ambiente da Vercel e faça{' '}
                    <strong>Redeploy</strong> — as tabelas são criadas automaticamente sem precisar de computador.
                  </p>
                </div>
              </div>
            )}

            {(activeTab === 'login' || activeTab === 'register') && (
              <div
                role="tablist"
                aria-label="Modo de autenticação"
                className="grid grid-cols-2 gap-1 p-1 bg-[#E7ECEA] rounded-lg"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'login'}
                  onClick={() => switchTab('login')}
                  className={`min-h-[42px] sm:min-h-0 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    activeTab === 'login'
                      ? 'bg-white text-[#0B3B2B] shadow-xs'
                      : 'text-[#475850] hover:text-[#0F1F18]'
                  }`}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'register'}
                  onClick={() => switchTab('register')}
                  className={`min-h-[42px] sm:min-h-0 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    activeTab === 'register'
                      ? 'bg-white text-[#0B3B2B] shadow-xs'
                      : 'text-[#475850] hover:text-[#0F1F18]'
                  }`}
                >
                  Criar Conta
                </button>
              </div>
            )}

            {activeTab === 'register' && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAccountType('customer')}
                  className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-lg border text-center cursor-pointer transition-colors ${
                    accountType === 'customer'
                      ? 'border-[#0B3B2B] bg-[#F0FDF4] text-[#0B3B2B]'
                      : 'border-[#DDE4E0] bg-white text-[#475850] hover:bg-[#F8FAF9]'
                  }`}
                >
                  Sou Cliente (Pedidos)
                </button>
                <button
                  type="button"
                  onClick={() => setAccountType('restaurant')}
                  className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-lg border text-center cursor-pointer transition-colors ${
                    accountType === 'restaurant'
                      ? 'border-[#0B3B2B] bg-[#F0FDF4] text-[#0B3B2B]'
                      : 'border-[#DDE4E0] bg-white text-[#475850] hover:bg-[#F8FAF9]'
                  }`}
                >
                  Sou Restaurante
                </button>
              </div>
            )}

            {bootstrapStatus?.canBootstrapSuperAdmin && activeTab !== 'bootstrap' && (
              <button
                type="button"
                onClick={() => switchTab('bootstrap')}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DDE4E0] bg-[#F8FAF9] hover:bg-[#EFF3F1] text-left flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Shield className="w-4 h-4 text-[#0B3B2B] shrink-0" />
                <span className="text-xs font-medium text-[#0B3B2B]">
                  Primeira execução: criar conta Super Admin da FlowBusiness
                </span>
              </button>
            )}

            {activeTab === 'bootstrap' && (
              <div className="p-3.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] text-xs text-[#166534] leading-relaxed">
                Se já criou um restaurante com o seu email, pode usar esse <strong>mesmo email e palavra-passe</strong> para activar esta conta como Super Admin sem perder o restaurante.
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="p-3.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] text-xs font-medium text-[#166534]"
              >
                {successMessage}
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="p-3.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-xs font-medium text-[#991B1B]"
              >
                {errorMessage}
              </div>
            )}

            {activeTab !== 'bootstrap' && activeTab !== 'forgot' && activeTab !== 'reset' && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => void handleGoogleLogin()}
                  disabled={googleBusy || submitting}
                  className="w-full min-h-[46px] py-2.5 px-4 text-sm font-semibold text-[#0F1F18] bg-white hover:bg-[#F8FAF9] border border-[#DDE4E0] rounded-xl flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer active:scale-[0.99]"
                >
                  <GoogleIcon />
                  <span>{googleBusy ? 'A ligar ao Google...' : 'Continuar com Google'}</span>
                </button>

                <div className="relative flex items-center py-0.5">
                  <div className="flex-grow border-t border-[#E7ECEA]" />
                  <span className="shrink-0 mx-3 text-[11px] font-medium text-[#6A7B73]">
                    ou com email e palavra-passe
                  </span>
                  <div className="flex-grow border-t border-[#E7ECEA]" />
                </div>
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
              {(activeTab === 'register' || activeTab === 'bootstrap') && (
                <div className="space-y-1.5">
                  <label htmlFor="auth-name" className="block text-xs font-semibold text-[#2A3B33]">
                    Nome completo
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex.: Edvânio Tomás"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>
              )}

              {activeTab === 'forgot' && (
                <div className="p-3.5 rounded-lg border border-[#DDE4E0] bg-[#F8FAF9] text-xs text-[#2A3B33] leading-relaxed">
                  Não enviamos emails automáticos. Após submeter o pedido, contacte o administrador da{' '}
                  <strong>FlowBusiness</strong> pelos canais oficiais para validar a sua identidade e receber um código temporário de 8 dígitos (válido por 10 minutos).
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="auth-email" className="block text-xs font-semibold text-[#2A3B33]">
                  Endereço de email da conta
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={accountType === 'customer' ? 'cliente@email.ao' : 'nome@restaurante.ao'}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A]"
                />
              </div>

              {activeTab === 'reset' && (
                <div className="space-y-1.5">
                  <label htmlFor="auth-recovery-code" className="block text-xs font-semibold text-[#2A3B33]">
                    Código de verificação (8 dígitos)
                  </label>
                  <input
                    id="auth-recovery-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    required
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder="00000000"
                    className="w-full px-3.5 py-2.5 text-sm font-mono tracking-[0.22em] bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] placeholder:tracking-normal focus:outline-2 focus:outline-[#16A34A]"
                  />
                  <p className="text-[11px] text-[#556960]">
                    Introduza o código emitido pelo administrador autorizado da FlowBusiness. Expira em 10 minutos e só pode ser usado uma vez.
                  </p>
                </div>
              )}

              {activeTab === 'register' && (
                <div className="space-y-1.5">
                  <label htmlFor="auth-phone" className="block text-xs font-semibold text-[#2A3B33]">
                    Telefone / WhatsApp (opcional)
                  </label>
                  <input
                    id="auth-phone"
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+244 923 000 000"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A]"
                  />
                </div>
              )}

              {activeTab !== 'forgot' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="auth-password" className="block text-xs font-semibold text-[#2A3B33]">
                      {activeTab === 'reset' ? 'Nova palavra-passe' : 'Palavra-passe'}
                    </label>
                    {activeTab === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchTab('forgot')}
                        data-testid="forgot-password-link"
                        className="text-xs font-semibold text-[#0B3B2B] hover:underline cursor-pointer"
                      >
                        Esqueceu-se da palavra-passe?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={activeTab === 'login' ? 'current-password' : 'new-password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={activeTab === 'login' ? '••••••••' : 'Mínimo 8 caracteres'}
                      className="w-full min-h-[44px] pl-3.5 pr-12 py-2.5 text-sm bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                      className="absolute right-0.5 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-[#556960] hover:text-[#0F1F18] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {activeTab === 'register' && accountType === 'restaurant' && (
                <div className="space-y-1.5">
                  <label htmlFor="auth-restaurant" className="block text-xs font-semibold text-[#2A3B33]">
                    Nome do restaurante
                  </label>
                  <input
                    id="auth-restaurant"
                    type="text"
                    value={restaurantName}
                    onChange={(e) => setRestaurantName(e.target.value)}
                    placeholder="Ex.: Cantina da Baía"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#DDE4E0] rounded-lg text-[#0F1F18] placeholder:text-[#86978E] focus:outline-2 focus:outline-[#16A34A]"
                  />
                  <p className="text-xs text-[#15803D] font-medium leading-relaxed">
                    Autogestão imediata: <strong>0 Kz de implantação</strong> e{' '}
                    <strong>{FREE_TRIAL_DAYS} dias grátis</strong> no plano Pro ao indicar o nome do restaurante.
                  </p>
                </div>
              )}

              {(activeTab === 'login' || activeTab === 'register') && (
                <label className="flex items-start gap-2.5 text-xs text-[#2A3B33] cursor-pointer select-none">
                  <input
                    id="auth-remember-me"
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-[#CBD5D0] accent-[#0B3B2B] cursor-pointer"
                  />
                  <span className="leading-snug">
                    <span className="font-semibold">Manter sessão ativa</span>
                    <span className="block text-[11px] text-[#556960]">
                      Evita ter de iniciar sessão novamente neste dispositivo durante 30 dias.
                    </span>
                  </span>
                </label>
              )}

              <button
                type="submit"
                disabled={submitting || googleBusy || demoBusyKey !== null}
                className="w-full min-h-[46px] py-2.5 px-4 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] disabled:opacity-60 rounded-xl transition-colors cursor-pointer active:scale-[0.99]"
              >
                {submitting
                  ? 'A processar...'
                  : activeTab === 'login'
                    ? 'Iniciar Sessão'
                    : activeTab === 'register'
                      ? 'Criar Conta'
                      : activeTab === 'forgot'
                        ? 'Solicitar código ao administrador'
                        : activeTab === 'reset'
                          ? 'Actualizar palavra-passe'
                          : 'Criar Super Admin'}
              </button>

              {(activeTab === 'forgot' || activeTab === 'reset') && (
                <div className="flex items-center justify-between pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => switchTab('login')}
                    className="font-semibold text-[#475850] hover:text-[#0B3B2B] cursor-pointer"
                  >
                    Voltar para entrar
                  </button>
                  {activeTab === 'forgot' ? (
                    <button
                      type="button"
                      onClick={() => switchTab('reset')}
                      data-testid="already-have-code-btn"
                      className="font-semibold text-[#0B3B2B] hover:underline cursor-pointer"
                    >
                      Já tenho o código de 8 dígitos
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => switchTab('forgot')}
                      className="font-semibold text-[#0B3B2B] hover:underline cursor-pointer"
                    >
                      Pedir novo código
                    </button>
                  )}
                </div>
              )}
            </form>
            </div>

            {activeTab === 'login' && Boolean(bootstrapStatus?.demoAccountsEnabled) && (
              <section
                aria-labelledby="demo-quick-access-heading"
                data-testid="demo-quick-access-panel"
                className="lg:col-span-6 bg-white border border-[#DDE4E0] rounded-xl p-6 sm:p-8 space-y-5"
              >
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#556960]">
                    Modo Demonstração
                  </p>
                  <h2
                    id="demo-quick-access-heading"
                    className="text-lg font-bold text-[#0F1F18] tracking-tight"
                  >
                    Acesso rápido por perfil
                  </h2>
                  <p className="text-xs text-[#556960] leading-relaxed">
                    Entre com um clique para mostrar cada plano de restaurante ou testar a experiência completa do cliente.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#556960]">
                    Restaurantes por plano
                  </p>
                  <div className="space-y-2">
                    {DEMO_RESTAURANT_ACCOUNTS.map((entry) => {
                      const isBusy = demoBusyKey === entry.accountKey;
                      return (
                        <button
                          key={entry.accountKey}
                          type="button"
                          onClick={() => void handleDemoLogin(entry.accountKey)}
                          disabled={!isOnline || submitting || googleBusy || demoBusyKey !== null}
                          data-testid={`demo-login-${entry.accountKey.toLowerCase()}`}
                          className="w-full text-left px-4 py-3 rounded-xl border border-[#DDE4E0] bg-white hover:border-[#0B3B2B] hover:bg-[#F8FAF9] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 text-xs font-semibold">
                              <span className="text-[#0B3B2B]">{entry.planLabel}</span>
                              <span className="text-[#8FA097]" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-[#556960]">{entry.priceLabel}</span>
                            </div>
                            <p className="text-sm font-bold text-[#0F1F18] truncate">
                              {entry.title}
                            </p>
                            <p className="text-xs text-[#556960] leading-snug">
                              {entry.summary}
                            </p>
                          </div>
                          <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-[#0B3B2B] whitespace-nowrap">
                            <span>{isBusy ? 'A entrar...' : 'Entrar'}</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-4 border-t border-[#EEF2F0] space-y-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#556960]">
                    Experiência do cliente
                  </p>
                  <div className="space-y-2">
                    {DEMO_CUSTOMER_ACCOUNTS.map((entry) => {
                      const isBusy = demoBusyKey === entry.accountKey;
                      return (
                        <button
                          key={entry.accountKey}
                          type="button"
                          onClick={() => void handleDemoLogin(entry.accountKey)}
                          disabled={!isOnline || submitting || googleBusy || demoBusyKey !== null}
                          data-testid={`demo-login-${entry.accountKey.toLowerCase()}`}
                          className="w-full text-left px-4 py-3 rounded-xl border border-[#DDE4E0] bg-white hover:border-[#0B3B2B] hover:bg-[#F8FAF9] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 text-xs font-semibold">
                              <span className="text-[#0B3B2B]">{entry.planLabel}</span>
                              <span className="text-[#8FA097]" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-[#556960]">{entry.priceLabel}</span>
                            </div>
                            <p className="text-sm font-bold text-[#0F1F18] truncate">
                              {entry.title}
                            </p>
                            <p className="text-xs text-[#556960] leading-snug">
                              {entry.summary}
                            </p>
                          </div>
                          <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-[#0B3B2B] whitespace-nowrap">
                            <span>{isBusy ? 'A entrar...' : 'Entrar'}</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!isOnline && (
                  <p className="text-[11px] text-[#92400E] leading-relaxed">
                    Ligue-se à internet para iniciar uma conta de demonstração pela primeira vez neste dispositivo.
                  </p>
                )}
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
