import { useMemo, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { Worker } from '../../types/database';
import { AvatarInitials } from './AvatarInitials';

function normalizeText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

interface WorkerPickerProps {
  workers: Worker[];
  value: string;
  onChange: (workerId: string) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Shows an extra "Todos" clear row at the top (useful inside Filters). */
  allowAllLabel?: string;
  /** Extra inactive worker to preserve when editing an old record. */
  extraWorker?: Worker | null;
}

export function WorkerPicker({
  workers,
  value,
  onChange,
  disabled = false,
  placeholder = 'Buscar ayudante...',
  allowAllLabel,
  extraWorker,
}: WorkerPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const allWorkers = useMemo(() => {
    if (extraWorker && !workers.some((w) => w.id === extraWorker.id)) {
      return [...workers, extraWorker];
    }
    return workers;
  }, [workers, extraWorker]);

  const selectedWorker = useMemo(
    () => allWorkers.find((w) => w.id === value) ?? null,
    [allWorkers, value]
  );

  const filteredWorkers = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return allWorkers;
    return allWorkers.filter((w) => {
      const nameMatch = normalizeText(w.name).includes(q);
      const phoneMatch = normalizeText(w.phone ?? '').includes(q);
      return nameMatch || phoneMatch;
    });
  }, [allWorkers, query]);

  const handleSelect = (id: string) => {
    onChange(id);
    setOpen(false);
    setQuery('');
  };

  if (disabled) {
    return (
      <div className="field-base flex items-center gap-2.5 bg-[#eceee9] text-[#5a655e]">
        {selectedWorker ? (
          <>
            <AvatarInitials
              name={selectedWorker.name}
              size="sm"
              muted={!selectedWorker.active}
            />
            <span className="truncate text-sm font-semibold">
              {selectedWorker.name}
              {!selectedWorker.active ? ' (inactivo)' : ''}
            </span>
          </>
        ) : (
          <span className="text-sm">Sin ayudante</span>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {/* Compact trigger showing selected worker or prompt */}
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-[50px] w-full items-center justify-between gap-2.5 rounded-[14px] border border-[#dde1dc] bg-[#f8f9f7] px-3 py-2 text-left transition active:bg-[#f0f2ef]"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {selectedWorker ? (
              <>
                <AvatarInitials
                  name={selectedWorker.name}
                  size="sm"
                  muted={!selectedWorker.active}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#111814]">
                    {selectedWorker.name}
                    {!selectedWorker.active ? ' (inactivo)' : ''}
                  </p>
                  {selectedWorker.phone && (
                    <p className="truncate text-[11px] text-[#69746d]">
                      {selectedWorker.phone}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <>
                <Search className="ml-1 h-4 w-4 shrink-0 text-[#7c8780]" />
                <span className="truncate text-sm text-[#69746d]">
                  {allowAllLabel && !value ? allowAllLabel : placeholder}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {selectedWorker && allowAllLabel && (
              <span
                role="button"
                tabIndex={0}
                aria-label="Limpiar selección"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelect('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation();
                    handleSelect('');
                  }
                }}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#69746d] active:bg-[#e2e5e0]"
              >
                <X className="h-3.5 w-3.5" />
              </span>
            )}
            <ChevronDown className="h-4.5 w-4.5 text-[#7c8780]" />
          </div>
        </button>
      ) : (
        <div className="overflow-hidden rounded-[16px] border border-[#173c2d]/35 bg-white shadow-[0_6px_20px_rgba(17,24,20,0.08)]">
          {/* Search input */}
          <div className="flex items-center gap-2 border-b border-[#edf0ec] px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-[#7c8780]" />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nombre o teléfono..."
              className="min-h-[36px] min-w-0 flex-1 bg-transparent text-sm text-[#111814] outline-none placeholder:text-[#8d9791]"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Borrar búsqueda"
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#69746d] active:bg-[#f0f2ef]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setQuery('');
                }}
                className="px-2 py-1 text-xs font-semibold text-[#5a655e]"
              >
                Cerrar
              </button>
            )}
          </div>

          {/* Scrollable results */}
          <div className="max-h-52 overflow-y-auto divide-y divide-[#f2f4f1]">
            {allowAllLabel && !query.trim() && (
              <button
                type="button"
                onClick={() => handleSelect('')}
                className="flex min-h-[46px] w-full items-center justify-between px-3.5 py-2 text-left text-sm transition active:bg-[#f6f7f5]"
              >
                <span
                  className={
                    value === ''
                      ? 'font-bold text-[#173c2d]'
                      : 'font-medium text-[#4f5a53]'
                  }
                >
                  {allowAllLabel}
                </span>
                {value === '' && (
                  <Check className="h-4 w-4 shrink-0 text-[#173c2d]" />
                )}
              </button>
            )}

            {filteredWorkers.length === 0 ? (
              <p className="px-4 py-5 text-center text-xs text-[#7c8780]">
                Sin coincidencias para «{query}».
              </p>
            ) : (
              filteredWorkers.map((w) => {
                const isSelected = w.id === value;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => handleSelect(w.id)}
                    className={`flex min-h-[52px] w-full items-center gap-2.5 px-3.5 py-2 text-left transition active:bg-[#f2f5f3] ${
                      isSelected ? 'bg-[#f4f8f5]' : ''
                    }`}
                  >
                    <AvatarInitials
                      name={w.name}
                      size="sm"
                      muted={!w.active}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#111814]">
                        {w.name}
                        {!w.active ? ' (inactivo)' : ''}
                      </p>
                      {w.phone && (
                        <p className="truncate text-[11px] text-[#69746d]">
                          {w.phone}
                        </p>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="h-4 w-4 shrink-0 text-[#173c2d]" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
