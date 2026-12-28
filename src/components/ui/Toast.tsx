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
      role="status"
      aria-live={isError ? 'assertive' : 'polite'}
      className={`animate-toast-in fixed left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 items-center gap-2.5 rounded-2xl px-4 py-3 text-[13px] font-medium shadow-lg ${
        isError
          ? 'bg-[#2b1016] text-rose-100'
          : 'bg-[#111814] text-[#f4f5f3]'
      }`}
      style={{ bottom: 'calc(5.25rem + env(safe-area-inset-bottom))' }}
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
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/70 active:bg-white/10"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
