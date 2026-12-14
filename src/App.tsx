import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Coffee,
  Database,
  Download,
  RefreshCw,
  Smartphone,
  WifiOff,
  AlertCircle,
} from 'lucide-react';
import {
  checkSupabaseConnection,
  isSupabaseConfigured,
  type ConnectionCheckResult,
} from './lib/supabase';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

export default function App() {
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(isRunningStandalone);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [checkingDb, setCheckingDb] = useState(false);
  const [dbStatus, setDbStatus] = useState<ConnectionCheckResult | null>(null);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    };
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleTestConnection = async () => {
    setCheckingDb(true);
    const result = await checkSupabaseConnection();
    setDbStatus(result);
    setCheckingDb(false);
  };

  useEffect(() => {
    void handleTestConnection();
  }, []);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  return (
    <div className="min-h-dvh bg-[#faf7f2] px-4 py-6 text-stone-900">
      <main className="mx-auto flex w-full max-w-md flex-col gap-4">
        <header className="rounded-2xl bg-[#1b4332] p-5 text-[#faf7f2] shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#2d6a4f]">
              <Coffee className="h-7 w-7 text-[#f4d3a1]" />
            </div>
            <div>
              <span className="text-xs font-medium uppercase tracking-wider text-[#b7e4c7]">
                Fase 0 • Base PWA
              </span>
              <h1 className="text-2xl font-bold leading-tight">Pergamino</h1>
            </div>
          </div>
          <p className="mt-3 text-sm text-[#d8f3dc]">
            Gestión diaria de recolección, beneficio, inventario y finanzas de
            la finca cafetera.
          </p>
        </header>

        {!isOnline && (
          <div className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
            <WifiOff className="h-5 w-5 shrink-0" />
            <span>Sin conexión a internet en este momento.</span>
          </div>
        )}

        <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <div className="flex items-start gap-3">
            <Smartphone className="mt-0.5 h-6 w-6 shrink-0 text-[#1b4332]" />
            <div className="flex-1">
              <h2 className="text-base font-semibold">Instalación en celular</h2>
              {isInstalled ? (
                <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  App abierta en modo instalado.
                </p>
              ) : (
                <p className="mt-1 text-sm text-stone-600">
                  En Android (Chrome) toca <strong>Instalar app</strong> en el
                  menú del navegador. En iPhone (Safari) toca{' '}
                  <strong>Compartir → Agregar a inicio</strong>.
                </p>
              )}

              {installPrompt && !isInstalled && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1b4332] px-4 py-3 text-base font-semibold text-white active:bg-[#143326]"
                >
                  <Download className="h-5 w-5" />
                  Instalar en este celular
                </button>
              )}
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <div className="flex items-start gap-3">
            <Database className="mt-0.5 h-6 w-6 shrink-0 text-[#5c3a21]" />
            <div className="flex-1">
              <h2 className="text-base font-semibold">Conexión con Supabase</h2>

              {!isSupabaseConfigured ? (
                <div className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                  <p className="flex items-center gap-1.5 font-medium">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    Pendiente configurar credenciales
                  </p>
                  <p className="mt-1 text-xs text-amber-800">
                    Agrega <code>VITE_SUPABASE_URL</code> y{' '}
                    <code>VITE_SUPABASE_ANON_KEY</code> en <code>.env.local</code>{' '}
                    (y en Vercel cuando publiques).
                  </p>
                </div>
              ) : (
                <div
                  className={`mt-2 rounded-xl p-3 text-sm ${
                    dbStatus?.ok
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-rose-50 text-rose-800'
                  }`}
                >
                  <p className="flex items-center gap-1.5 font-medium">
                    {dbStatus?.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="h-4 w-4 shrink-0" />
                    )}
                    {dbStatus?.message ?? 'Verificando conexión...'}
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={handleTestConnection}
                disabled={checkingDb}
                className="mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-sm font-semibold text-stone-800 active:bg-stone-100 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${checkingDb ? 'animate-spin' : ''}`}
                />
                {checkingDb ? 'Probando conexión...' : 'Probar conexión'}
              </button>
            </div>
          </div>
        </section>

        <footer className="rounded-2xl border border-stone-200/80 bg-stone-100/70 p-4 text-xs text-stone-600">
          <p className="font-semibold text-stone-700">Siguiente paso (HITL):</p>
          <p className="mt-1">
            Conectar tu repositorio en Vercel, abrir la URL desde tu celular,
            instalarla en la pantalla de inicio y confirmar conexión con
            Supabase antes de pasar a la Fase 1.
          </p>
        </footer>
      </main>
    </div>
  );
}
