import { AlertCircle, Coffee, RefreshCw } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { isSupabaseConfigured } from './lib/supabase';
import { LoginScreen } from './components/LoginScreen';
import { AppShell } from './components/AppShell';

function AppGate() {
  const { session, profile, loading, profileError, signOut, refreshProfile } =
    useAuth();

  if (!isSupabaseConfigured) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#f4f5f3] p-5">
        <div className="w-full max-w-sm rounded-[24px] bg-white p-6 text-center shadow-[0_2px_16px_rgba(17,24,20,0.06)]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-[#111814]">
            Falta configuración
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#5a655e]">
            Configura <code>VITE_SUPABASE_URL</code> y{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> en <code>.env.local</code> o en
            Vercel.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[#f4f5f3] p-4">
        <div className="flex h-14 w-14 items-center justify-center rounded-[18px] bg-[#173c2d] shadow-[0_8px_24px_rgba(23,60,45,0.2)]">
          <Coffee className="h-7 w-7 animate-pulse text-[#f4d3a1]" />
        </div>
        <p className="mt-4 text-sm font-medium text-[#5a655e]">
          Abriendo Pergamino...
        </p>
      </div>
    );
  }

  if (!session) {
    return <LoginScreen />;
  }

  if (profileError || !profile) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#f4f5f3] p-5">
        <div className="w-full max-w-sm rounded-[24px] bg-white p-6 text-center shadow-[0_2px_16px_rgba(17,24,20,0.06)]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-[#111814]">
            Perfil no disponible
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#5a655e]">
            {profileError ??
              'No encontramos un perfil activo para tu cuenta.'}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-[14px] bg-[#eceee9] px-3 py-2 text-sm font-semibold text-[#111814] active:bg-[#dfe2dc]"
            >
              <RefreshCw className="h-4 w-4" />
              Reintentar
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="min-h-[48px] rounded-[14px] bg-[#173c2d] px-3 py-2 text-sm font-semibold text-white active:bg-[#102c21]"
            >
              Salir
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!profile.active) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#f4f5f3] p-5">
        <div className="w-full max-w-sm rounded-[24px] bg-white p-6 text-center shadow-[0_2px_16px_rgba(17,24,20,0.06)]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-[#111814]">
            Acceso desactivado
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#5a655e]">
            Tu cuenta fue deshabilitada por el administrador de la finca.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-5 min-h-[48px] w-full rounded-[14px] bg-[#173c2d] px-4 py-2.5 text-sm font-semibold text-white active:bg-[#102c21]"
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }

  return <AppShell />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppGate />
    </AuthProvider>
  );
}
