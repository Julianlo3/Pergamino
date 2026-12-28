import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  headerAction?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  fullHeight?: boolean;
}

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  headerAction,
  footer,
  children,
  fullHeight = false,
}: BottomSheetProps) {
  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="animate-fade-in fixed inset-0 bg-black/55 backdrop-blur-[2px]"
      />

      {/* Sheet container */}
      <div
        className={`animate-sheet-up relative z-10 flex w-full max-w-md flex-col overflow-hidden rounded-t-[26px] bg-white ring-1 ring-black/5 shadow-[0_-10px_40px_rgba(17,24,20,0.2)] sm:rounded-[26px] sm:shadow-2xl ${
          fullHeight ? 'max-h-[92dvh] min-h-[55dvh]' : 'max-h-[88dvh]'
        }`}
      >
        {/* Drag handle (mobile visual cue) */}
        <div className="flex shrink-0 justify-center pt-2.5 pb-1 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-[#c9d0ca]" />
        </div>

        {(title || headerAction) && (
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#edf0ec] px-5 pt-2 pb-3.5 sm:pt-4">
            <div className="min-w-0">
              {title && (
                <h2 className="truncate text-[17px] font-bold tracking-[-0.01em] text-[#111814]">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="mt-0.5 truncate text-xs text-[#5a655e]">
                  {subtitle}
                </p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {headerAction}
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f1f3f0] text-[#434e47] transition active:scale-95 active:bg-[#e4e7e2]"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {children}
        </div>

        {footer && (
          <div className="shrink-0 border-t border-[#edf0ec] bg-white px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
        {!footer && (
          <div className="h-[env(safe-area-inset-bottom)] shrink-0 bg-white" />
        )}
      </div>
    </div>
  );
}
