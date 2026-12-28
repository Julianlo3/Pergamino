import { useEffect } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open || loading) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-5"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        aria-hidden="true"
        onClick={() => {
          if (!loading) onCancel();
        }}
        className="animate-fade-in fixed inset-0 bg-black/60 backdrop-blur-[2px]"
      />
      <div className="animate-dialog-in relative z-10 w-full max-w-sm rounded-[24px] bg-white p-5 ring-1 ring-black/5 shadow-[0_24px_64px_rgba(17,24,20,0.34)]">
        <h3 className="text-[17px] font-bold tracking-[-0.01em] text-[#111814]">
          {title}
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-[#4f5a53]">{message}</p>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="min-h-[48px] rounded-[14px] bg-[#eceee9] px-4 py-2.5 text-sm font-semibold text-[#111814] transition active:scale-[0.98] active:bg-[#dfe2dc] disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`min-h-[48px] rounded-[14px] px-4 py-2.5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-50 ${
              danger
                ? 'bg-[#be123c] active:bg-[#9f1239]'
                : 'bg-[#173c2d] active:bg-[#102c21]'
            }`}
          >
            {loading ? 'Guardando...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
