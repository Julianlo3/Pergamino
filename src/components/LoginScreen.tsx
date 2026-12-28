import { useState } from 'react';
import { AlertCircle, Coffee } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

function GoogleIcon() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function LoginScreen() {
  const { signInWithGoogle, oauthError, clearOAuthError } = useAuth();
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visibleError = error ?? oauthError;

  const handleGoogleLogin = async () => {
    setError(null);
    clearOAuthError();
    setGoogleLoading(true);
    const errMsg = await signInWithGoogle();
    if (errMsg) {
      setError(errMsg);
      setGoogleLoading(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col justify-between bg-[#f4f5f3] px-6 pt-safe pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div />

      <div className="mx-auto w-full max-w-sm">
        <div className="mb-10 flex flex-col items-start">
          <div className="flex h-14 w-14 items-center justify-center rounded-[18px] bg-[#173c2d] shadow-[0_10px_28px_rgba(23,60,45,0.22)]">
            <Coffee className="h-7 w-7 text-[#f4d3a1]" />
          </div>

          <h1 className="mt-6 text-[34px] font-extrabold leading-[1.08] tracking-[-0.03em] text-[#111814]">
            Pergamino
          </h1>
          <p className="mt-2.5 text-[15px] leading-relaxed text-[#5a655e]">
            Lleva el control diario de recolección, café, gastos y ventas de tu
            finca en un solo lugar.
          </p>
        </div>

        {visibleError && (
          <div className="mb-4 flex items-start gap-2.5 rounded-2xl bg-rose-50 px-4 py-3 text-[13px] leading-snug text-rose-800">
            <AlertCircle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-rose-600" />
            <span>{visibleError}</span>
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleGoogleLogin()}
          disabled={googleLoading}
          className="flex min-h-[56px] w-full items-center justify-center gap-3 rounded-[16px] bg-white px-5 py-3.5 text-[15px] font-semibold text-[#111814] shadow-[0_2px_12px_rgba(17,24,20,0.08)] ring-1 ring-[#e2e5e0] transition active:scale-[0.985] active:bg-[#f7f8f6] disabled:opacity-60"
        >
          <GoogleIcon />
          {googleLoading ? 'Conectando...' : 'Continuar con Google'}
        </button>

        <p className="mt-4 text-center text-xs text-[#7c8780]">
          Solo cuentas autorizadas por el dueño de la finca.
        </p>
      </div>

      <p className="text-center text-[11px] font-medium text-[#9aa39d]">
        Pergamino · Gestión Cafetera
      </p>
    </div>
  );
}
