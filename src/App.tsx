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
      <div className="flex min-h-dvh items-center justify-center bg-[#faf7f2] p-4">
        <div className="w-full max-w-sm rounded-2xl border border-amber-200 bg-white p-5 text-center shadow-xs">
          <AlertCircle className="mx-auto h-10 w-10 text-amber-600" />
          <h1 className="mt-3 text-lg font-bold text-stone-900">
            Faltan variables de Supabase
          </h1>
          <p className="mt-1.5 text-sm text-stone-600">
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
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[#faf7f2] p-4 text-stone-600">
        <Coffee className="h-10 w-10 animate-pulse text-[#1b4332]" />
        <p className="mt-3 text-sm font-medium">Cargando Pergamino...</p>
      </div>
    );
  }

  if (!session) {
    return <LoginScreen />;
  }

  if (profileError || !profile) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#faf7f2] p-4">
        <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <AlertCircle className="h-8 w-8 text-amber-600" />
          <h1 className="mt-3 text-lg font-bold text-stone-900">
            Perfil no disponible
          </h1>
          <p className="mt-1.5 text-sm text-stone-600">
            {profileError ??
              'No encontramos un perfil activo para tu cuenta en Supabase.'}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-semibold text-stone-800"
            >
              <RefreshCw className="h-4 w-4" />
              Reintentar
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="min-h-[44px] rounded-xl bg-[#1b4332] px-3 py-2 text-sm font-semibold text-white"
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
      <div className="flex min-h-dvh items-center justify-center bg-[#faf7f2] p-4">
        <div className="w-full max-w-sm rounded-2xl border border-rose-200 bg-white p-5 text-center shadow-xs">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-3 text-lg font-bold text-stone-900">
            Usuario desactivado
          </h1>
          <p className="mt-1.5 text-sm text-stone-600">
            Tu acceso fue deshabilitado por el administrador de la finca.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-4 min-h-[48px] w-full rounded-xl bg-[#1b4332] px-4 py-2.5 text-sm font-semibold text-white"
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
