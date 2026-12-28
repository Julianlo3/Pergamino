import { Plus } from 'lucide-react';

interface FabProps {
  onClick: () => void;
  label: string;
}

export function Fab({ onClick, label }: FabProps) {
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-30 flex justify-end px-4"
      style={{ bottom: 'calc(5.25rem + env(safe-area-inset-bottom))' }}
    >
      <div className="mx-auto flex w-full max-w-md justify-end">
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          className="pointer-events-auto flex h-14 items-center gap-2 rounded-full bg-[#173c2d] px-5 text-sm font-semibold text-white shadow-[0_8px_24px_rgba(23,60,45,0.32)] transition active:scale-95 active:bg-[#102c21]"
        >
          <Plus className="h-5 w-5 stroke-[2.5]" />
          <span>{label}</span>
        </button>
      </div>
    </div>
  );
}
