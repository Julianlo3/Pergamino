import { useState, type FormEvent } from 'react';
import { Coffee, Lock, Mail, AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Ingresa tu correo y contraseña.');
      return;
    }

    setSubmitting(true);
    const errMsg = await signIn(email, password);
    if (errMsg) {
      setError(errMsg);
    }
    setSubmitting(false);
  };

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-[#faf7f2] px-4 py-8">
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#1b4332] shadow-md">
            <Coffee className="h-9 w-9 text-[#f4d3a1]" />
          </div>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-stone-900">
            Pergamino
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Acceso privado para el equipo de la finca
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
        >
          <div className="space-y-4">
            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-sm font-semibold text-stone-700"
              >
                Correo electrónico
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-stone-400" />
                <input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nombre@correo.com"
                  className="min-h-[48px] w-full rounded-xl border border-stone-300 bg-stone-50 py-3 pr-3.5 pl-11 text-base text-stone-900 outline-none focus:border-[#1b4332] focus:bg-white"
                  required
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-sm font-semibold text-stone-700"
              >
                Contraseña
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-stone-400" />
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[48px] w-full rounded-xl border border-stone-300 bg-stone-50 py-3 pr-3.5 pl-11 text-base text-stone-900 outline-none focus:border-[#1b4332] focus:bg-white"
                  required
                />
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="min-h-[52px] w-full rounded-xl bg-[#1b4332] px-4 py-3 text-base font-semibold text-white shadow-xs active:bg-[#143326] disabled:opacity-60"
            >
              {submitting ? 'Ingresando...' : 'Iniciar sesión'}
            </button>
          </div>
        </form>

        <p className="mt-5 text-center text-xs text-stone-500">
          ¿Necesitas acceso? Pide al dueño de la finca que habilite tu usuario.
        </p>
      </div>
    </div>
  );
}
