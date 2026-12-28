import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export interface ToastProps {
  message: string | null;
  tone?: 'success' | 'error';
  onDismiss: () => void;
  durationMs?: number;
}

export function Toast({
  message,
  tone = 'success',
  onDismiss,
  durationMs = 3600,
}: ToastProps) {
  useEffect(() => {
    if (!message || tone === 'error') return;
    const id = window.setTimeout(onDismiss, durationMs);
    return () => window.clearTimeout(id);
  }, [message, tone, durationMs, onDismiss]);

  if (!message) return null;

  const isError = tone === 'error';

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4"
      style={{ top: 'calc(4.1rem + env(safe-area-inset-top))' }}
    >
      <div
        role="status"
        aria-live={isError ? 'assertive' : 'polite'}
        className={`animate-toast-in pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-2xl px-4 py-3 text-[13px] font-medium ring-1 shadow-[0_12px_32px_rgba(17,24,20,0.28)] ${
          isError
            ? 'bg-[#2e1017] text-white ring-rose-400/25'
            : 'bg-[#111814] text-white ring-white/15'
        }`}
      >
        {isError ? (
          <AlertCircle className="h-4.5 w-4.5 shrink-0 text-rose-400" />
        ) : (
          <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-[#72d69f]" />
        )}
        <span className="min-w-0 flex-1 leading-snug">{message}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Cerrar aviso"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/75 active:bg-white/10"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
